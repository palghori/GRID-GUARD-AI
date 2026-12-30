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
import { initializeDatabase, closeDb } from './database';
import { checkDatabaseHealth, getDatabaseDriver } from './db/adapter';
import { queryOne, toCount } from './db/query';
import { seedPostgresIfEmpty } from './db/seedPostgres';
import { assetsRouter } from './routes/assets';
import { sensorsRouter } from './routes/sensors';
import { incidentsRouter } from './routes/incidents';
import { workOrdersRouter } from './routes/workOrders';
import { crewsRouter } from './routes/crews';
import { adminRouter } from './routes/admin';
import { alertsRouter } from './routes/alerts';
import { auditRouter } from './routes/audit';
import { integrationsRouter } from './routes/integrations';
import { supportRouter } from './routes/support';
import { thresholdsRouter } from './routes/thresholds';
import { healthRouter } from './routes/health';
import { intelligenceRouter } from './routes/intelligence';
import { weatherRouter } from './routes/weather';
import { dashboardRouter } from './routes/dashboard';
import { indiaIntelligenceRouter } from './routes/indiaIntelligence';
import { authRouter, ensureAuthUsersSeeded, getAuthSecret, requireAuth } from './routes/auth';
import { devicesRouter, ingestRouter } from './routes/devices';
import { ensureDemoDataSeeded } from './seed';
import { backfillSampleReadingsIfEmpty } from './db/backfillReadings';
import { openApiSpec } from './openapi';
import { startTelemetryListeners } from './services/telemetryStream';
import { startMaintenanceSchedulers, stopMaintenanceSchedulers } from './services/maintenance';
import { getMqttWorkerStatus, startMqttWorker, stopMqttWorker } from './services/mqttWorker';
import { attachRequestId, getMetricsSnapshot, hasValidMetricsToken, recordHttpMetrics } from './services/metrics';
import { requireRole } from './routes/auth';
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
app.use(attachRequestId);
app.use(recordHttpMetrics);
app.use(createRateLimiter({ windowMs: 60_000, max: 300, message: 'Rate limit exceeded. Slow down requests.' }));
const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Too many authentication attempts. Wait one minute and retry.',
});
app.use(enforceCsrfOrigin(allowedOrigins));
app.use(express.json({ limit: '256kb' }));
app.use(decryptEncryptedBody);
app.use(morgan('short'));

// ─── Validate Required Secrets & Initialize Database ────────────────
getAuthSecret();
initializeDatabase();
ensureAuthUsersSeeded();
ensureDemoDataSeeded();

// ─── Routes (versioned /api/v1 + backwards-compatible /api aliases) ──
const mountApiRoutes = (base: string) => {
  app.use(`${base}/auth`, authRateLimiter, authRouter);
  app.use(`${base}/assets`, requireAuth, assetsRouter);
  app.use(`${base}/sensors`, requireAuth, sensorsRouter);
  app.use(`${base}/incidents`, requireAuth, incidentsRouter);
  app.use(`${base}/work-orders`, requireAuth, workOrdersRouter);
  app.use(`${base}/crews`, requireAuth, crewsRouter);
  app.use(`${base}/admin`, requireAuth, adminRouter);
  app.use(`${base}/alerts`, requireAuth, alertsRouter);
  app.use(`${base}/audit`, requireAuth, auditRouter);
  app.use(`${base}/integrations`, requireAuth, integrationsRouter);
  app.use(`${base}/support`, requireAuth, supportRouter);
  app.use(`${base}/thresholds`, requireAuth, thresholdsRouter);
  app.use(`${base}/health-scores`, requireAuth, healthRouter);
  app.use(`${base}/intelligence`, requireAuth, intelligenceRouter);
  app.use(`${base}/weather`, requireAuth, weatherRouter);
  app.use(`${base}/dashboard`, requireAuth, dashboardRouter);
  app.use(`${base}/devices`, requireAuth, devicesRouter);
  app.use(`${base}/ingest`, ingestRouter);
  app.use(`${base}/india`, indiaIntelligenceRouter);
  app.get(`${base}/openapi.json`, (_req, res) => res.json(openApiSpec));
};

mountApiRoutes('/api/v1');
mountApiRoutes('/api');

app.get('/api/security/public-key', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getE2eePublicKeyInfo());
});

// ─── System Status ──────────────────────────────────────────────────
app.get('/api/status', async (_req, res) => {
  let assetCount = 0;
  try {
    const row = await queryOne<{ count: number | string }>('SELECT COUNT(*) as count FROM assets');
    assetCount = toCount(row?.count);
  } catch {
    assetCount = 0;
  }
  res.json({
    status: 'online',
    service: 'gridguard-backend',
    version: '0.1.0',
    database: 'online',
    database_driver: getDatabaseDriver(),
    data_mode: 'DEMO',
    ml_service: process.env.ML_SERVICE_URL || 'http://localhost:8000',
    asset_count: assetCount,
    email_configured: Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()),
    mqtt: getMqttWorkerStatus(),
    timestamp: new Date().toISOString(),
  });
});

// ─── Health Check ───────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/health/db', async (_req, res) => {
  const health = await checkDatabaseHealth();
  return res.status(health.ok ? 200 : 503).json(health);
});

app.get('/api/metrics', (req, res, next) => {
  if (hasValidMetricsToken(req.headers.authorization)) {
    return res.json({
      ...getMetricsSnapshot(),
      database_driver: getDatabaseDriver(),
      mqtt_connected: getMqttWorkerStatus().connected,
      timestamp: new Date().toISOString(),
    });
  }
  return requireAuth(req, res, () =>
    requireRole(['ADMIN'])(req, res, () => {
      return res.json({
        ...getMetricsSnapshot(),
        database_driver: getDatabaseDriver(),
        mqtt_connected: getMqttWorkerStatus().connected,
        timestamp: new Date().toISOString(),
      });
    })
  );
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
  startMaintenanceSchedulers();
  startMqttWorker();
  if (getDatabaseDriver() === 'postgres') {
    seedPostgresIfEmpty()
      .then(() => backfillSampleReadingsIfEmpty())
      .catch((err) => {
        console.error('[SEED-PG] Startup seed/backfill failed:', err instanceof Error ? err.message : err);
      });
  }
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down...');
  stopMqttWorker();
  stopMaintenanceSchedulers();
  closeDb();
  process.exit(0);
});
