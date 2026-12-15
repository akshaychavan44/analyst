import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { TEMPLATES, toKey } from "@/lib/records/fields";
import { withUser } from "@/lib/server/api";
import { db } from "@/lib/server/db";
import { toList } from "@/lib/server/records";

const fieldSchema = z.object({
  key: z.string().max(60).optional(),
  label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "number", "date", "email", "phone", "choice"]),
  required: z.boolean().optional(),
  unique: z.boolean().optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
});
const schema = z.object({
  name: z.string().trim().min(1).max(80),
  template: z.enum(["customers", "employees"]).optional(),
  fields: z.array(fieldSchema).max(60).optional(),
});

/** All record lists (Customers, Employees, …) with how many records each has. */
export const GET = withUser(async (user) => {
  const sql = await db();
  const rows = await sql`select l.*, (select count(*) from records r where r.list_id = l.id) as count
    from record_lists l where l.user_id = ${user.id} order by l.created_at`;
  return NextResponse.json({ lists: rows.map(toList) });
});

/** Creates a list from a ready template (customers / employees) or with its own fields. */
export const POST = withUser(async (user, request: NextRequest) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please give the list a name and valid fields." }, { status: 400 });
  const { name, template } = parsed.data;
  let fields = template ? TEMPLATES[template].fields : parsed.data.fields ?? [];
  if (!fields.length) return NextResponse.json({ error: "Add at least one field." }, { status: 400 });
  const seen = new Set<string>();
  fields = fields.map((f) => {
    let key = toKey(f.key || f.label);
    while (seen.has(key)) key = `${key}_2`;
    seen.add(key);
    return { ...f, key, options: f.type === "choice" ? f.options ?? [] : undefined };
  });
  const sql = await db();
  const [exists] = await sql`select 1 from record_lists where user_id = ${user.id} and lower(name) = lower(${name})`;
  if (exists) return NextResponse.json({ error: `You already have a list called “${name}”.` }, { status: 400 });
  const [row] = await sql`insert into record_lists (user_id, name, kind, fields)
    values (${user.id}, ${name}, ${template ?? "other"}, ${sql.json(JSON.parse(JSON.stringify(fields)))}) returning *`;
  return NextResponse.json({ list: toList({ ...row, count: 0 }) });
});
