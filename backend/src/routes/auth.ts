import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { DEFAULT_ORG_ID, getDb } from '../database';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll, queryOne } from '../db/query';
import {
  buildOtpAuthUri,
  decryptAtRest,
  encryptAtRest,
  generateTotpSecret,
  verifyTotpCode,
} from '../lib/totp';
import { createRateLimiter, parseCookies } from '../middleware/security';
import { validateBody } from '../middleware/validate';
import { sendEmail } from '../services/mailer';

export const authRouter = Router();

export function getAuthSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error('AUTH_SECRET environment variable is required. Set AUTH_SECRET in your environment or .env file.');
  }
  return secret;
}

const SESSION_COOKIE_NAME = 'gg_session';
const SESSION_TTL_MS = 12 * 3600_000; // 12 hours regulated session lifetime

export type UserRole = 'ADMIN' | 'OPERATOR' | 'FIELD_ENGINEER';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  region: string;
  organisation_id: string;
}

export function getTenantId(req: Request): string {
  const user = (req as any).user as AuthUser | undefined;
  return user?.organisation_id || DEFAULT_ORG_ID;
}

export function getActorId(req: Request): string {
  const user = (req as any).user as AuthUser | undefined;
  return user?.id || 'system';
}

const boolValue = (b: boolean): boolean | number =>
  getDatabaseDriver() === 'postgres' ? b : b ? 1 : 0;

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  password: z.string().min(1, 'Password is required.'),
  totp_code: z.string().trim().optional(),
});

const invitationSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  role: z.enum(['ADMIN', 'OPERATOR', 'FIELD_ENGINEER']),
});

const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16, 'Valid invitation token is required.'),
  name: z.string().trim().min(2, 'Name is required.').max(120),
  password: z.string().min(10, 'Password must be at least 10 characters.'),
  region: z.string().trim().max(120).optional(),
});

const passwordResetRequestSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
});

const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(16, 'Valid reset token is required.'),
  new_password: z.string().min(10, 'New password must be at least 10 characters.'),
});

const mfaVerifySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.'),
});

const mfaDisableSchema = z.object({
  password: z.string().min(1, 'Password is required.'),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.'),
});

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 20,
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
});

