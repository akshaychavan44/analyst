import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { emailConfigured, emailIssues, toOwner, toTask } from "@/lib/server/issues";

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const issue = z.object({
  kind: z.string().max(50),
  column: z.string().max(200).nullable(),
  title: z.string().max(300),
  advice: z.string().max(1000),
  count: z.number().int().min(0),
  rows: z
    .array(z.object({ row: z.number(), value: z.string().max(500), note: z.string().max(500).optional(), record: z.record(z.string(), cell) }))
    .max(200),
});
const schema = z.object({
  table: z.string().max(200),
  source: z.string().max(300).default(""),
  note: z.string().max(2000).default(""),
  /** One entry per person; each gets one email with all of their problems. */
  sends: z
    .array(
      z.object({
        name: z.string().max(100).default(""),
        email: z.string().trim().email().max(200),
        team: z.string().max(100).default(""),
        issues: z.array(issue).min(1).max(30),
      }),
    )
    .min(1)
    .max(20),
});

/** The tracker: every problem sent to someone, open first. Also the owners list. */
export const GET = withUser(async (user) => {
  const sql = await db();
  const [tasks, owners] = await Promise.all([
    sql`select * from issue_tasks where user_id = ${user.id} order by (status = 'open') desc, created_at desc limit 500`,
    sql`select * from team_owners where user_id = ${user.id} order by team, name`,
  ]);
  return NextResponse.json({ tasks: tasks.map(toTask), owners: owners.map(toOwner), emailReady: emailConfigured() });
});

/**
 * Sends data-check problems to the people who must fix them and adds them to the tracker.
 * If email isn't set up, the problems are still tracked and a ready-made email is returned instead.
 */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { table, source, note, sends } = parsed.data;
  const sql = await db();
  const canEmail = emailConfigured();
  const results: { email: string; sent: boolean; error?: string; mailto?: string }[] = [];

  for (const s of sends) {
    let sent = false;
    let error: string | undefined;
    if (canEmail) {
      try {
        await emailIssues({ to: s.email, name: s.name, from: user.email, table, source, note, issues: s.issues });
        sent = true;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    }
    // Save each problem side by side (not one after another) so a long list doesn't take half a minute.
    await Promise.all(s.issues.map(async (i) => {
      // Same problem already open for this table? Update it instead of adding a duplicate.
      const sample = sql.json(i.rows.slice(0, 50).map((r) => ({ row: r.row, value: r.value, note: r.note })));
      const [existing] = await sql`
        select id from issue_tasks where user_id = ${user.id} and table_name = ${table} and kind = ${i.kind}
          and coalesce(column_name, '') = ${i.column ?? ""} and status = 'open'`;
      if (existing) {
        await sql`update issue_tasks set title = ${i.title}, advice = ${i.advice}, row_count = ${i.count}, sample = ${sample},
          owner_name = ${s.name}, owner_email = ${s.email.toLowerCase()}, team = ${s.team}, note = ${note},
          sent_at = ${sent ? sql`now()` : sql`sent_at`} where id = ${existing.id}`;
      } else {
        await sql`insert into issue_tasks (user_id, table_name, source, kind, column_name, title, advice, row_count, sample,
            owner_name, owner_email, team, note, sent_at)
          values (${user.id}, ${table}, ${source}, ${i.kind}, ${i.column}, ${i.title}, ${i.advice}, ${i.count}, ${sample},
            ${s.name}, ${s.email.toLowerCase()}, ${s.team}, ${note}, ${sent ? sql`now()` : null})`;
      }
    }));
    const body = `Problems found in ${table}:\n\n${s.issues.map((i) => `- ${i.title} (${i.count} rows): ${i.advice}`).join("\n")}${note ? `\n\n${note}` : ""}`;
    results.push({
      email: s.email,
      sent,
      error,
      mailto: sent ? undefined : `mailto:${encodeURIComponent(s.email)}?subject=${encodeURIComponent(`Please fix data problems in ${table}`)}&body=${encodeURIComponent(body.slice(0, 1500))}`,
    });
  }
  return NextResponse.json({ results, emailReady: canEmail });
});
