import { v4 as uuid } from 'uuid';
import { execute } from '../db/query';
import { sendEmail } from './mailer';

export type NotificationChannel = 'EMAIL' | 'WHATSAPP' | 'SMS';

export interface NotificationDispatchInput {
  organisationId: string;
  channel: NotificationChannel;
  recipient: string;
  eventType: string;
  entityId?: string | null;
  subject?: string;
  body: string;
}

export interface NotificationDispatchResult {
  notification_id: string;
  channel: NotificationChannel;
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  provider: string;
  provider_message_id?: string | null;
  error?: string | null;
}

async function sendWhatsApp(to: string, body: string): Promise<{
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  provider: string;
  messageId?: string;
  error?: string;
}> {
  const apiUrl = process.env.WHATSAPP_API_URL?.trim();
  const token = process.env.WHATSAPP_API_TOKEN?.trim();
  if (!apiUrl || !token) {
    return { status: 'SKIPPED', provider: 'noop' };
  }
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { status: 'FAILED', provider: 'whatsapp-cloud', error: `HTTP ${res.status}: ${errText.slice(0, 180)}` };
    }
    const json = (await res.json().catch(() => null)) as { messages?: Array<{ id?: string }> } | null;
    return { status: 'SENT', provider: 'whatsapp-cloud', messageId: json?.messages?.[0]?.id };
  } catch (err) {
    return {
      status: 'FAILED',
      provider: 'whatsapp-cloud',
      error: err instanceof Error ? err.message : 'WhatsApp dispatch error',
    };
  }
}

async function sendSms(to: string, body: string): Promise<{
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  provider: string;
  messageId?: string;
  error?: string;
}> {
  const apiUrl = process.env.SMS_API_URL?.trim();
  const apiKey = process.env.SMS_API_KEY?.trim();
  if (!apiUrl || !apiKey) {
    return { status: 'SKIPPED', provider: 'noop' };
  }
  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to,
        from: process.env.SMS_FROM?.trim() || 'GRDGRD',
        message: body,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { status: 'FAILED', provider: 'sms-http', error: `HTTP ${res.status}: ${errText.slice(0, 180)}` };
    }
    const json = (await res.json().catch(() => null)) as { id?: string; message_id?: string } | null;
    return { status: 'SENT', provider: 'sms-http', messageId: json?.id || json?.message_id };
  } catch (err) {
    return {
      status: 'FAILED',
      provider: 'sms-http',
      error: err instanceof Error ? err.message : 'SMS dispatch error',
    };
  }
}

/**
 * Dispatches an outbound notification on EMAIL, WHATSAPP, or SMS and records
 * the exact delivery status inside `notification_log` (gracefully skipping when
 * a provider key is not configured so workflows never crash).
 */
export async function dispatchNotification(
  input: NotificationDispatchInput
): Promise<NotificationDispatchResult> {
  const notificationId = `NTF-${uuid().slice(0, 8).toUpperCase()}`;
  let status: 'SENT' | 'SKIPPED' | 'FAILED' = 'SKIPPED';
  let provider = 'noop';
  let messageId: string | undefined;
  let error: string | undefined;

  if (input.channel === 'EMAIL') {
    const mail = await sendEmail({
      to: input.recipient,
      subject: input.subject || `[GridGuard AI] ${input.eventType}`,
      text: input.body,
    });
    provider = mail.provider;
    messageId = mail.message_id;
    error = mail.error;
    if (mail.delivered) status = 'SENT';
    else if (mail.provider === 'noop') status = 'SKIPPED';
    else status = 'FAILED';
  } else if (input.channel === 'WHATSAPP') {
    const wa = await sendWhatsApp(input.recipient, input.body);
    status = wa.status;
    provider = wa.provider;
    messageId = wa.messageId;
    error = wa.error;
  } else {
    const sms = await sendSms(input.recipient, input.body);
    status = sms.status;
    provider = sms.provider;
    messageId = sms.messageId;
    error = sms.error;
  }

  await execute(
    `INSERT INTO notification_log (
       notification_id, organisation_id, channel, recipient, event_type,
       entity_id, subject, body, status, provider, provider_message_id, error, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      notificationId,
      input.organisationId,
      input.channel,
      input.recipient,
      input.eventType,
      input.entityId ?? null,
      input.subject ?? null,
      input.body,
      status,
      provider,
      messageId ?? null,
      error ?? null,
      new Date().toISOString(),
    ],
    input.organisationId
  );

  return {
    notification_id: notificationId,
    channel: input.channel,
    status,
    provider,
    provider_message_id: messageId ?? null,
    error: error ?? null,
  };
}

/**
 * Sends an operational alert notification to configured org/on-call recipients
 * across EMAIL, WHATSAPP, and SMS without failing caller workflows.
 */
export async function notifyAlertEvent(params: {
  organisationId: string;
  eventType: string;
  entityId: string;
  subject: string;
  body: string;
  emailRecipient?: string;
  phoneRecipient?: string;
}): Promise<NotificationDispatchResult[]> {
  const email = params.emailRecipient || process.env.ALERT_EMAIL_TO?.trim() || 'ops@gridguard.local';
  const phone = params.phoneRecipient || process.env.ALERT_PHONE_TO?.trim() || 'on-call-unconfigured';

  const channels: NotificationDispatchInput[] = [
    {
      organisationId: params.organisationId,
      channel: 'EMAIL',
      recipient: email,
      eventType: params.eventType,
      entityId: params.entityId,
      subject: params.subject,
      body: params.body,
    },
    {
      organisationId: params.organisationId,
      channel: 'WHATSAPP',
      recipient: phone,
      eventType: params.eventType,
      entityId: params.entityId,
      body: params.body,
    },
    {
      organisationId: params.organisationId,
      channel: 'SMS',
      recipient: phone,
      eventType: params.eventType,
      entityId: params.entityId,
      body: params.body,
    },
  ];

  const results: NotificationDispatchResult[] = [];
  for (const ch of channels) {
    try {
      results.push(await dispatchNotification(ch));
    } catch (err) {
      console.error(`[NOTIFY] ${ch.channel} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return results;
}
