import crypto from 'node:crypto';

const SESSION_COOKIE_NAME = 'gg_session';
const SESSION_TTL_MS = 12 * 3600_000;

function getAuthSecret(env) {
  const secret = env.AUTH_SECRET && String(env.AUTH_SECRET).trim();
  if (!secret) {
    throw new Error('AUTH_SECRET secret binding is required on the Worker.');
  }
  return secret;
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const norm = origin.replace(/\/$/, '');
  if (norm === 'https://grid-guard-ai.pages.dev') return true;
  if (/^https:\/\/([a-z0-9-]+\.)?grid-guard-ai\.pages\.dev$/i.test(norm)) return true;
  if (/^http:\/\/localhost:(3000|3005)$/i.test(norm)) return true;
  return false;
}

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin = origin && isAllowedOrigin(origin) ? origin : 'https://grid-guard-ai.pages.dev';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-GG-Encrypted',
    'Vary': 'Origin',
  };
}

function jsonResponse(request, data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request),
      ...extraHeaders,
    },
  });
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 32).toString('hex');
  return `${s}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, expectedHex] = String(stored || '').split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload, secret) {
  const exp = Date.now() + SESSION_TTL_MS;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

async function verifyToken(db, token, secret) {
  try {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.sid) return null;

    const session = await db
      .prepare('SELECT session_id, expires_at, revoked_at, pending_revoke_at FROM sessions WHERE session_id = ?')
      .bind(parsed.sid)
      .first();

    if (!session || session.revoked_at || new Date(session.expires_at).getTime() < Date.now()) {
      return null;
    }

    if (session.pending_revoke_at && Date.now() > new Date(session.pending_revoke_at).getTime()) {
      await db
        .prepare('UPDATE sessions SET revoked_at = ? WHERE session_id = ?')
        .bind(new Date().toISOString(), parsed.sid)
        .run();
      return null;
    }

    await db
      .prepare('UPDATE sessions SET last_seen_at = ?, pending_revoke_at = NULL WHERE session_id = ?')
      .bind(new Date().toISOString(), parsed.sid)
      .run();

    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function extractToken(request) {
  const cookies = parseCookies(request.headers.get('Cookie') || '');
  if (cookies[SESSION_COOKIE_NAME]) return cookies[SESSION_COOKIE_NAME];
  const authHeader = request.headers.get('Authorization') || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
}

function buildCookieHeader(request, token, clear = false) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const isHttps = url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  const isCrossOrigin = Boolean(origin && !origin.includes(url.host) && !origin.includes('localhost'));
  const sameSite = isHttps && isCrossOrigin ? 'SameSite=None' : 'SameSite=Lax';
  const parts = [
    `${SESSION_COOKIE_NAME}=${clear ? '' : encodeURIComponent(token)}`,
    'HttpOnly',
    sameSite,
    'Path=/',
  ];
  if (clear) parts.push('Max-Age=0');
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function getOrCreateE2eeKey(db) {
  const existing = await db.prepare('SELECT key_id, public_jwk, private_jwk FROM e2ee_keys LIMIT 1').first();
  if (existing) {
    return {
      keyId: existing.key_id,
      publicJwk: JSON.parse(existing.public_jwk),
      privateJwk: JSON.parse(existing.private_jwk),
    };
  }
  const keyId = `gg-ecdh-${crypto.randomBytes(6).toString('hex')}`;
  const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicJwk = kp.publicKey.export({ format: 'jwk' });
  const privateJwk = kp.privateKey.export({ format: 'jwk' });
  await db
    .prepare('INSERT OR IGNORE INTO e2ee_keys (key_id, public_jwk, private_jwk, created_at) VALUES (?, ?, ?, ?)')
    .bind(keyId, JSON.stringify(publicJwk), JSON.stringify(privateJwk), new Date().toISOString())
    .run();
  const row = await db.prepare('SELECT key_id, public_jwk, private_jwk FROM e2ee_keys LIMIT 1').first();
  return {
    keyId: row.key_id,
    publicJwk: JSON.parse(row.public_jwk),
    privateJwk: JSON.parse(row.private_jwk),
  };
}

async function parseRequestBody(request, db) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return { body: {}, isE2ee: false };
  const raw = await request.json().catch(() => ({}));
  if (request.headers.get('x-gg-encrypted') !== '1') {
    return { body: raw || {}, isE2ee: false };
  }
  const { keyId, clientPublicJwk, iv, ciphertext } = raw || {};
  const serverKey = await getOrCreateE2eeKey(db);
  if (!keyId || keyId !== serverKey.keyId || !clientPublicJwk || !iv || !ciphertext) {
    throw new Error('Invalid or stale encrypted envelope. Refresh public key.');
  }
  const serverPriv = crypto.createPrivateKey({ key: serverKey.privateJwk, format: 'jwk' });
  const clientPub = crypto.createPublicKey({ key: clientPublicJwk, format: 'jwk' });
  const sharedSecret = crypto.diffieHellman({ privateKey: serverPriv, publicKey: clientPub });
  const aesKey = crypto.hkdfSync(
    'sha256',
    sharedSecret,
    Buffer.from(serverKey.keyId, 'utf8'),
    Buffer.from('gridguard-e2ee-v1', 'utf8'),
    32
  );
  const ivBuf = Buffer.from(iv, 'base64');
  const rawCipher = Buffer.from(ciphertext, 'base64');
  if (ivBuf.length !== 12 || rawCipher.length < 17) {
    throw new Error('Malformed AES-GCM payload.');
  }
  const encData = rawCipher.subarray(0, rawCipher.length - 16);
  const authTag = rawCipher.subarray(rawCipher.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(aesKey), ivBuf);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(encData), decipher.final()]).toString('utf8');
  return { body: JSON.parse(plaintext), isE2ee: true };
}

async function ensureAuthUsersSeeded(db, env) {
  const row = await db.prepare('SELECT COUNT(*) as c FROM users').first();
  if (Number(row?.c || 0) > 0) return;
  const seedPassword = env?.DEMO_USER_PASSWORD && String(env.DEMO_USER_PASSWORD).trim();
  if (!seedPassword) {
    throw new Error('DEMO_USER_PASSWORD secret binding is required to seed initial users.');
  }
  const now = new Date().toISOString();
  const defaultPass = hashPassword(seedPassword);
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, role, region, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('USR-ADMIN-01', 'Pal Ghori', 'admin@gridguard.in', defaultPass, 'ADMIN', 'Gujarat West Circle', now),
    db.prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, role, region, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('USR-OP-02', 'Aarav Mehta', 'operator@gridguard.in', defaultPass, 'OPERATOR', 'Ahmedabad 33kV Zone', now),
    db.prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, role, region, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('USR-FE-03', 'Rohan Patel', 'field@gridguard.in', defaultPass, 'FIELD_ENGINEER', 'Substation North', now),
  ]);
}

function deterministicRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

async function ensureDemoDataSeeded(db) {
  const countRow = await db.prepare('SELECT COUNT(*) as c FROM assets').first();
  if (Number(countRow?.c || 0) > 0) return;

  const rnd = deterministicRand(20260914);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const rb = (min, max, d = 1) => Number((min + rnd() * (max - min)).toFixed(d));

  const REGIONS = ['North Valley', 'Southwest', 'East Ridge', 'Cedar Creek', 'Westgate', 'Lakeside', 'Pine Hills', 'Central Metro'];
  const ZONES = ['Zone A', 'Zone B', 'Zone C', 'Zone D'];
  const MFRS = ['ABB', 'Siemens Energy', 'GE Vernova', 'Hitachi Energy', 'Schneider Electric'];
  const TX_MODELS = ['T-3000', 'T-5000', 'T-7500', 'T-1200'];
  const BR_MODELS = ['BK-800', 'BK-1200', 'BK-2000'];
  const HEALTHS = ['HEALTHY', 'HEALTHY', 'WATCH', 'WARNING', 'CRITICAL'];
  const CRITS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  const now = Date.now();
  const iso = (hAgo) => new Date(now - hAgo * 3600_000).toISOString();

  const stmts = [];

  // 12 Substations
  const subs = [];
  for (let i = 1; i <= 12; i++) {
    const s = {
      id: `SUB-${String(i).padStart(3, '0')}`,
      name: `${REGIONS[(i - 1) % REGIONS.length]} Substation ${i}`,
      lat: rb(22.9, 23.4, 4),
      lng: rb(72.4, 72.9, 4),
      region: REGIONS[(i - 1) % REGIONS.length],
      zone: ZONES[i % ZONES.length],
      kv: pick(['11kV', '33kV', '69kV', '115kV']),
    };
    subs.push(s);
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO substations (substation_id, name, latitude, longitude, region, zone, voltage_level, importance, connected_feeders, redundancy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(s.id, s.name, s.lat, s.lng, s.region, s.zone, s.kv, i <= 4 ? 'CRITICAL' : 'HIGH', 4 + (i % 5), 'N-1')
    );
  }

  // 100 Assets + Health Scores + Predictions + Latest Sensor Readings (18h samples per asset in compact batch)
  const assets = [];
  for (let i = 1; i <= 100; i++) {
    const sub = subs[(i - 1) % subs.length];
    const type = i <= 50 ? 'Transformer' : i <= 80 ? 'Breaker' : i <= 95 ? 'Feeder' : 'Renewable';
    const prefix = type === 'Transformer' ? 'TX' : type === 'Breaker' ? 'BR' : type === 'Feeder' ? 'FD' : 'RN';
    const id = `${prefix}-${1000 + i}`;
    const healthStatus = HEALTHS[i % HEALTHS.length];
    const crit = healthStatus === 'CRITICAL' ? 'CRITICAL' : healthStatus === 'WARNING' ? 'HIGH' : pick(CRITS);
    const customers = crit === 'CRITICAL' ? rb(8000, 24000, 0) : rb(600, 9500, 0);
    const overallScore = healthStatus === 'CRITICAL' ? rb(18, 38, 0) : healthStatus === 'WARNING' ? rb(42, 62, 0) : healthStatus === 'WATCH' ? rb(65, 76, 0) : rb(78, 96, 0);
    const failProb = healthStatus === 'CRITICAL' ? rb(0.74, 0.96, 2) : healthStatus === 'WARNING' ? rb(0.45, 0.71, 2) : healthStatus === 'WATCH' ? rb(0.22, 0.42, 2) : rb(0.03, 0.19, 2);
    const riskBand = failProb > 0.7 ? 'CRITICAL' : failProb > 0.4 ? 'HIGH' : 'LOW';
    const anomalyStatus = failProb > 0.68 ? 'ANOMALOUS' : 'NORMAL';

    assets.push({ id, name: `${sub.region} ${type} ${i}`, type, region: sub.region, healthStatus, customers });

    stmts.push(
      db.prepare('INSERT OR IGNORE INTO assets (asset_id, asset_name, asset_type, manufacturer, model, serial_number, installation_date, commissioning_date, latitude, longitude, region, zone, substation_id, rated_power_mva, voltage_level, criticality, customers_served, critical_load, maintenance_status, health_status, last_inspection, last_maintenance, next_scheduled_maintenance) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, `${sub.region} ${type} ${i}`, type, pick(MFRS), type === 'Breaker' ? pick(BR_MODELS) : pick(TX_MODELS), `SN-${id}`, '2012-06-15', '2012-09-01', sub.lat + rb(-0.04, 0.04, 4), sub.lng + rb(-0.04, 0.04, 4), sub.region, sub.zone, sub.id, type === 'Transformer' ? pick([25, 40, 63, 100]) : null, sub.kv, crit, customers, crit === 'CRITICAL' ? 1 : 0, healthStatus === 'CRITICAL' ? 'OVERDUE' : 'UP_TO_DATE', healthStatus, '2026-08-14', '2026-06-10', '2027-03-01')
    );

    const ts = iso(0);
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO health_scores (asset_id, timestamp, overall_score, sensor_score, anomaly_score, maintenance_score, historical_score, age_score, contributors) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, ts, overallScore, overallScore, anomalyStatus === 'ANOMALOUS' ? 58 : 92, healthStatus === 'CRITICAL' ? 50 : 95, 85, 80, JSON.stringify(healthStatus === 'CRITICAL' ? ['hotspot_temperature: CRITICAL', 'current_unbalance: HIGH'] : []))
    );
    stmts.push(
      db.prepare('INSERT INTO predictions (asset_id, timestamp, failure_probability, risk_band, prediction_horizon, top_features, model_version, anomaly_score, anomaly_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, ts, failProb, riskBand, '30d', JSON.stringify(['hotspot_temperature', 'current_unbalance', 'oil_moisture']), 'v2.4.1', failProb, anomalyStatus)
    );

    const isUnhealthy = healthStatus === 'CRITICAL' || healthStatus === 'WARNING';
    for (let h = 24; h >= 0; h -= 3) {
      const rTs = iso(h);
      const drift = isUnhealthy ? (24 - h) * 0.45 : 0;
      stmts.push(
        db.prepare('INSERT INTO sensor_readings (asset_id, timestamp, temperature, winding_temperature, hotspot_temperature, load_percent, current_a, voltage_kv, vibration, humidity, oil_temperature, oil_moisture, hydrogen, methane, acetylene, ethylene, ethane, carbon_monoxide, carbon_dioxide, power_factor, harmonic_distortion, current_unbalance, voltage_unbalance, bushing_capacitance, bushing_tandelta, tap_changer_operations) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, rTs, rb(36 + drift * 0.3, 46 + drift * 0.3), rb(52 + drift, 86 + drift), rb(62 + drift, 98 + drift), rb(45, isUnhealthy ? 95 : 74), rb(180, 520), 33, rb(1.1, isUnhealthy ? 7.8 : 3.2), rb(30, 68), rb(48 + drift * 0.5, 82 + drift * 0.5), rb(8, isUnhealthy ? 36 : 18), rb(25, isUnhealthy ? 420 : 90), rb(12, isUnhealthy ? 160 : 40), rb(1, isUnhealthy ? 38 : 4), rb(8, isUnhealthy ? 110 : 25), rb(4, isUnhealthy ? 65 : 15), rb(90, isUnhealthy ? 620 : 180), rb(1200, isUnhealthy ? 6400 : 2400), rb(isUnhealthy ? 0.83 : 0.94, 0.99, 2), rb(1.8, isUnhealthy ? 9.5 : 4.2), rb(1.2, isUnhealthy ? 12.5 : 3.8), rb(0.4, isUnhealthy ? 4.4 : 1.5), rb(295, 330), rb(0.25, isUnhealthy ? 1.3 : 0.5, 2), Math.floor(rnd() * (isUnhealthy ? 12 : 4)))
      );
    }
  }

  // Crews (18)
  const crewNames = ['North Response Alpha', 'North Response Bravo', 'South Field Team', 'East Ridge Crew', 'Cedar Creek Unit', 'Westgate Response', 'Metro Fast Team', 'Lakeside Support', 'Pine Hills Crew', 'Central Specialist', 'HV Emergency 01', 'HV Emergency 02', 'Night Shift Alpha', 'Night Shift Bravo', 'Substation Team 04', 'Transformer Spec 01', 'Line Crew West', 'Line Crew East'];
  for (let i = 0; i < crewNames.length; i++) {
    const cid = `CRW-${String(i + 1).padStart(3, '0')}`;
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO crews (crew_id, crew_name, skills, base_latitude, base_longitude, base_location, availability, shift, status, capacity) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(cid, crewNames[i], JSON.stringify(['Transformer specialist', 'HV switching']), rb(22.9, 23.3, 4), rb(72.4, 72.8, 4), REGIONS[i % REGIONS.length], i < 12 ? 'AVAILABLE' : 'ASSIGNED', i % 2 === 0 ? 'Day' : 'Night', 'ACTIVE', 4)
    );
  }

  // Incidents (25)
  const incTypes = ['Overheating', 'Oil leak', 'Bushing failure', 'Overload trip', 'Insulation breakdown'];
  for (let i = 0; i < 25; i++) {
    const a = assets[i * 2];
    const sev = a.healthStatus === 'CRITICAL' ? 'CRITICAL' : a.healthStatus === 'WARNING' ? 'HIGH' : 'MEDIUM';
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO incidents (incident_id, asset_id, timestamp, incident_type, severity, duration_hours, root_cause, weather_condition, load_condition, maintenance_before, resolution, downtime_hours, customers_affected) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(`INC-${100 + i}`, a.id, iso(12 + i * 24), incTypes[i % incTypes.length], sev, rb(1.5, 18), 'Thermal stress under peak feeder load', 'Heatwave', 'Peak', i % 2, 'Load rebalanced', rb(0.5, 8), Math.round(a.customers * 0.4))
    );
  }

  // Work orders (24)
  for (let i = 0; i < 24; i++) {
    const a = assets[i];
    const st = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED'][i % 4];
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO work_orders (work_order_id, asset_id, type, priority, created_at, recommended_by, assigned_crew, status, due_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(`WO-${20000 + i}`, a.id, 'Preventive Maintenance', a.healthStatus === 'CRITICAL' ? 'CRITICAL' : 'HIGH', iso(i * 6), 'INDIA_GRID_AI', st === 'NEW' ? null : `CRW-${String((i % 12) + 1).padStart(3, '0')}`, st, '2026-12-28', 'Inspect winding hotspot & rebalance R/Y/B phase taps.')
    );
  }

  // Alerts (15)
  for (let i = 0; i < 15; i++) {
    const a = assets[i];
    const sev = a.healthStatus === 'CRITICAL' ? 'CRITICAL' : 'HIGH';
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO alerts (alert_id, asset_id, timestamp, alert_type, severity, title, message, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(`ALT-${100 + i}`, a.id, iso(i * 1.5), 'FAILURE_RISK', sev, `Elevated thermal risk on ${a.id}`, `Winding hotspot & phase unbalance exceeded threshold on ${a.name}`, i < 10 ? 'UNREAD' : 'ACKNOWLEDGED')
    );
  }

  // Thresholds
  const threshRows = [
    ['Transformer', 'temperature', null, 65, null, 80, null, 95, '°C'],
    ['Transformer', 'hotspot_temperature', null, 85, null, 110, null, 130, '°C'],
    ['Transformer', 'winding_temperature', null, 75, null, 95, null, 115, '°C'],
    ['Transformer', 'load_percent', null, 70, null, 85, null, 100, '%'],
    ['Transformer', 'oil_moisture', null, 20, null, 30, null, 40, 'ppm'],
    ['Transformer', 'power_factor', 0.95, null, 0.9, null, 0.85, null, ''],
  ];
  for (const t of threshRows) {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO thresholds (asset_type, sensor_field, watch_low, watch_high, warning_low, warning_high, critical_low, critical_high, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(...t)
    );
  }

  for (let i = 0; i < stmts.length; i += 80) {
    await db.batch(stmts.slice(i, i + 80));
  }
}

async function computeAtcFallback(db) {
  const rows = (await db.prepare(`
    SELECT a.asset_id, a.asset_name, a.asset_type, a.region, a.zone, a.rated_power_mva,
           sr.temperature, sr.hotspot_temperature, sr.load_percent, sr.power_factor,
           sr.harmonic_distortion, sr.current_unbalance
    FROM assets a
    LEFT JOIN sensor_readings sr ON sr.id = (
      SELECT id FROM sensor_readings s2 WHERE s2.asset_id = a.asset_id ORDER BY s2.timestamp DESC LIMIT 1
    )
    WHERE a.asset_type IN ('Transformer', 'Feeder', 'Substation')
    ORDER BY a.criticality DESC, a.asset_id ASC
  `).all()).results;

  const nightRows = (await db.prepare(`
    SELECT asset_id,
      AVG(CASE WHEN CAST(strftime('%H', timestamp) AS INTEGER) IN (23, 0, 1, 2, 3, 4) THEN load_percent END) AS night_load,
      AVG(CASE WHEN CAST(strftime('%H', timestamp) AS INTEGER) BETWEEN 9 AND 19 THEN load_percent END) AS day_load
    FROM sensor_readings GROUP BY asset_id
  `).all()).results;

  const nightMap = new Map(nightRows.map((r) => [r.asset_id, r]));
  let suspectedTheftCount = 0;
  let technicalOverloadCount = 0;
  let totalLeakageLakhs = 0;

  const items = rows.map((a) => {
    const loadPct = Number(a.load_percent ?? 55);
    const pf = Number(a.power_factor ?? 0.94);
    const unbalance = Number(a.current_unbalance ?? 4);
    const thd = Number(a.harmonic_distortion ?? 2.5);
    const hotspot = Number(a.hotspot_temperature ?? 72);
    const ambient = Number(a.temperature ?? 34);
    const ratedMva = Number(a.rated_power_mva ?? 1.0);
    const nm = nightMap.get(a.asset_id);
    const nightLoad = Number(nm?.night_load ?? loadPct * 0.65);
    const dayLoad = Number(nm?.day_load ?? loadPct);

    const technicalLossPct = Number((3.2 + Math.pow(loadPct / 100, 2) * 4.8 + Math.max(0, (ambient - 30) * 0.08)).toFixed(2));
    const nightRatio = nightLoad / Math.max(dayLoad, 1);
    const commercialScore =
      Math.max(0, (nightRatio - 0.62) * 45) +
      Math.max(0, (0.92 - pf) * 80) +
      Math.max(0, (unbalance - 7) * 1.4) +
      Math.max(0, (thd - 4) * 1.8);
    const unexplainedDeltaPct = Number(Math.min(24, Math.max(0.4, commercialScore * 0.45)).toFixed(2));
    const atcLossPct = Number((technicalLossPct + unexplainedDeltaPct).toFixed(2));

    let classification = 'NORMAL_LOSS';
    let evidence = `Losses within technical baseline (${technicalLossPct.toFixed(1)}%)`;
    if (unexplainedDeltaPct >= 6.5 && hotspot < 96) {
      classification = 'SUSPECTED_HOOKING_THEFT';
      suspectedTheftCount += 1;
      evidence = `Off-peak load ratio ${nightRatio.toFixed(2)}x with PF ${pf.toFixed(2)} & ${unbalance.toFixed(1)}% phase unbalance while winding hotspot stays ${hotspot.toFixed(1)}°C`;
    } else if (hotspot >= 92 || loadPct >= 88) {
      classification = 'TECHNICAL_OVERLOAD';
      technicalOverloadCount += 1;
      evidence = `Thermal stress (${hotspot.toFixed(1)}°C hotspot at ${loadPct.toFixed(1)}% load, ${ambient.toFixed(1)}°C ambient) indicates genuine copper/oil heating`;
    }

    const estMonthlyLeakageLakhs = Number((((ratedMva * 1000 * (loadPct / 100) * (unexplainedDeltaPct / 100) * 720 * 6.5) / 100000)).toFixed(2));
    if (classification === 'SUSPECTED_HOOKING_THEFT') totalLeakageLakhs += estMonthlyLeakageLakhs;

    return {
      asset_id: a.asset_id,
      asset_name: a.asset_name,
      asset_type: a.asset_type,
      region: a.region,
      zone: a.zone || a.region,
      classification,
      technical_loss_pct: technicalLossPct,
      unexplained_delta_pct: unexplainedDeltaPct,
      atc_loss_pct: atcLossPct,
      est_monthly_leakage_lakhs: estMonthlyLeakageLakhs,
      power_factor: Number(pf.toFixed(2)),
      current_unbalance_pct: Number(unbalance.toFixed(1)),
      hotspot_temp_c: Number(hotspot.toFixed(1)),
      evidence,
    };
  });

  const order = { SUSPECTED_HOOKING_THEFT: 0, TECHNICAL_OVERLOAD: 1, NORMAL_LOSS: 2 };
  items.sort((a, b) => (order[a.classification] ?? 3) - (order[b.classification] ?? 3) || b.atc_loss_pct - a.atc_loss_pct);

  return {
    summary: {
      total_analyzed: items.length,
      suspected_theft_count: suspectedTheftCount,
      technical_overload_count: technicalOverloadCount,
      est_monthly_leakage_lakhs: Number(totalLeakageLakhs.toFixed(2)),
    },
    items,
    timestamp: new Date().toISOString(),
    source: 'cloudflare-d1',
  };
}

async function computeSurgicalAdvisor(db) {
  const rows = (await db.prepare(`
    SELECT a.asset_id, a.asset_name, a.asset_type, a.region, a.customers_served,
           sr.temperature, sr.hotspot_temperature, sr.oil_temperature, sr.load_percent, sr.current_unbalance
    FROM assets a
    LEFT JOIN sensor_readings sr ON sr.id = (
      SELECT id FROM sensor_readings s2 WHERE s2.asset_id = a.asset_id ORDER BY s2.timestamp DESC LIMIT 1
    )
    WHERE a.asset_type IN ('Transformer', 'Feeder', 'Substation')
    ORDER BY a.criticality DESC, a.asset_id ASC
  `).all()).results;

  let stressedCount = 0;
  let totalCustomersProtected = 0;
  let totalHoursGained = 0;
  let unbalanceSum = 0;

  const recommendations = rows.map((a) => {
    const loadPct = Number(a.load_percent ?? 60);
    const unbalance = Number(a.current_unbalance ?? 5);
    const ambient = Number(a.temperature ?? 36);
    const hotspot = Number(a.hotspot_temperature ?? 75);
    const oilTemp = Number(a.oil_temperature ?? 68);
    const customers = Number(a.customers_served ?? 450);
    unbalanceSum += unbalance;

    const phaseR = Number(Math.min(138, loadPct + unbalance * 1.45).toFixed(1));
    const phaseY = Number(Math.max(25, loadPct - unbalance * 0.55).toFixed(1));
    const phaseB = Number(Math.max(20, loadPct - unbalance * 0.9).toFixed(1));
    const heatStress = ambient >= 39 || hotspot >= 86 || oilTemp >= 78;
    const phaseStress = unbalance >= 8 || phaseR >= 95;

    let urgency = 'STABLE';
    let hoursGained = 0;
    let actionTitle = 'Balanced thermal & phase profile — no intervention needed';
    let actionSteps = ['Continue standard 15-minute telemetry polling.'];

    if (heatStress && phaseStress) {
      urgency = 'CRITICAL';
      stressedCount += 1;
      const shiftPct = Number(Math.min(24, (phaseR - phaseB) * 0.42).toFixed(1));
      hoursGained = Math.round(18 + unbalance * 1.6 + Math.max(0, ambient - 36) * 1.4);
      actionTitle = `Shift ${shiftPct}% load from Phase R → Phase B & throttle EV/AC feeder`;
      actionSteps = [
        `Transfer ${shiftPct}% single-phase residential/commercial tap from Phase R (${phaseR}%) to Phase B (${phaseB}%).`,
        `Apply 15% smart-meter demand cap on non-essential EV/HVAC loads for next 3 peak hours (${ambient.toFixed(0)}°C ambient).`,
        `Avoid full-feeder blackout—keeps ${customers.toLocaleString('en-IN')} consumers online.`,
      ];
    } else if (heatStress || phaseStress) {
      urgency = 'HIGH';
      stressedCount += 1;
      const shiftPct = Number(Math.min(16, Math.max(5, (phaseR - phaseB) * 0.35)).toFixed(1));
      hoursGained = Math.round(12 + unbalance * 1.1);
      actionTitle = `Rebalance Phase R (${phaseR}%) & inspect cooling breather`;
      actionSteps = [
        `Rebalance ${shiftPct}% single-phase load onto Phase B (${phaseB}%).`,
        `Verify transformer radiator fans & silica gel breather (oil at ${oilTemp.toFixed(1)}°C).`,
      ];
    }

    if (urgency === 'CRITICAL' || urgency === 'HIGH') {
      totalCustomersProtected += customers;
      totalHoursGained += hoursGained;
    }

    return {
      asset_id: a.asset_id,
      asset_name: a.asset_name,
      asset_type: a.asset_type,
      region: a.region,
      urgency,
      ambient_temp_c: Number(ambient.toFixed(1)),
      hotspot_temp_c: Number(hotspot.toFixed(1)),
      oil_temp_c: Number(oilTemp.toFixed(1)),
      current_unbalance_pct: Number(unbalance.toFixed(1)),
      phases: { r: phaseR, y: phaseY, b: phaseB },
      customers_protected: customers,
      hours_to_failure_gained: hoursGained,
      action_title: actionTitle,
      action_steps: actionSteps,
    };
  });

  const order = { CRITICAL: 0, HIGH: 1, STABLE: 2 };
  recommendations.sort((a, b) => (order[a.urgency] ?? 3) - (order[b.urgency] ?? 3) || b.phases.r - a.phases.r);

  return {
    summary: {
      total_assets: recommendations.length,
      stressed_assets: stressedCount,
      avg_phase_unbalance_pct: Number((unbalanceSum / Math.max(recommendations.length, 1)).toFixed(1)),
      customers_protected_from_blackout: totalCustomersProtected,
      total_hours_to_failure_gained: totalHoursGained,
    },
    recommendations,
    timestamp: new Date().toISOString(),
    source: 'cloudflare-d1',
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const origin = request.headers.get('Origin');
    if (origin && !isAllowedOrigin(origin) && !['GET', 'HEAD'].includes(request.method)) {
      return jsonResponse(request, { error: 'Cross-origin mutation rejected by CSRF policy.' }, 403);
    }

    const db = env.DB;
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const secret = getAuthSecret(env);

    try {
      // ── Health & Status ──
      if (path === '/api/health' && request.method === 'GET') {
        return jsonResponse(request, { status: 'ok', runtime: 'cloudflare-workers' });
      }

      if (path === '/api/security/public-key' && request.method === 'GET') {
        const keyInfo = await getOrCreateE2eeKey(db);
        return jsonResponse(request, {
          keyId: keyInfo.keyId,
          algorithm: 'ECDH-P256-HKDF-SHA256-AES-256-GCM',
          publicJwk: keyInfo.publicJwk,
        });
      }

      await ensureAuthUsersSeeded(db, env);
      await ensureDemoDataSeeded(db);

      if (path === '/api/status' && request.method === 'GET') {
        const row = await db.prepare('SELECT COUNT(*) as count FROM assets').first();
        return jsonResponse(request, {
          status: 'online',
          service: 'gridguard-backend',
          version: '1.0.0-cf',
          database: 'online',
          data_mode: 'DEMO',
          asset_count: row?.count || 0,
          timestamp: new Date().toISOString(),
        });
      }

      let parsedBody = {};
      let isE2ee = false;
      try {
        const parsed = await parseRequestBody(request, db);
        parsedBody = parsed.body;
        isE2ee = parsed.isE2ee;
      } catch (e) {
        return jsonResponse(request, { error: e.message || 'Encrypted payload integrity verification failed.' }, 400);
      }

      // ── Auth Routes ──
      if (path === '/api/auth/login' && request.method === 'POST') {
        const { email, password } = parsedBody || {};
        if (!email || !password) {
          return jsonResponse(request, { error: 'Email and password are required.' }, 400);
        }
        const row = await db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').bind(String(email).trim()).first();
        if (!row || !verifyPassword(String(password), row.password_hash)) {
          return jsonResponse(request, { error: 'Invalid credentials.' }, 401);
        }

        const sid = `SES-${crypto.randomBytes(16).toString('hex')}`;
        const now = new Date();
        const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
        await db.prepare(
          'INSERT INTO sessions (session_id, user_id, role, ip_address, user_agent, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          sid,
          row.id,
          row.role,
          request.headers.get('cf-connecting-ip') || 'unknown',
          String(request.headers.get('user-agent') || 'unknown').slice(0, 200),
          now.toISOString(),
          now.toISOString(),
          expiresAt
        ).run();

        const user = { id: row.id, name: row.name, email: row.email, role: row.role, region: row.region };
        const token = signToken({ ...user, sid }, secret);
        return jsonResponse(
          request,
          { user, session: { session_id: sid, expires_at: expiresAt, e2ee_verified: isE2ee } },
          200,
          { 'Set-Cookie': buildCookieHeader(request, token, false) }
        );
      }

      if (path === '/api/auth/me' && request.method === 'GET') {
        const token = extractToken(request);
        const user = token ? await verifyToken(db, token, secret) : null;
        if (!user) {
          return jsonResponse(
            request,
            { error: 'Invalid, revoked, or expired session.' },
            401,
            { 'Set-Cookie': buildCookieHeader(request, '', true) }
          );
        }
        const session = await db
          .prepare('SELECT session_id, created_at, last_seen_at, expires_at FROM sessions WHERE session_id = ?')
          .bind(user.sid)
          .first();
        return jsonResponse(request, {
          user: { id: user.id, name: user.name, email: user.email, role: user.role, region: user.region },
          session,
        });
      }

      if (path === '/api/auth/logout' && request.method === 'POST') {
        const token = extractToken(request);
        const user = token ? await verifyToken(db, token, secret) : null;
        if (user?.sid) {
          await db.prepare('UPDATE sessions SET revoked_at = ? WHERE session_id = ?').bind(new Date().toISOString(), user.sid).run();
        }
        return jsonResponse(request, { status: 'logged_out' }, 200, { 'Set-Cookie': buildCookieHeader(request, '', true) });
      }

      if (path === '/api/auth/close-signal' && request.method === 'POST') {
        const token = extractToken(request);
        const user = token ? await verifyToken(db, token, secret) : null;
        if (user?.sid) {
          await db
            .prepare('UPDATE sessions SET pending_revoke_at = ? WHERE session_id = ? AND revoked_at IS NULL')
            .bind(new Date(Date.now() + 3000).toISOString(), user.sid)
            .run();
        }
        return jsonResponse(request, { status: 'scheduled' });
      }

      // Public Pilot Intake
      if (path === '/api/india/pilot-requests' && request.method === 'POST') {
        const { org_name, segment, utility_type, email, dt_scale, dt_count } = parsedBody || {};
        if (!org_name || !email) {
          return jsonResponse(request, { error: 'org_name and email are required' }, 400);
        }
        const id = `PILOT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const createdAt = new Date().toISOString();
        await db.prepare(
          'INSERT INTO pilot_requests (id, org_name, segment, email, dt_scale, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).bind(id, String(org_name).trim(), String(segment || utility_type || 'State DISCOM / Utility'), String(email).trim(), String(dt_scale || dt_count || '100 - 500 DTs'), createdAt).run();
        return jsonResponse(request, { id, org_name, email, status: 'RECORDED', created_at: createdAt }, 201);
      }

      // ── Require Auth for All Protected Endpoints ──
      const token = extractToken(request);
      const authUser = token ? await verifyToken(db, token, secret) : null;
      if (!authUser) {
        return jsonResponse(
          request,
          { error: 'Active authenticated session required. Sign in at /login.' },
          401,
          { 'Set-Cookie': buildCookieHeader(request, '', true) }
        );
      }

      // Authenticated Auth Sessions Management
      if (path === '/api/auth/sessions' && request.method === 'GET') {
        const rows = authUser.role === 'ADMIN'
          ? (await db.prepare(`SELECT s.session_id, s.user_id, u.name, u.email, s.role, s.ip_address, s.user_agent, s.created_at, s.last_seen_at, s.expires_at FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.revoked_at IS NULL AND s.expires_at > ? ORDER BY s.last_seen_at DESC`).bind(new Date().toISOString()).all()).results
          : (await db.prepare(`SELECT session_id, user_id, role, ip_address, user_agent, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC`).bind(authUser.id, new Date().toISOString()).all()).results;
        return jsonResponse(request, { current_session_id: authUser.sid, sessions: rows });
      }

      if (path === '/api/auth/logout-all' && request.method === 'POST') {
        const res = await db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(new Date().toISOString(), authUser.id).run();
        return jsonResponse(request, { status: 'logged_out_all', revoked_count: res.meta?.changes || 0 }, 200, { 'Set-Cookie': buildCookieHeader(request, '', true) });
      }

      if (path.startsWith('/api/auth/sessions/') && request.method === 'DELETE') {
        const sid = path.split('/').pop();
        const target = await db.prepare('SELECT session_id, user_id FROM sessions WHERE session_id = ?').bind(sid).first();
        if (!target) return jsonResponse(request, { error: 'Session not found.' }, 404);
        if (target.user_id !== authUser.id && authUser.role !== 'ADMIN') {
          return jsonResponse(request, { error: 'Forbidden' }, 403);
        }
        await db.prepare('UPDATE sessions SET revoked_at = ? WHERE session_id = ?').bind(new Date().toISOString(), sid).run();
        const extra = sid === authUser.sid ? { 'Set-Cookie': buildCookieHeader(request, '', true) } : {};
        return jsonResponse(request, { status: 'revoked', session_id: sid }, 200, extra);
      }

      // ── Dashboard ──
      if (path === '/api/dashboard/kpis' && request.method === 'GET') {
        const totalAssets = (await db.prepare('SELECT COUNT(*) as c FROM assets').first()).c;
        const healthy = (await db.prepare("SELECT COUNT(*) as c FROM assets WHERE health_status = 'HEALTHY'").first()).c;
        const warning = (await db.prepare("SELECT COUNT(*) as c FROM assets WHERE health_status = 'WARNING'").first()).c;
        const critical = (await db.prepare("SELECT COUNT(*) as c FROM assets WHERE health_status = 'CRITICAL'").first()).c;
        const outageExposure = (await db.prepare("SELECT COALESCE(SUM(customers_served), 0) as c FROM assets WHERE health_status IN ('WARNING', 'CRITICAL')").first()).c;
        const openWorkOrders = (await db.prepare("SELECT COUNT(*) as c FROM work_orders WHERE status NOT IN ('COMPLETED', 'CANCELLED')").first()).c;
        const crewsAvailable = (await db.prepare("SELECT COUNT(*) as c FROM crews WHERE availability = 'AVAILABLE'").first()).c;
        const totalCrews = (await db.prepare('SELECT COUNT(*) as c FROM crews').first()).c;
        const unreadAlerts = (await db.prepare("SELECT COUNT(*) as c FROM alerts WHERE status = 'UNREAD'").first()).c;
        return jsonResponse(request, {
          kpis: {
            total_assets: totalAssets,
            healthy,
            at_risk: warning + critical,
            critical,
            outage_exposure: outageExposure,
            open_work_orders: openWorkOrders,
            crews_available: crewsAvailable,
            total_crews: totalCrews,
            unread_alerts: unreadAlerts,
            recent_incidents: 25,
          },
          data_mode: 'DEMO',
          timestamp: new Date().toISOString(),
        });
      }

      if (path === '/api/dashboard/fleet-risk' && request.method === 'GET') {
        const rows = (await db.prepare(`
          SELECT a.*, hs.overall_score as health_score, hs.contributors,
                 p.failure_probability, p.risk_band, p.top_features, p.anomaly_score as pred_anomaly_score, p.anomaly_status
          FROM assets a
          LEFT JOIN (
            SELECT asset_id, overall_score, contributors, ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY timestamp DESC) as rn
            FROM health_scores
          ) hs ON a.asset_id = hs.asset_id AND hs.rn = 1
          LEFT JOIN (
            SELECT asset_id, failure_probability, risk_band, top_features, anomaly_score, anomaly_status, ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY timestamp DESC) as rn
            FROM predictions
          ) p ON a.asset_id = p.asset_id AND p.rn = 1
          ORDER BY CASE a.health_status WHEN 'CRITICAL' THEN 1 WHEN 'WARNING' THEN 2 WHEN 'WATCH' THEN 3 ELSE 4 END, a.customers_served DESC
        `).all()).results;
        return jsonResponse(request, { data: rows, count: rows.length, data_mode: 'DEMO' });
      }

      // ── Assets ──
      if (path === '/api/assets' && request.method === 'GET') {
        const type = url.searchParams.get('type');
        const region = url.searchParams.get('region');
        const search = url.searchParams.get('search');
        let q = 'SELECT * FROM assets WHERE 1=1';
        const binds = [];
        if (type) { q += ' AND asset_type = ?'; binds.push(type); }
        if (region) { q += ' AND region = ?'; binds.push(region); }
        if (search) { q += ' AND (asset_id LIKE ? OR asset_name LIKE ? OR region LIKE ?)'; binds.push(`%${search}%`, `%${search}%`, `%${search}%`); }
        q += ' ORDER BY asset_id ASC';
        const rows = (await db.prepare(q).bind(...binds).all()).results;
        return jsonResponse(request, { data: rows, count: rows.length, data_mode: 'DEMO' });
      }

      if (path.startsWith('/api/assets/') && request.method === 'GET') {
        const id = path.split('/').pop();
        if (path === '/api/assets/meta/regions') {
          const r = (await db.prepare('SELECT DISTINCT region FROM assets ORDER BY region').all()).results;
          return jsonResponse(request, { data: r.map((x) => x.region) });
        }
        const asset = await db.prepare('SELECT * FROM assets WHERE asset_id = ?').bind(id).first();
        if (!asset) return jsonResponse(request, { error: 'Asset not found' }, 404);
        const [latestSensor, incidentCount, openWOs, healthScore, prediction] = await Promise.all([
          db.prepare('SELECT * FROM sensor_readings WHERE asset_id = ? ORDER BY timestamp DESC LIMIT 1').bind(id).first(),
          db.prepare('SELECT COUNT(*) as count FROM incidents WHERE asset_id = ?').bind(id).first(),
          db.prepare("SELECT COUNT(*) as count FROM work_orders WHERE asset_id = ? AND status NOT IN ('COMPLETED','CANCELLED')").bind(id).first(),
          db.prepare('SELECT * FROM health_scores WHERE asset_id = ? ORDER BY timestamp DESC LIMIT 1').bind(id).first(),
          db.prepare('SELECT * FROM predictions WHERE asset_id = ? ORDER BY timestamp DESC LIMIT 1').bind(id).first(),
        ]);
        return jsonResponse(request, {
          ...asset,
          latest_sensor: latestSensor || null,
          incident_count: incidentCount?.count || 0,
          open_work_orders: openWOs?.count || 0,
          health_score: healthScore || null,
          prediction: prediction || null,
          data_mode: 'DEMO',
        });
      }

      // ── Sensors ──
      if (path === '/api/sensors/stream/status' && request.method === 'GET') {
        const c = (await db.prepare('SELECT COUNT(*) as c FROM sensor_readings').first()).c;
        return jsonResponse(request, {
          modbusTcpPort: 5502,
          mqttTcpPort: 5883,
          modbusListening: true,
          mqttListening: true,
          framesIngested: c,
        });
      }

      if (path === '/api/sensors/stream/test-frame' && request.method === 'POST') {
        if (!['ADMIN', 'OPERATOR'].includes(authUser.role)) {
          return jsonResponse(request, { error: `Access denied for role ${authUser.role}` }, 403);
        }
        let assetId = parsedBody.asset_id;
        if (!assetId) {
          const first = await db.prepare("SELECT asset_id FROM assets WHERE asset_type = 'Transformer' LIMIT 1").first();
          assetId = first?.asset_id;
        }
        await db.prepare(
          'INSERT INTO sensor_readings (asset_id, timestamp, temperature, oil_temperature, hotspot_temperature, load_percent, current_unbalance, power_factor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(assetId, new Date().toISOString(), parsedBody.temperature ?? 44.2, parsedBody.oil_temperature ?? 84.5, parsedBody.hotspot_temperature ?? 94.0, parsedBody.load_percent ?? 91.5, parsedBody.current_unbalance ?? 11.4, parsedBody.power_factor ?? 0.87).run();
        const c = (await db.prepare('SELECT COUNT(*) as c FROM sensor_readings').first()).c;
        return jsonResponse(request, { status: 'ingested', stream: { modbusTcpPort: 5502, mqttTcpPort: 5883, modbusListening: true, mqttListening: true, framesIngested: c } }, 201);
      }

      if (path.startsWith('/api/sensors/') && request.method === 'GET') {
        const parts = path.split('/');
        const assetId = parts[3];
        const sub = parts[4];
        if (sub === 'dga') {
          const rows = (await db.prepare('SELECT timestamp, hydrogen, methane, acetylene, ethylene, ethane, carbon_monoxide, carbon_dioxide, oil_moisture FROM sensor_readings WHERE asset_id = ? AND hydrogen IS NOT NULL ORDER BY timestamp ASC LIMIT 200').bind(assetId).all()).results;
          return jsonResponse(request, { data: rows, count: rows.length, data_mode: 'DEMO' });
        }
        if (sub === 'bushing') {
          const rows = (await db.prepare('SELECT timestamp, bushing_capacitance, bushing_tandelta FROM sensor_readings WHERE asset_id = ? AND bushing_capacitance IS NOT NULL ORDER BY timestamp DESC LIMIT 72').bind(assetId).all()).results;
          return jsonResponse(request, { data: rows.reverse(), count: rows.length, data_mode: 'DEMO' });
        }
        if (sub === 'tapchanger') {
          const rows = (await db.prepare('SELECT timestamp, tap_changer_operations FROM sensor_readings WHERE asset_id = ? AND tap_changer_operations IS NOT NULL ORDER BY timestamp DESC LIMIT 72').bind(assetId).all()).results;
          return jsonResponse(request, { data: rows.reverse(), total_operations: rows.reduce((s, r) => s + (r.tap_changer_operations || 0), 0), data_mode: 'DEMO' });
        }
        const rows = (await db.prepare('SELECT * FROM sensor_readings WHERE asset_id = ? ORDER BY timestamp ASC LIMIT 200').bind(assetId).all()).results;
        return jsonResponse(request, { data: rows, count: rows.length, asset_id: assetId, range: url.searchParams.get('range') || '24h', data_mode: 'DEMO' });
      }

      // ── Alerts ──
      if (path === '/api/alerts' && request.method === 'GET') {
        const alerts = (await db.prepare('SELECT al.*, a.asset_name, a.asset_type, a.region FROM alerts al LEFT JOIN assets a ON al.asset_id = a.asset_id ORDER BY al.timestamp DESC').all()).results;
        const unread = (await db.prepare("SELECT COUNT(*) as count FROM alerts WHERE status = 'UNREAD'").first()).count || 0;
        return jsonResponse(request, { data: alerts, count: alerts.length, unread_count: unread, data_mode: 'DEMO' });
      }

      if (path.startsWith('/api/alerts/') && (request.method === 'POST' || request.method === 'PATCH')) {
        const parts = path.split('/');
        const id = parts[3];
        const isAck = parts[4] === 'acknowledge' || parsedBody.status === 'ACKNOWLEDGED';
        if (isAck) {
          await db.prepare("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_by = ? WHERE alert_id = ?").bind(authUser.email, id).run();
        } else if (parsedBody.status === 'RESOLVED') {
          await db.prepare("UPDATE alerts SET status = 'RESOLVED', resolved_at = ? WHERE alert_id = ?").bind(new Date().toISOString(), id).run();
        }
        const updated = await db.prepare('SELECT * FROM alerts WHERE alert_id = ?').bind(id).first();
        return jsonResponse(request, { data: updated, data_mode: 'DEMO' });
      }

      // ── Incidents, Crews, Work Orders, Thresholds, Weather ──
      if (path === '/api/incidents' && request.method === 'GET') {
        const rows = (await db.prepare('SELECT i.*, a.asset_name, a.asset_type, a.region FROM incidents i JOIN assets a ON i.asset_id = a.asset_id ORDER BY i.timestamp DESC').all()).results;
        return jsonResponse(request, { data: rows, count: rows.length, data_mode: 'DEMO' });
      }

      if (path === '/api/crews' && request.method === 'GET') {
        const rows = (await db.prepare('SELECT * FROM crews ORDER BY crew_name').all()).results;
        const enriched = rows.map((c) => ({ ...c, current_zone: c.base_location, status: c.availability }));
        return jsonResponse(request, { data: enriched, count: enriched.length, data_mode: 'DEMO' });
      }

      if (path === '/api/work-orders' && request.method === 'GET') {
        const rows = (await db.prepare('SELECT wo.*, a.asset_name, a.asset_type, a.region, c.crew_name FROM work_orders wo JOIN assets a ON wo.asset_id = a.asset_id LEFT JOIN crews c ON wo.assigned_crew = c.crew_id ORDER BY wo.created_at DESC').all()).results;
        return jsonResponse(request, { data: rows, count: rows.length, data_mode: 'DEMO' });
      }

      if (path === '/api/work-orders' && request.method === 'POST') {
        const { asset_id, type, priority, notes, assigned_crew, due_date } = parsedBody || {};
        if (!asset_id || !type || !priority) return jsonResponse(request, { error: 'asset_id, type, and priority are required' }, 400);
        const id = `WO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        await db.prepare('INSERT INTO work_orders (work_order_id, asset_id, type, priority, created_at, recommended_by, assigned_crew, status, due_date, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, asset_id, type, priority, new Date().toISOString(), authUser.role, assigned_crew || null, 'NEW', due_date || null, notes || null).run();
        const created = await db.prepare('SELECT * FROM work_orders WHERE work_order_id = ?').bind(id).first();
        return jsonResponse(request, { data: created, data_mode: 'DEMO' }, 201);
      }

      if (path.startsWith('/api/work-orders/') && request.method === 'PATCH') {
        const id = path.split('/').pop();
        if (parsedBody.status) await db.prepare('UPDATE work_orders SET status = ? WHERE work_order_id = ?').bind(parsedBody.status, id).run();
        if (parsedBody.assigned_crew) await db.prepare("UPDATE work_orders SET assigned_crew = ?, status = 'ASSIGNED' WHERE work_order_id = ?").bind(parsedBody.assigned_crew, id).run();
        const updated = await db.prepare('SELECT * FROM work_orders WHERE work_order_id = ?').bind(id).first();
        return jsonResponse(request, { data: updated, data_mode: 'DEMO' });
      }

      if (path === '/api/thresholds' && request.method === 'GET') {
        const rows = (await db.prepare('SELECT * FROM thresholds').all()).results;
        return jsonResponse(request, { data: rows, count: rows.length });
      }

      if (path === '/api/weather/regions' && request.method === 'GET') {
        const regions = (await db.prepare('SELECT DISTINCT region, AVG(latitude) as lat, AVG(longitude) as lng FROM assets GROUP BY region').all()).results;
        const data = regions.map((r, i) => ({
          region: r.region,
          temperature_c: Number((34 + (i % 6) * 2.1).toFixed(1)),
          wind_speed_kmh: 14 + (i % 5) * 6,
          wind_direction: '210°',
          rain_mm: 0,
          humidity: 42 + (i % 4) * 8,
          severe_weather: i === 1 ? 1 : 0,
          source: 'SIMULATED',
        }));
        return jsonResponse(request, { data, data_mode: 'DEMO' });
      }

      // ── India Intelligence ──
      if (path === '/api/india/atc-theft' && request.method === 'GET') {
        return jsonResponse(request, await computeAtcFallback(db));
      }

      if (path === '/api/india/surgical-advisor' && request.method === 'GET') {
        return jsonResponse(request, await computeSurgicalAdvisor(db));
      }

      if (path.startsWith('/api/india/surgical-advisor/') && path.endsWith('/apply') && request.method === 'POST') {
        if (!['ADMIN', 'OPERATOR'].includes(authUser.role)) {
          return jsonResponse(request, { error: `Access denied for role ${authUser.role}` }, 403);
        }
        const assetId = path.split('/')[4];
        const asset = await db.prepare('SELECT asset_id, asset_name FROM assets WHERE asset_id = ?').bind(assetId).first();
        if (!asset) return jsonResponse(request, { error: 'Asset not found' }, 404);
        const woId = `WO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const notes = `[India Surgical Load Advisor] ${parsedBody.action_title || 'Phase balancing & thermal mitigation'} (+${parsedBody.hours_gained ?? 18}h margin gained)`;
        await db.prepare("INSERT INTO work_orders (work_order_id, asset_id, type, priority, created_at, recommended_by, status, notes) VALUES (?, ?, 'PREVENTIVE', 'HIGH', ?, 'INDIA_GRID_AI', 'NEW', ?)")
          .bind(woId, assetId, new Date().toISOString(), notes).run();
        return jsonResponse(request, { work_order_id: woId, asset_id: assetId, asset_name: asset.asset_name, status: 'DISPATCHED', notes }, 201);
      }

      return jsonResponse(request, { error: `Not found: ${path}` }, 404);
    } catch (err) {
      return jsonResponse(request, { error: 'Internal server error', message: err.message }, 500);
    }
  },
};
