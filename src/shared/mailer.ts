import nodemailer from 'nodemailer';
import { config } from './config.js';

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
    const { host, port, user, password, from } = config.mail;
    const configured = Boolean(host && port && user && password && from);

    if (!configured && !this.missingSettingsLogged) {
      this.missingSettingsLogged = true;
      console.warn('Mail settings are incomplete (SMTP_*): emails will not be sent.');
    }

    return configured;
  }

  async send({ to, subject, text }: PlainTextMail): Promise<void> {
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
