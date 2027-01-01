import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { datasetPath, signedUpload } from "@/lib/server/storage";

const schema = z.object({
  name: z.string().regex(/^[a-z_][a-z0-9_]{0,99}$/),
  source: z.string().max(300),
  sheetUrl: z.string().url().max(2000).nullable(),
  recordsListId: z.string().uuid().nullable().optional(),
  rowCount: z.number().int().min(0),
  columns: z.array(z.object({ name: z.string().max(200), type: z.string().max(100) })).max(300),
});

/** The uploaded tables saved reports run on, and which reports use each one. */
export const GET = withUser(async (user) => {
  const sql = await db();
  const rows = await sql`
    select d.name, coalesce(array_agg(r.id) filter (where r.id is not null), '{}') as reports
    from datasets d left join reports r on r.user_id = d.user_id and d.name = any(r.tables)
    where d.user_id = ${user.id} and d.sheet_url is null and d.records_list_id is null group by d.name`;
  return NextResponse.json({ datasets: rows });
});

/** Records a table for saved reports and returns a one-time link to upload its data. */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid table details." }, { status: 400 });
  const d = parsed.data;
  const path = datasetPath(user.id, d.name);
  const upload = await signedUpload(path);
  const sql = await db();
  await sql`
    insert into datasets (user_id, name, source, sheet_url, records_list_id, storage_path, row_count, columns, updated_at)
    values (${user.id}, ${d.name}, ${d.source}, ${d.sheetUrl}, ${d.recordsListId ?? null}, ${path}, ${d.rowCount}, ${sql.json(d.columns)}, now())
    on conflict (user_id, name) do update set
      source = excluded.source, sheet_url = excluded.sheet_url, records_list_id = excluded.records_list_id, storage_path = excluded.storage_path,
      row_count = excluded.row_count, columns = excluded.columns, updated_at = now()`;
  return NextResponse.json(upload);
});
