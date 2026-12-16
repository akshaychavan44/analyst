import "server-only";
import nodemailer from "nodemailer";

/**
 * Sends email through a Gmail account using a Google "app password"
 * (free, no domain needed, about 500 emails a day). Any other SMTP
 * server works too by setting SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS.
 */
function transport() {
  const user = process.env.SMTP_USER || process.env.GMAIL_USER;
  const pass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  if (!user || !pass) throw new Error("EMAIL_NOT_SET_UP");
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  return { user, t: nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } }) };
}

export const emailConfigured = () =>
  Boolean((process.env.SMTP_USER || process.env.GMAIL_USER) && (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD));

export interface Attachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export async function sendEmail(to: string[], subject: string, html: string, attachments: Attachment[] = []) {
  const { user, t } = transport();
  await t.sendMail({ from: `"AskSheet" <${user}>`, to: to.join(", "), subject, html, attachments });
}

export const EMAIL_SETUP_MESSAGE =
  "Email is not set up yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Vercel (see the setup steps), then try again.";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export { esc as escapeHtml };
