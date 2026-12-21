/**
 * GRIDGUARD Backend — Express Server
 * Main application entry point with all API routes.
 */
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { initializeDatabase, getDb, closeDb } from './database';
import { assetsRouter } from './routes/assets';
import { sensorsRouter } from './routes/sensors';
import { incidentsRouter } from './routes/incidents';
import { workOrdersRouter } from './routes/workOrders';
import { crewsRouter } from './routes/crews';
import { alertsRouter } from './routes/alerts';
import { thresholdsRouter } from './routes/thresholds';
import { healthRouter } from './routes/health';
import { weatherRouter } from './routes/weather';
import { dashboardRouter } from './routes/dashboard';
import { indiaIntelligenceRouter } from './routes/indiaIntelligence';
import { authRouter, ensureAuthUsersSeeded, getAuthSecret, requireAuth } from './routes/auth';
import { ensureDemoDataSeeded } from './seed';
import { startTelemetryListeners } from './services/telemetryStream';
import {
  createRateLimiter,
  decryptEncryptedBody,
  enforceCsrfOrigin,
  getE2eePublicKeyInfo,
  isAllowedOrigin,
} from './middleware/security';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 4000;

const configuredOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const allowedOrigins = Array.from(
  new Set([
    ...configuredOrigins,
    'https://grid-guard-ai.pages.dev',
    'http://localhost:3000',
    'http://localhost:3005',
  ])
);

// ─── Security Middleware ─────────────────────────────────────────────
app.disable('x-powered-by');
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);
app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin, allowedOrigins)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-GG-Encrypted'],
  })
);
app.use(createRateLimiter({ windowMs: 60_000, max: 300, message: 'Rate limit exceeded. Slow down requests.' }));
app.use(enforceCsrfOrigin(allowedOrigins));
app.use(express.json({ limit: '256kb' }));
app.use(decryptEncryptedBody);
app.use(morgan('short'));

// ─── Validate Required Secrets & Initialize Database ────────────────
getAuthSecret();
initializeDatabase();
ensureAuthUsersSeeded();
ensureDemoDataSeeded();

// ─── Routes ─────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/assets', requireAuth, assetsRouter);
app.use('/api/sensors', requireAuth, sensorsRouter);
app.use('/api/incidents', requireAuth, incidentsRouter);
app.use('/api/work-orders', requireAuth, workOrdersRouter);
app.use('/api/crews', requireAuth, crewsRouter);
app.use('/api/alerts', requireAuth, alertsRouter);
app.use('/api/thresholds', requireAuth, thresholdsRouter);
app.use('/api/health-scores', requireAuth, healthRouter);
app.use('/api/weather', requireAuth, weatherRouter);
app.use('/api/dashboard', requireAuth, dashboardRouter);
app.use('/api/india', indiaIntelligenceRouter);

app.get('/api/security/public-key', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getE2eePublicKeyInfo());
});

// ─── System Status ──────────────────────────────────────────────────
app.get('/api/status', (_req, res) => {
  const db = getDb();
  const assetCount = db.prepare('SELECT COUNT(*) as count FROM assets').get() as any;
  res.json({
    status: 'online',
    service: 'gridguard-backend',
    version: '0.1.0',
    database: 'online',
    data_mode: 'DEMO',
    ml_service: process.env.ML_SERVICE_URL || 'http://localhost:8000',
    asset_count: assetCount?.count || 0,
    timestamp: new Date().toISOString(),
  });
});

// ─── Health Check ───────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ─── Error Handler ──────────────────────────────────────────────────
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[ERROR]', err.message);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

// ─── Start ──────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n⚡ GRIDGUARD Backend running on http://localhost:${PORT}`);
  console.log(`   📊 API: http://localhost:${PORT}/api/status`);
  console.log(`   🔌 Mode: LIVE + RBAC\n`);
  startTelemetryListeners();
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down...');
  closeDb();
  process.exit(0);
});
