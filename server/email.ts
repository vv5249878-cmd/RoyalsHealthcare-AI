import nodemailer from 'nodemailer';
import { db } from './db.ts';

export interface NotificationInput {
  recipientRole: 'admin' | 'patient';
  recipientId: number | null;
  recipientEmail: string;
  eventType: string;
  subject: string;
  bodyPreview: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export async function dispatchNotification(input: NotificationInput): Promise<{
  id: number;
  deliveryMode: 'smtp_sent' | 'simulated' | 'failed';
  deliveryNote: string;
}> {
  let deliveryMode: 'smtp_sent' | 'simulated' | 'failed' = 'simulated';
  let deliveryNote =
    'SMTP not configured. Event recorded in demo/simulation log — no external email was sent.';

  if (isSmtpConfigured()) {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: input.recipientEmail,
        subject: input.subject,
        text: `${input.bodyPreview}\n\nFor your privacy, please sign in to the hospital portal to view full details.`,
      });
      deliveryMode = 'smtp_sent';
      deliveryNote = 'Delivered via configured SMTP server.';
    } catch (err) {
      deliveryMode = 'failed';
      deliveryNote =
        err instanceof Error
          ? `SMTP delivery failed: ${err.message}`
          : 'SMTP delivery failed.';
    }
  }

  const cleanEmail = input.recipientEmail.trim().toLowerCase();
  const result = db
    .prepare(`
      INSERT INTO notifications (
        recipient_role, recipient_id, recipient_email, event_type,
        subject, body_preview, delivery_mode, delivery_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      input.recipientRole,
      input.recipientId,
      cleanEmail,
      input.eventType,
      input.subject,
      input.bodyPreview,
      deliveryMode,
      deliveryNote
    );

  if (input.recipientRole === 'patient' && input.recipientId) {
    try {
      db.prepare("UPDATE patients SET last_notification_at = datetime('now') WHERE id = ?").run(
        input.recipientId
      );
    } catch {
      // ignore if column not yet migrated
    }
  }

  return {
    id: Number(result.lastInsertRowid),
    deliveryMode,
    deliveryNote,
  };
}
