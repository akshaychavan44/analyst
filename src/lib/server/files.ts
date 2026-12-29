import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { isAdmin } from "./access";
import type { User } from "./api";

/** Free-plan limits: Supabase gives 1 GB for everything, reports included. */
export const FILE_MAX_BYTES = 50 * 1024 * 1024;
export const USER_MAX_BYTES = 200 * 1024 * 1024;
export const ALL_MAX_BYTES = 700 * 1024 * 1024;

export const cloudPath = (userId: string, id: string) => `${userId}/files/${id}.csv.gz`;

export interface CloudChoice {
  /** null = not chosen yet, so the app asks. */
  enabled: boolean | null;
  /** Changes every time cloud saving is switched on, so devices know older copies are gone. */
  epoch: string | null;
}

/** Whether this account saves its files in the cloud. The admin asked for it, so theirs starts on. */
export async function cloudChoice(user: User): Promise<CloudChoice> {
  const sql = await db();
  if (isAdmin(user.email)) {
    await sql`insert into user_prefs (user_id, cloud_files, cloud_epoch) values (${user.id}, true, ${randomUUID()})
      on conflict (user_id) do nothing`;
  }
  const [row] = await sql<{ cloud_files: boolean | null; cloud_epoch: string | null }[]>`
    select cloud_files, cloud_epoch from user_prefs where user_id = ${user.id}`;
  return { enabled: row?.cloud_files ?? null, epoch: row?.cloud_epoch ?? null };
}

export async function setCloudChoice(user: User, on: boolean): Promise<void> {
  const sql = await db();
  await sql`
    insert into user_prefs (user_id, cloud_files, cloud_epoch) values (${user.id}, ${on}, ${randomUUID()})
    on conflict (user_id) do update set
      cloud_epoch = case when user_prefs.cloud_files is distinct from excluded.cloud_files then excluded.cloud_epoch else user_prefs.cloud_epoch end,
      cloud_files = excluded.cloud_files`;
}
