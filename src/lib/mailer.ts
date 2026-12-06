/** Alerts and digests (SPEC.md §10.8, FR-20). Console by default; SMTP when SMTP_URL is set (P-1). */
import nodemailer from 'nodemailer';
import type { Config } from '../config.js';

export interface Mail {
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
  readonly sent: Mail[];
}

export function createMailer(cfg: Pick<Config, 'MAILER' | 'SMTP_URL' | 'ALERT_EMAIL_TO' | 'ALERT_EMAIL_FROM'>): Mailer {
  const sent: Mail[] = [];
  if (cfg.MAILER === 'smtp' && cfg.SMTP_URL && cfg.ALERT_EMAIL_TO) {
    const transport = nodemailer.createTransport(cfg.SMTP_URL);
    return {
      sent,
      async send(mail) {
        await transport.sendMail({ from: cfg.ALERT_EMAIL_FROM, to: cfg.ALERT_EMAIL_TO, subject: mail.subject, text: mail.text });
        sent.push(mail);
      },
    };
  }
  return {
    sent,
    async send(mail) {
      sent.push(mail);
      if (cfg.MAILER === 'console') console.log(JSON.stringify({ level: 'info', msg: 'mail (console mailer)', subject: mail.subject, text: mail.text }));
    },
  };
}
