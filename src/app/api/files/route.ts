import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { ALL_MAX_BYTES, FILE_MAX_BYTES, USER_MAX_BYTES, cloudChoice, cloudPath, setCloudChoice } from "@/lib/server/files";
import { deleteFiles, signedDownloads, signedUpload } from "@/lib/server/storage";

/** The account's cloud choice and its files, each with a short-lived private download link. */
export const GET = withUser(async (user, request: NextRequest) => {
  const choice = await cloudChoice(user);
  const sql = await db();
  const rows = await sql`
    select id, info, hash, bytes, storage_path from user_files where user_id = ${user.id} and ready order by created_at, id`;
  const links = request.nextUrl.searchParams.has("summary") ? new Map() : await signedDownloads(rows.map((r) => r.storage_path));
  return NextResponse.json({
    ...choice,
    limit: USER_MAX_BYTES,
    files: rows.map((r) => ({ id: r.id, info: r.info, hash: r.hash, bytes: Number(r.bytes), url: links.get(r.storage_path) ?? null })),
  });
});

const fileSchema = z.object({
  id: z.uuid(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().min(1),
  info: z.looseObject({
    name: z.string().regex(/^[a-z_][a-z0-9_]{0,99}$/),
    source: z.string().max(300),
    rowCount: z.number().int().min(0),
    columns: z.array(z.object({ name: z.string().max(200), type: z.string().max(1000) })).max(2000),
  }),
});

/** Step 1 of saving a file: reserves a place and returns a one-time upload link. PUT /api/files/[id] finishes it. */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = fileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid file details." }, { status: 400 });
  const f = parsed.data;
  if (!(await cloudChoice(user)).enabled) return NextResponse.json({ error: "Cloud saving is off." }, { status: 409 });
  if (f.bytes > FILE_MAX_BYTES) return NextResponse.json({ error: "This file is too big for cloud storage (50 MB)." }, { status: 413 });

  const sql = await db();
  const [used] = await sql`
    select coalesce(sum(bytes) filter (where user_id = ${user.id}), 0)::float8 as mine, coalesce(sum(bytes), 0)::float8 as everyone
    from user_files where ready`;
  if (used.mine + f.bytes > USER_MAX_BYTES) {
    return NextResponse.json({ error: "Your cloud storage is full (200 MB). Remove files you no longer need." }, { status: 413 });
  }
  if (used.everyone + f.bytes > ALL_MAX_BYTES) {
    return NextResponse.json({ error: "AskSheet's free cloud storage is full." }, { status: 413 });
  }

  const path = cloudPath(user.id, f.id);
  const saved = await sql`
    insert into user_files (id, user_id, info, hash, bytes, storage_path)
    values (${f.id}, ${user.id}, ${sql.json(JSON.parse(JSON.stringify(f.info)))}, ${f.hash}, ${f.bytes}, ${path})
    on conflict (id) do update set info = excluded.info, hash = excluded.hash, bytes = excluded.bytes
      where user_files.user_id = ${user.id} and not user_files.ready
    returning id`;
  if (!saved.length) return NextResponse.json({ error: "This file is already saved." }, { status: 409 });
  return NextResponse.json(await signedUpload(path));
});

/** Switches cloud saving on or off. Switching it off deletes the cloud copies. */
export const PATCH = withUser(async (user, request: NextRequest) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  await setCloudChoice(user, parsed.data.enabled);
  if (!parsed.data.enabled) {
    const sql = await db();
    const rows = await sql`select id, storage_path from user_files where user_id = ${user.id}`;
    await deleteFiles(rows.map((r) => r.storage_path));
    if (rows.length) await sql`delete from user_files where user_id = ${user.id} and id = any(${rows.map((r) => r.id)}::uuid[])`;
  }
  return NextResponse.json({ ok: true });
});
