import "server-only";
import { randomBytes } from "node:crypto";
import type { QueryResult } from "@/lib/data/types";
import type { ShareLink, SharedDashboard } from "@/lib/reports/types";
import { db } from "./db";

/**
 * The view-only share link. Anyone with the link sees the chosen reports' last saved results: no account, no
 * queries run, and nothing else (no SQL, questions, notes, emails or file names). Switching it off deletes the
 * token, so an old link can never work again.
 */

/** Rows of one report a visitor gets; the page says when there are more. */
const SHARED_ROWS = 500;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

const toLink = (r: Record<string, unknown>): ShareLink => ({
  token: String(r.token),
  title: String(r.title),
  report_ids: r.report_ids as string[],
  opens: Number(r.opens),
  last_opened_at: iso(r.last_opened_at),
});

export async function getShare(userId: string): Promise<ShareLink | null> {
  const sql = await db();
  const [row] = await sql`select * from share_links where user_id = ${userId}`;
  return row ? toLink(row) : null;
}

/** Switches the link on, or changes what it shows. An existing link keeps its address. */
export async function saveShare(userId: string, title: string, reportIds: string[]): Promise<ShareLink> {
  const sql = await db();
  // Only this account's own reports can be shared.
  const own = (await sql`select id from reports where user_id = ${userId} and id = any(${reportIds}::uuid[])`).map((r) => String(r.id));
  if (!own.length) throw new Error("Pick at least one report to share.");
  const [row] = await sql`
    insert into share_links (user_id, token, title, report_ids) values (${userId}, ${randomBytes(32).toString("base64url")}, ${title}, ${own}::uuid[])
    on conflict (user_id) do update set title = excluded.title, report_ids = excluded.report_ids
    returning *`;
  return toLink(row);
}

export async function stopShare(userId: string): Promise<void> {
  const sql = await db();
  await sql`delete from share_links where user_id = ${userId}`;
}

/** What a visitor sees, or null when the link is off, wrong, or its owner can't use AskSheet any more. */
export async function viewShare(token: string, count: boolean): Promise<SharedDashboard | null> {
  if (!TOKEN.test(token)) return null;
  const sql = await db();
  const [link] = await sql`
    select s.* from share_links s where s.token = ${token}
    and not exists (select 1 from app_users a where a.user_id = s.user_id and a.status <> 'approved')`;
  if (!link) return null;
  const reports = await sql`
    select id, title, explanation, chart, last_result, last_run_at from reports
    where user_id = ${link.user_id} and id = any(${link.report_ids}::uuid[]) order by created_at desc`;
  if (count) await sql`update share_links set opens = opens + 1, last_opened_at = now() where user_id = ${link.user_id} and token = ${token}`;
  return {
    title: String(link.title),
    reports: reports.map((r) => {
      const result = r.last_result as QueryResult | null;
      return {
        id: String(r.id),
        title: String(r.title),
        explanation: String(r.explanation),
        chart: r.chart,
        result: result && { columns: result.columns, rows: result.rows.slice(0, SHARED_ROWS) },
        rowCount: result?.rows.length ?? 0,
        updated_at: iso(r.last_run_at),
      };
    }),
  };
}
