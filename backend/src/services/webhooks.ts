import crypto from 'crypto';
import { v4 as uuid } from 'uuid';
import { getDatabaseDriver } from '../db/adapter';
import { execute, queryAll } from '../db/query';

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^0\.0\.0\.0$/,
];

export function isSafeWebhookUrl(rawUrl: string): { safe: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: 'Invalid webhook URL.' };
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    return { safe: false, reason: 'Only HTTPS (or HTTP in dev/test) webhook URLs are allowed.' };
  }
  const allowPrivate = process.env.ALLOW_PRIVATE_WEBHOOKS === 'true';
  if (!allowPrivate) {
    if (parsed.protocol !== 'https:') {
      return { safe: false, reason: 'Production webhooks must use HTTPS.' };
    }
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
      return { safe: false, reason: 'Webhook target cannot point to localhost or private network addresses.' };
    }
  }
  return { safe: true };
}

export function signWebhookPayload(secret: string, timestamp: string, payloadJson: string): string {
  const hmac = crypto.createHmac('sha256', secret).update(`${timestamp}.${payloadJson}`).digest('hex');
  return `sha256=${hmac}`;
}

export async function deliverWebhook(params: {
  webhookId: string;
  organisationId: string;
  targetUrl: string;
  signingSecret: string;
  eventType: string;
  payload: Record<string, any>;
}): Promise<{
  delivery_id: string;
  status: 'DELIVERED' | 'FAILED' | 'BLOCKED';
  status_code: number | null;
  signature: string;
  error?: string;
}> {
  const deliveryId = `WHD-${uuid().slice(0, 8).toUpperCase()}`;
  const timestamp = new Date().toISOString();
  const payloadJson = JSON.stringify({ event: params.eventType, timestamp, data: params.payload });
  const signature = signWebhookPayload(params.signingSecret, timestamp, payloadJson);

  const check = isSafeWebhookUrl(params.targetUrl);
  if (!check.safe) {
    await execute(
      `INSERT INTO webhook_deliveries (delivery_id, webhook_id, organisation_id, event_type, payload_json, status_code, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'BLOCKED', ?, ?)`,
      [deliveryId, params.webhookId, params.organisationId, params.eventType, payloadJson, check.reason || 'Blocked URL', timestamp],
      params.organisationId
    );
    return { delivery_id: deliveryId, status: 'BLOCKED', status_code: null, signature, error: check.reason };
  }

  let status: 'DELIVERED' | 'FAILED' = 'FAILED';
  let statusCode: number | null = null;
  let error: string | undefined;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(params.targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GridGuard-Event': params.eventType,
        'X-GridGuard-Timestamp': timestamp,
        'X-GridGuard-Signature': signature,
      },
      body: payloadJson,
      signal: controller.signal,
    });
    clearTimeout(timer);
    statusCode = res.status;
    if (res.ok) status = 'DELIVERED';
    else error = `HTTP ${res.status}`;
  } catch (err) {
    error = err instanceof Error ? err.message : 'Webhook network error';
  }

  await execute(
    `INSERT INTO webhook_deliveries (delivery_id, webhook_id, organisation_id, event_type, payload_json, status_code, status, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [deliveryId, params.webhookId, params.organisationId, params.eventType, payloadJson, statusCode, status, error || null, timestamp],
    params.organisationId
  );

  return { delivery_id: deliveryId, status, status_code: statusCode, signature, error };
}

export async function dispatchOrgWebhooks(
  organisationId: string,
  eventType: 'alert.created' | 'alert.escalated' | 'work_order.created' | 'work_order.completed' | 'ping',
  payload: Record<string, any>
): Promise<number> {
  const enabledVal = getDatabaseDriver() === 'postgres' ? true : 1;
  const hooks = await queryAll<Record<string, any>>(
    'SELECT webhook_id, target_url, signing_secret, events FROM webhooks WHERE organisation_id = ? AND enabled = ?',
    [organisationId, enabledVal],
    organisationId
  );

  let dispatched = 0;
  for (const wh of hooks) {
    let subscribed: string[] = [];
    try {
      const parsed = JSON.parse(String(wh.events || '[]'));
      if (Array.isArray(parsed)) subscribed = parsed;
    } catch {
      subscribed = [];
    }
    if (!subscribed.includes(eventType)) continue;
    try {
      await deliverWebhook({
        webhookId: wh.webhook_id,
        organisationId,
        targetUrl: wh.target_url,
        signingSecret: wh.signing_secret,
        eventType,
        payload,
      });
      dispatched += 1;
    } catch (err) {
      console.warn('[WEBHOOK] Auto-dispatch error:', err instanceof Error ? err.message : err);
    }
  }
  return dispatched;
}

export function sanitizeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function toCsv(rows: Array<Record<string, any>>, columns: string[]): string {
  const header = columns.join(',');
  const lines = rows.map((row) => columns.map((col) => sanitizeCsvCell(row[col])).join(','));
  return [header, ...lines].join('\n');
}
