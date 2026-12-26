import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { escapeHtml, sendEmail } from "./email";

/**
 * Account approval: a new account can sign in but cannot use AskSheet until the admin
 * (ADMIN_EMAIL in Vercel) approves it from the email we send, or from Settings.
 */
export type AccessStatus = "pending" | "approved" | "rejected";
export type AccessUser = { id: string; email: string | null };

export const adminEmail = () => (process.env.ADMIN_EMAIL || process.env.GMAIL_USER || "").trim().toLowerCase();
export const isAdmin = (email: string | null | undefined) => Boolean(email && adminEmail() && email.trim().toLowerCase() === adminEmail());

function secret(): string {
  const s = process.env.ACCESS_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.CRON_SECRET;
  if (!s) throw new Error("MISSING_SUPABASE_SECRET");
  return s;
}

export const sign = (value: string) => createHmac("sha256", secret()).update(`asksheet-access:${value}`).digest("base64url");

export function verifySignature(value: string, sig: string | null | undefined): boolean {
  if (!sig) return false;
  const a = Buffer.from(sign(value));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Short-lived "this user is approved" cookie, so the database isn't asked on every click. */
export const ACCESS_COOKIE = "asksheet-access";
export const ACCESS_COOKIE_SECONDS = 15 * 60;
export function accessCookieValue(userId: string): string {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_COOKIE_SECONDS;
  return `${exp}.${sign(`${userId}:${exp}`)}`;
}
export function accessCookieValid(userId: string, value: string | undefined): boolean {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  if (!exp || Number(exp) < Date.now() / 1000) return false;
  return verifySignature(`${userId}:${exp}`, sig);
}

/** The user's approval status. The first time we see a new account it is put on hold and the admin is emailed. */
export async function accessStatus(user: AccessUser, origin: string): Promise<AccessStatus> {
  if (isAdmin(user.email)) return "approved";
  const q = await db();
  const rows = await q<{ status: AccessStatus }[]>`select status from public.app_users where user_id = ${user.id}`;
  if (rows.length) return rows[0].status;
  const added = await q`insert into public.app_users (user_id, email) values (${user.id}, ${user.email})
    on conflict (user_id) do nothing returning user_id`;
  if (added.length) await notifyAdmin(user, origin).catch((e) => console.error("access email", e));
  return "pending";
}

export const isUuid = (s: string | null | undefined): s is string =>
  Boolean(s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));

export const decisionLink = (origin: string, userId: string, action: "approve" | "reject") =>
  `${origin}/access?u=${userId}&a=${action}&t=${sign(`${userId}:${action}`)}`;

async function notifyAdmin(user: AccessUser, origin: string) {
  const to = adminEmail();
  if (!to) return;
  const who = escapeHtml(user.email ?? "(no email)");
  const button = (href: string, label: string, bg: string) =>
    `<a href="${href}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:${bg};color:#fff;text-decoration:none;font-weight:600;margin-right:8px">${label}</a>`;
  await sendEmail(
    [to],
    `AskSheet: ${user.email ?? "someone"} wants an account`,
    `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111">
      <p><b>${who}</b> just made an AskSheet account. They can't use the app until you approve them.</p>
      <p style="margin:24px 0">${button(decisionLink(origin, user.id, "approve"), "Approve", "#111111")}${button(decisionLink(origin, user.id, "reject"), "Reject", "#b42318")}</p>
      <p style="color:#666;font-size:13px">You can change this later in AskSheet → Settings → Who can use AskSheet.</p>
    </div>`,
  );
}

/** Approves or rejects an account. Approved people get a short email saying they can sign in. */
export async function decide(userId: string, action: "approve" | "reject", origin: string): Promise<{ email: string | null; status: AccessStatus } | null> {
  const status: AccessStatus = action === "approve" ? "approved" : "rejected";
  const q = await db();
  const rows = await q<{ email: string | null; old: AccessStatus }[]>`
    with prev as (select status from public.app_users where user_id = ${userId})
    update public.app_users set status = ${status}, decided_at = now()
    where user_id = ${userId} returning email, (select status from prev) as old`;
  if (!rows.length) return null;
  const { email, old } = rows[0];
  if (status === "approved" && old !== "approved" && email) {
    await sendEmail(
      [email],
      "Your AskSheet account is approved",
      `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111">
        <p>Good news: your AskSheet account is approved.</p>
        <p><a href="${origin}/login" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#111;color:#fff;text-decoration:none;font-weight:600">Sign in to AskSheet</a></p>
      </div>`,
    ).catch((e) => console.error("approved email", e));
  }
  return { email, status };
}

export async function listAccounts() {
  const q = await db();
  return q<{ user_id: string; email: string | null; status: AccessStatus; created_at: string; decided_at: string | null }[]>`
    select user_id, email, status, created_at, decided_at from public.app_users
    order by (status = 'pending') desc, created_at desc limit 500`;
}

export async function accountEmail(userId: string): Promise<{ email: string | null; status: AccessStatus } | null> {
  const q = await db();
  const rows = await q<{ email: string | null; status: AccessStatus }[]>`select email, status from public.app_users where user_id = ${userId}`;
  return rows[0] ?? null;
}
