export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'GridGuard AI Core API',
    version: '1.0.0',
    description:
      'Multi-tenant predictive grid and transformer intelligence API. Every operational route enforces organisation_id isolation from the authenticated session.',
  },
  servers: [{ url: '/api/v1', description: 'Versioned API v1' }, { url: '/api', description: 'Legacy alias' }],
  components: {
    securitySchemes: {
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'gg_session' },
      bearerAuth: { type: 'http', scheme: 'bearer' },
    },
  },
  security: [{ cookieAuth: [] }, { bearerAuth: [] }],
  paths: {
    '/health': { get: { summary: 'Health check', security: [], responses: { '200': { description: 'OK' } } } },
    '/status': { get: { summary: 'System status', security: [], responses: { '200': { description: 'Online metadata' } } } },
    '/auth/login': {
      post: {
        summary: 'Sign in with email and password',
        security: [],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string' } } } } },
        },
        responses: { '200': { description: 'Authenticated session + user with organisation_id' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/auth/me': { get: { summary: 'Current authenticated user and session', responses: { '200': { description: 'Current user' }, '401': { description: 'Unauthenticated' } } } },
    '/auth/invitations': {
      get: { summary: 'List organisation invitations (ADMIN)', responses: { '200': { description: 'Invitations for current organisation' }, '403': { description: 'Forbidden' } } },
      post: { summary: 'Invite a user into the current organisation (ADMIN)', responses: { '201': { description: 'Invitation created' }, '400': { description: 'Validation failed' } } },
    },
    '/auth/invitations/accept': {
      post: { summary: 'Accept invitation token and join inviting organisation', security: [], responses: { '201': { description: 'Account created' }, '400': { description: 'Invalid or expired token' } } },
    },
    '/auth/password-reset/request': {
      post: { summary: 'Queue password reset (non-enumerating)', security: [], responses: { '200': { description: 'Generic confirmation' } } },
    },
    '/auth/password-reset/confirm': {
      post: { summary: 'Confirm password reset token and revoke existing sessions', security: [], responses: { '200': { description: 'Password updated' }, '400': { description: 'Invalid or expired token' } } },
    },
    '/auth/mfa/setup': { post: { summary: 'Generate TOTP MFA secret (encrypted at rest)', responses: { '200': { description: 'Secret and otpauth URI' } } } },
    '/auth/mfa/verify': { post: { summary: 'Verify 6-digit TOTP code and enable MFA', responses: { '200': { description: 'MFA enabled' }, '400': { description: 'Invalid code' } } } },
    '/auth/mfa/disable': { post: { summary: 'Disable TOTP MFA with password + TOTP code', responses: { '200': { description: 'MFA disabled' }, '401': { description: 'Invalid password or code' } } } },
    '/assets': { get: { summary: 'List tenant-scoped assets', responses: { '200': { description: 'Assets in current organisation' } } } },
    '/assets/{id}': { get: { summary: 'Get single asset in current organisation', responses: { '200': { description: 'Asset details' }, '404': { description: 'Not found in organisation' } } } },
    '/health-scores/{assetId}': { get: { summary: 'Compute health score for tenant asset', responses: { '200': { description: 'Computed score' }, '404': { description: 'Asset not found in organisation' } } } },
    '/health-scores/compute-all': { post: { summary: 'Recompute health scores for tenant assets', responses: { '200': { description: 'Updated scores' } } } },
    '/weather/asset/{assetId}': { get: { summary: 'Fetch weather for tenant asset coordinates', responses: { '200': { description: 'Weather data' }, '404': { description: 'Asset not found in organisation' } } } },
    '/weather/regions': { get: { summary: 'Fetch aggregated weather for tenant regions', responses: { '200': { description: 'Regional weather' } } } },
    '/india/surgical-advisor/{assetId}/apply': { post: { summary: 'Dispatch preventive work order for tenant asset (ADMIN, OPERATOR)', responses: { '201': { description: 'Dispatched' }, '404': { description: 'Asset not found in organisation' } } } },
    '/sensors/ingest/batch': { post: { summary: 'Batch JSON/CSV telemetry ingestion (ADMIN, OPERATOR)', responses: { '201': { description: 'Ingested summary' }, '400': { description: 'Validation failed' } } } },
    '/sensors/{assetId}/hourly': { get: { summary: 'Get hourly aggregated telemetry rollups for tenant asset', responses: { '200': { description: 'Hourly rollups' }, '404': { description: 'Asset not found in organisation' } } } },
    '/devices': {
      get: { summary: 'List registered devices for current organisation', responses: { '200': { description: 'Device list' } } },
      post: { summary: 'Register device and issue one-time credential (ADMIN, OPERATOR)', responses: { '201': { description: 'Device created' }, '404': { description: 'Asset not found' } } },
    },
    '/devices/{deviceId}/revoke': { post: { summary: 'Revoke device credential immediately (ADMIN)', responses: { '200': { description: 'Revoked' } } } },
    '/devices/health': { get: { summary: 'Tenant-scoped telemetry pipeline health metrics', responses: { '200': { description: 'Pipeline counters' } } } },
    '/ingest/telemetry': { post: { summary: 'Per-device authenticated v1 telemetry envelope ingest (X-Device-Id + X-Device-Key)', security: [], responses: { '201': { description: 'Accepted' }, '200': { description: 'Duplicate ignored (idempotent)' }, '401': { description: 'Invalid credentials' }, '403': { description: 'Revoked or unauthorized asset' } } } },
    '/sensors/{assetId}': { get: { summary: 'Get time-series sensor readings for a tenant asset', responses: { '200': { description: 'Readings list' }, '404': { description: 'Asset not found in organisation' } } } },
    '/alerts': { get: { summary: 'List tenant-scoped alerts', responses: { '200': { description: 'Alerts list' } } } },
    '/alerts/{id}': { patch: { summary: 'Acknowledge or resolve alert in current organisation', responses: { '200': { description: 'Updated alert' }, '404': { description: 'Alert not found in organisation' } } } },
    '/work-orders': {
      get: { summary: 'List tenant-scoped work orders', responses: { '200': { description: 'Work orders list' } } },
      post: { summary: 'Create work order for a tenant asset', responses: { '201': { description: 'Created work order' }, '400': { description: 'Validation failed' } } },
    },
    '/work-orders/{id}': { patch: { summary: 'Update work order in current organisation', responses: { '200': { description: 'Updated work order' }, '404': { description: 'Work order not found in organisation' } } } },
    '/crews': { get: { summary: 'List tenant-scoped field crews', responses: { '200': { description: 'Crews list' } } } },
    '/incidents': { get: { summary: 'List tenant-scoped incidents', responses: { '200': { description: 'Incidents list' } } } },
    '/thresholds': { get: { summary: 'List sensor thresholds', responses: { '200': { description: 'Thresholds list' } } } },
    '/dashboard/kpis': { get: { summary: 'Tenant-scoped KPI summary', responses: { '200': { description: 'KPIs & distributions' } } } },
    '/dashboard/fleet-risk': { get: { summary: 'Tenant-scoped fleet risk ranking', responses: { '200': { description: 'Ranked assets' } } } },
  },
} as const;
