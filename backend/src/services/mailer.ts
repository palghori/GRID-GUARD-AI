export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailResult {
  delivered: boolean;
  provider: 'resend' | 'noop';
  message_id?: string;
  error?: string;
}

/**
 * Provider-agnostic outbound email adapter.
 * Uses Resend HTTP API when RESEND_API_KEY and EMAIL_FROM are configured;
 * falls back cleanly to a non-failing noop in local/dev environments.
 */
export async function sendEmail(msg: MailMessage): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    return { delivered: false, provider: 'noop' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
        ...(msg.html ? { html: msg.html } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { delivered: false, provider: 'resend', error: `HTTP ${res.status}: ${errText.slice(0, 180)}` };
    }

    const json = (await res.json().catch(() => null)) as { id?: string } | null;
    return { delivered: true, provider: 'resend', message_id: json?.id };
  } catch (err) {
    return {
      delivered: false,
      provider: 'resend',
      error: err instanceof Error ? err.message : 'Unknown email dispatch error',
    };
  }
}