function hashPassword(password: string, salt?: string): string {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 32).toString('hex');
  return `${s}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload: AuthUser & { sid: string }): string {
  const exp = Date.now() + SESSION_TTL_MS;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export async function verifyToken(token: string): Promise<(AuthUser & { sid: string; exp: number }) | null> {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.sid) return null;

    const orgId = parsed.organisation_id || DEFAULT_ORG_ID;
    const session = await queryOne<Record<string, any>>(
      'SELECT session_id, expires_at, revoked_at, pending_revoke_at FROM sessions WHERE session_id = ?',
      [parsed.sid],
      orgId
    );
    if (!session || session.revoked_at || new Date(session.expires_at).getTime() < Date.now()) {
      return null;
    }

    if (session.pending_revoke_at) {
      const deadline = new Date(session.pending_revoke_at).getTime();
      if (Date.now() > deadline) {
        await execute(
          'UPDATE sessions SET revoked_at = ? WHERE session_id = ?',
          [new Date().toISOString(), parsed.sid],
          orgId
        );
        return null;
      }
    }

    await execute(
      'UPDATE sessions SET last_seen_at = ?, pending_revoke_at = NULL WHERE session_id = ?',
      [new Date().toISOString(), parsed.sid],
      orgId
    );
    return parsed;
  } catch {
    return null;
  }
}

function extractToken(req: Request): string {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
}

function getCookieSecurity(req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const origin = String(req.headers.origin || '');
  const isCrossSite = Boolean(origin && !origin.includes('localhost') && !origin.includes('127.0.0.1'));
  const sameSite = isHttps && (process.env.NODE_ENV === 'production' || isCrossSite) ? 'SameSite=None' : 'SameSite=Lax';
  return { isHttps, sameSite };
}

function setSessionCookie(res: Response, req: Request, token: string): void {
  const { isHttps, sameSite } = getCookieSecurity(req);
  const parts = [`${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`, 'HttpOnly', sameSite, 'Path=/'];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response, req?: Request): void {
  const isHttps = req
    ? req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production'
    : process.env.NODE_ENV === 'production';
  const sameSite = isHttps ? 'SameSite=None' : 'SameSite=Lax';
  const parts = [`${SESSION_COOKIE_NAME}=`, 'HttpOnly', sameSite, 'Path=/', 'Max-Age=0'];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function logSecurityEvent(
  userId: string,
  action: string,
  details: Record<string, any>,
  organisationId: string = DEFAULT_ORG_ID
): Promise<void> {
  try {
    await execute(
      `INSERT INTO audit_log (organisation_id, timestamp, user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, ?, 'AUTH_SESSION', ?, ?)`,
      [organisationId, new Date().toISOString(), userId, action, details.session_id || userId, JSON.stringify(details)],
      organisationId
    );
  } catch {
    // Non-fatal if audit_log unavailable
  }
}

export function ensureAuthUsersSeeded(): void {
  // Always ensure SQLite auth tables exist for local dev & test mode
  if (getDatabaseDriver() === 'postgres') {
    return;
  }
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL DEFAULT 'ORG-DEFAULT-01',
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMIN','OPERATOR','FIELD_ENGINEER')),
      region TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL DEFAULT 'ORG-DEFAULT-01',
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      pending_revoke_at TEXT
    );
  `);

  for (const ddl of [
    'ALTER TABLE sessions ADD COLUMN pending_revoke_at TEXT',
    `ALTER TABLE users ADD COLUMN organisation_id TEXT NOT NULL DEFAULT '${DEFAULT_ORG_ID}'`,
    `ALTER TABLE sessions ADD COLUMN organisation_id TEXT NOT NULL DEFAULT '${DEFAULT_ORG_ID}'`,
    'ALTER TABLE users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN mfa_secret_enc TEXT',
    'ALTER TABLE users ADD COLUMN mfa_pending_secret_enc TEXT',
  ]) {
    try {
      db.exec(ddl);
    } catch {
      // Column already exists
    }
  }

  db.prepare(`UPDATE users SET organisation_id = ? WHERE organisation_id IS NULL OR organisation_id = ''`).run(DEFAULT_ORG_ID);
  db.prepare(`UPDATE sessions SET organisation_id = ? WHERE organisation_id IS NULL OR organisation_id = ''`).run(DEFAULT_ORG_ID);

  const count = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any)?.c || 0;
  if (count === 0) {
    const seedPassword = process.env.DEMO_USER_PASSWORD?.trim();
    if (!seedPassword) {
      throw new Error('DEMO_USER_PASSWORD environment variable is required to seed initial users.');
    }
    const insert = db.prepare(
      `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    const defaultPass = hashPassword(seedPassword);
    insert.run('USR-ADMIN-01', DEFAULT_ORG_ID, 'Pal Ghori', 'admin@gridguard.in', defaultPass, 'ADMIN', 'Gujarat West Circle', now);
    insert.run('USR-OP-02', DEFAULT_ORG_ID, 'Aarav Mehta', 'operator@gridguard.in', defaultPass, 'OPERATOR', 'Ahmedabad 33kV Zone', now);
    insert.run('USR-FE-03', DEFAULT_ORG_ID, 'Rohan Patel', 'field@gridguard.in', defaultPass, 'FIELD_ENGINEER', 'Substation North', now);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Active authenticated session required. Sign in at /login.' });
  }
  verifyToken(token)
    .then((sessionUser) => {
      if (!sessionUser) {
        clearSessionCookie(res, req);
        return res.status(401).json({ error: 'Active authenticated session required. Sign in at /login.' });
      }
      (req as any).user = sessionUser;
      return next();
    })
    .catch(next);
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = extractToken(req);
    if (!token) {
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Authentication required. Sign in at /login.' });
    }
    verifyToken(token)
      .then((user) => {
        if (!user) {
          clearSessionCookie(res, req);
          return res.status(401).json({ error: 'Authentication required. Sign in at /login.' });
        }
        if (!allowedRoles.includes(user.role)) {
          return res.status(403).json({
            error: `Access denied for role ${user.role}. Required: ${allowedRoles.join(' or ')}`,
          });
        }
        (req as any).user = user;
        return next();
      })
      .catch(next);
  };
}

authRouter.post('/login', loginRateLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    ensureAuthUsersSeeded();
    const { email, password, totp_code } = req.body;

    const row = await queryOne<Record<string, any>>(
      'SELECT * FROM users WHERE lower(email) = lower(?)',
      [String(email).trim()]
    );
    if (!row || !verifyPassword(String(password), row.password_hash)) {
      await logSecurityEvent(String(email), 'LOGIN_FAILED', { ip: req.ip, e2ee: Boolean((req as any).isE2eeVerified) });
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const orgId = row.organisation_id || DEFAULT_ORG_ID;
    if (Boolean(row.mfa_enabled) && Number(row.mfa_enabled) !== 0) {
      if (!totp_code) {
        return res.status(401).json({ error: 'MFA code required.', mfa_required: true });
      }
      let mfaValid = false;
      try {
        const secret = decryptAtRest(row.mfa_secret_enc, getAuthSecret());
        mfaValid = verifyTotpCode(secret, String(totp_code));
      } catch {
        mfaValid = false;
      }
      if (!mfaValid) {
        await logSecurityEvent(row.id, 'LOGIN_MFA_FAILED', { ip: req.ip }, orgId);
        return res.status(401).json({ error: 'Invalid MFA code.', mfa_required: true });
      }
    }

    const sid = `SES-${crypto.randomBytes(16).toString('hex')}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

    await execute(
      `INSERT INTO sessions (session_id, organisation_id, user_id, role, ip_address, user_agent, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sid,
        orgId,
        row.id,
        row.role,
        req.ip || req.socket.remoteAddress || 'unknown',
        String(req.headers['user-agent'] || 'unknown').slice(0, 200),
        now.toISOString(),
        now.toISOString(),
        expiresAt,
      ],
      orgId
    );

    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      region: row.region,
      organisation_id: orgId,
    };

    const token = signToken({ ...user, sid });
    setSessionCookie(res, req, token);
    await logSecurityEvent(
      row.id,
      'LOGIN_SUCCESS',
      {
        session_id: sid,
        role: row.role,
        e2ee: Boolean((req as any).isE2eeVerified),
      },
      orgId
    );

    return res.json({
      user,
      session: {
        session_id: sid,
        expires_at: expiresAt,
        e2ee_verified: Boolean((req as any).isE2eeVerified),
      },
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/me', async (req, res, next) => {
  try {
    const token = extractToken(req);
    const user = token ? await verifyToken(token) : null;
    if (!user) {
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Invalid, revoked, or expired session.' });
    }
    const orgId = user.organisation_id || DEFAULT_ORG_ID;
    const session = await queryOne(
      'SELECT session_id, created_at, last_seen_at, expires_at FROM sessions WHERE session_id = ?',
      [user.sid],
      orgId
    );
    return res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        region: user.region,
        organisation_id: orgId,
      },
      session,
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.get('/sessions', requireAuth, async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const nowIso = new Date().toISOString();

    const rows =
      currentUser.role === 'ADMIN'
        ? await queryAll(
            `SELECT s.session_id, s.user_id, u.name, u.email, s.role, s.ip_address, s.user_agent, s.created_at, s.last_seen_at, s.expires_at
             FROM sessions s JOIN users u ON s.user_id = u.id
             WHERE s.organisation_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?
             ORDER BY s.last_seen_at DESC`,
            [orgId, nowIso],
            orgId
          )
        : await queryAll(
            `SELECT session_id, user_id, role, ip_address, user_agent, created_at, last_seen_at, expires_at
             FROM sessions
             WHERE organisation_id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?
             ORDER BY last_seen_at DESC`,
            [orgId, currentUser.id, nowIso],
            orgId
          );

    return res.json({ current_session_id: currentUser.sid, sessions: rows });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const token = extractToken(req);
    const user = token ? await verifyToken(token) : null;
    if (user?.sid) {
      const orgId = user.organisation_id || DEFAULT_ORG_ID;
      await execute(
        'UPDATE sessions SET revoked_at = ? WHERE session_id = ?',
        [new Date().toISOString(), user.sid],
        orgId
      );
      await logSecurityEvent(user.id, 'LOGOUT', { session_id: user.sid }, orgId);
    }
    clearSessionCookie(res, req);
    return res.json({ status: 'logged_out' });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/close-signal', async (req, res, next) => {
  try {
    const token = extractToken(req);
    const user = token ? await verifyToken(token) : null;
    if (user?.sid) {
      const orgId = user.organisation_id || DEFAULT_ORG_ID;
      const graceDeadline = new Date(Date.now() + 3000).toISOString();
      await execute(
        'UPDATE sessions SET pending_revoke_at = ? WHERE session_id = ? AND revoked_at IS NULL',
        [graceDeadline, user.sid],
        orgId
      );
      const sid = user.sid;
      const uid = user.id;
      setTimeout(() => {
        void (async () => {
          try {
            const row = await queryOne<Record<string, any>>(
              'SELECT pending_revoke_at, revoked_at FROM sessions WHERE session_id = ?',
              [sid],
              orgId
            );
            if (row && !row.revoked_at && row.pending_revoke_at) {
              await execute('UPDATE sessions SET revoked_at = ? WHERE session_id = ?', [new Date().toISOString(), sid], orgId);
              await logSecurityEvent(uid, 'AUTO_TERMINATED_ON_CLOSE', { session_id: sid }, orgId);
            }
          } catch {
            // ignore shutdown errors
          }
        })();
      }, 3500);
    }
    return res.json({ status: 'scheduled' });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/logout-all', requireAuth, async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const now = new Date().toISOString();
    const result = await execute(
      'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      [now, currentUser.id],
      orgId
    );
    clearSessionCookie(res, req);
    await logSecurityEvent(currentUser.id, 'LOGOUT_ALL', { revoked_count: result.changes }, orgId);
    return res.json({ status: 'logged_out_all', revoked_count: result.changes });
  } catch (err) {
    return next(err);
  }
});

authRouter.delete('/sessions/:sessionId', requireAuth, async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const targetId = req.params.sessionId;
    const target = await queryOne<Record<string, any>>(
      'SELECT session_id, user_id, organisation_id FROM sessions WHERE session_id = ? AND organisation_id = ?',
      [targetId, orgId],
      orgId
    );
    if (!target) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    if (target.user_id !== currentUser.id && currentUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden: cannot revoke another user session.' });
    }
    await execute(
      'UPDATE sessions SET revoked_at = ? WHERE session_id = ? AND organisation_id = ?',
      [new Date().toISOString(), targetId, orgId],
      orgId
    );
    if (targetId === currentUser.sid) {
      clearSessionCookie(res, req);
    }
    await logSecurityEvent(currentUser.id, 'REVOKE_SESSION', { revoked_session_id: targetId }, orgId);
    return res.json({ status: 'revoked', session_id: targetId });
  } catch (err) {
    return next(err);
  }
});

// ─── Tenant-Scoped Invitations (ADMIN only) ─────────────────────────
authRouter.get('/invitations', requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const rows = await queryAll(
      `SELECT invitation_id, organisation_id, email, role, invited_by, expires_at, accepted_at, created_at
       FROM invitations WHERE organisation_id = ? ORDER BY created_at DESC`,
      [orgId],
      orgId
    );
    return res.json({ data: rows, count: rows.length });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/invitations', requireRole(['ADMIN']), validateBody(invitationSchema), async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const actorId = getActorId(req);
    const { email, role } = req.body;

    const invitationId = `INV-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 86400_000).toISOString();

    await execute(
      `INSERT INTO invitations (invitation_id, organisation_id, email, role, token_hash, invited_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [invitationId, orgId, email.toLowerCase(), role, tokenHash, actorId, expiresAt, now.toISOString()],
      orgId
    );

    await logSecurityEvent(actorId, 'INVITATION_CREATED', { invitation_id: invitationId, email: email.toLowerCase(), role }, orgId);
    void sendEmail({
      to: email.toLowerCase(),
      subject: 'GridGuard AI — Organisation Invitation',
      text: `You have been invited to join GridGuard AI as ${role}. Use your invitation token to accept before ${expiresAt}: ${rawToken}`,
    });
    return res.status(201).json({
      data: { invitation_id: invitationId, organisation_id: orgId, email: email.toLowerCase(), role, expires_at: expiresAt },
      invite_token: rawToken,
    });
  } catch (err) {
    return next(err);
  }
});

// ─── Password Reset Request (never reveals whether account exists) ───
authRouter.post('/password-reset/request', loginRateLimiter, validateBody(passwordResetRequestSchema), async (req, res, next) => {
  try {
    const { email } = req.body;
    const user = await queryOne<Record<string, any>>(
      'SELECT id, organisation_id FROM users WHERE lower(email) = lower(?)',
      [email]
    );

    if (user) {
      const resetId = `RST-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const rawToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 3600_000).toISOString();

      await execute(
        `INSERT INTO password_resets (reset_id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [resetId, user.id, tokenHash, expiresAt, now.toISOString()]
      );

      await logSecurityEvent(user.id, 'PASSWORD_RESET_REQUESTED', { reset_id: resetId }, user.organisation_id || DEFAULT_ORG_ID);
      void sendEmail({
        to: email.toLowerCase(),
        subject: 'GridGuard AI — Password Reset Request',
        text: `Use this single-use token before ${expiresAt} to reset your password: ${rawToken}`,
      });
    }

    return res.json({ status: 'ok', message: 'If an account matches that email, a reset link has been queued.' });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/password-reset/confirm', loginRateLimiter, validateBody(passwordResetConfirmSchema), async (req, res, next) => {
  try {
    const { token, new_password } = req.body;
    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const resetRow = await queryOne<Record<string, any>>(
      'SELECT * FROM password_resets WHERE token_hash = ?',
      [tokenHash]
    );

    if (!resetRow || resetRow.used_at || new Date(resetRow.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Invalid or expired password reset token.' });
    }

    const user = await queryOne<Record<string, any>>(
      'SELECT id, organisation_id FROM users WHERE id = ?',
      [resetRow.user_id]
    );
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const orgId = user.organisation_id || DEFAULT_ORG_ID;
    const now = new Date().toISOString();
    const newHash = hashPassword(String(new_password));

    await execute('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, user.id], orgId);
    await execute('UPDATE password_resets SET used_at = ? WHERE reset_id = ?', [now, resetRow.reset_id]);
    await execute('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [now, user.id], orgId);

    clearSessionCookie(res, req);
    await logSecurityEvent(user.id, 'PASSWORD_RESET_COMPLETED', { reset_id: resetRow.reset_id }, orgId);
    return res.json({ status: 'password_updated' });
  } catch (err) {
    return next(err);
  }
});

// ─── Accept Invitation (joins inviting organisation & role) ─────────
authRouter.post('/invitations/accept', loginRateLimiter, validateBody(acceptInvitationSchema), async (req, res, next) => {
  try {
    const { token, name, password, region } = req.body;
    const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
    const invite = await queryOne<Record<string, any>>(
      'SELECT * FROM invitations WHERE token_hash = ?',
      [tokenHash]
    );

    if (!invite || invite.accepted_at || new Date(invite.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Invalid or expired invitation token.' });
    }

    const existingUser = await queryOne('SELECT id FROM users WHERE lower(email) = lower(?)', [invite.email]);
    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = `USR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(String(password));

    await execute(
      `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, invite.organisation_id, name, invite.email, passwordHash, invite.role, region || 'Assigned Circle', now],
      invite.organisation_id
    );
    await execute(
      'UPDATE invitations SET accepted_at = ? WHERE invitation_id = ?',
      [now, invite.invitation_id],
      invite.organisation_id
    );

    await logSecurityEvent(
      userId,
      'INVITATION_ACCEPTED',
      { invitation_id: invite.invitation_id, role: invite.role },
      invite.organisation_id
    );
    return res.status(201).json({
      user: {
        id: userId,
        organisation_id: invite.organisation_id,
        name,
        email: invite.email,
        role: invite.role,
        region: region || 'Assigned Circle',
      },
    });
  } catch (err) {
    return next(err);
  }
});

// ─── TOTP MFA Enrollment & Verification (RFC 6238) ──────────────────
authRouter.post('/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const secret = generateTotpSecret();
    const enc = encryptAtRest(secret, getAuthSecret());

    await execute(
      'UPDATE users SET mfa_pending_secret_enc = ? WHERE id = ? AND organisation_id = ?',
      [enc, currentUser.id, orgId],
      orgId
    );

    await logSecurityEvent(currentUser.id, 'MFA_SETUP_STARTED', {}, orgId);
    return res.json({
      secret,
      otpauth_uri: buildOtpAuthUri(secret, currentUser.email),
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/mfa/verify', requireAuth, validateBody(mfaVerifySchema), async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const row = await queryOne<Record<string, any>>(
      'SELECT mfa_pending_secret_enc FROM users WHERE id = ? AND organisation_id = ?',
      [currentUser.id, orgId],
      orgId
    );

    if (!row?.mfa_pending_secret_enc) {
      return res.status(400).json({ error: 'No pending MFA setup found. Call /auth/mfa/setup first.' });
    }

    let secret = '';
    try {
      secret = decryptAtRest(row.mfa_pending_secret_enc, getAuthSecret());
    } catch {
      return res.status(500).json({ error: 'Failed to decrypt pending MFA secret.' });
    }

    if (!verifyTotpCode(secret, String(req.body.code))) {
      return res.status(400).json({ error: 'Invalid 6-digit verification code.' });
    }

    await execute(
      'UPDATE users SET mfa_enabled = ?, mfa_secret_enc = mfa_pending_secret_enc, mfa_pending_secret_enc = NULL WHERE id = ? AND organisation_id = ?',
      [boolValue(true), currentUser.id, orgId],
      orgId
    );

    await logSecurityEvent(currentUser.id, 'MFA_ENABLED', {}, orgId);
    return res.json({ status: 'mfa_enabled', mfa_enabled: true });
  } catch (err) {
    return next(err);
  }
});

authRouter.post('/mfa/disable', requireAuth, validateBody(mfaDisableSchema), async (req, res, next) => {
  try {
    const currentUser = (req as any).user as AuthUser & { sid: string };
    const orgId = currentUser.organisation_id || DEFAULT_ORG_ID;
    const row = await queryOne<Record<string, any>>(
      'SELECT password_hash, mfa_enabled, mfa_secret_enc FROM users WHERE id = ? AND organisation_id = ?',
      [currentUser.id, orgId],
      orgId
    );

    if (!row || !verifyPassword(String(req.body.password), row.password_hash)) {
      return res.status(401).json({ error: 'Invalid password.' });
    }
    if (!row.mfa_enabled || !row.mfa_secret_enc) {
      return res.status(400).json({ error: 'MFA is not currently enabled.' });
    }

    const secret = decryptAtRest(row.mfa_secret_enc, getAuthSecret());
    if (!verifyTotpCode(secret, String(req.body.code))) {
      return res.status(401).json({ error: 'Invalid 6-digit MFA code.' });
    }

    await execute(
      'UPDATE users SET mfa_enabled = ?, mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL WHERE id = ? AND organisation_id = ?',
      [boolValue(false), currentUser.id, orgId],
      orgId
    );

    await logSecurityEvent(currentUser.id, 'MFA_DISABLED', {}, orgId);
    return res.json({ status: 'mfa_disabled', mfa_enabled: false });
  } catch (err) {
    return next(err);
  }
});
