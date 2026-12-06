import nodemailer from 'nodemailer';
import { config } from './config.js';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export interface PlainTextMail {
  to: string;
  subject: string;
  text: string;
}

// Line breaks and control characters would let user text break out of a header.
const toHeaderValue = (value: string) => value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

export class Mailer {
  private missingSettingsLogged = false;

  isConfigured(): boolean {
    const { host, port, user, password, from, brevoApiKey, brevoSender } = config.mail;
    const configured = Boolean(
      (brevoApiKey && brevoSender) || (host && port && user && password && from)
    );

    if (!configured && !this.missingSettingsLogged) {
      this.missingSettingsLogged = true;
      console.warn('Mail settings are incomplete (BREVO_* or SMTP_*): emails will not be sent.');
    }

    return configured;
  }

  async send(mail: PlainTextMail): Promise<void> {
    if (config.mail.brevoApiKey && config.mail.brevoSender) return this.sendWithBrevo(mail);
    return this.sendWithSmtp(mail);
  }

  // Brevo's HTTPS API (port 443) works where the host blocks outbound SMTP.
  private async sendWithBrevo({ to, subject, text }: PlainTextMail): Promise<void> {
    const { brevoApiKey, brevoSender } = config.mail;
    const response = await fetch(BREVO_URL, {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { email: brevoSender, name: 'Discover' },
        to: [{ email: to }],
        subject: toHeaderValue(subject),
        textContent: text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // The response body may echo the key or the address, so only the status travels.
      throw Object.assign(new Error(`Brevo rejected the message (HTTP ${response.status})`), {
        code: 'BREVO_HTTP_ERROR',
        responseCode: response.status,
      });
    }
  }

  private async sendWithSmtp({ to, subject, text }: PlainTextMail): Promise<void> {
    const { host, port, user, password, from } = config.mail;
    const secure = port === 465;
    const transport = nodemailer.createTransport({
      host,
      port,
      secure,
      requireTLS: !secure, // never send the credentials over an unencrypted connection
      auth: { user, pass: password },
    });

    await transport.sendMail({
      from,
      // The object form keeps the value from being parsed as a list of addresses.
      to: { name: '', address: to },
      subject: toHeaderValue(subject),
      text,
    });
  }
}
