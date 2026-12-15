/** A person who looks after some data. Problems in matching tables/columns are sent to them. */
export interface TeamOwner {
  id: string;
  name: string;
  email: string;
  team: string;
  /** Part of a table/file name, e.g. "sales" (blank = any table). */
  table_match: string;
  /** Part of a column name, e.g. "phone" (blank = any column). */
  column_match: string;
}

export interface IssueTask {
  id: string;
  table_name: string;
  source: string;
  kind: string;
  column_name: string | null;
  title: string;
  advice: string;
  row_count: number;
  sample: { row: number; value: string; note?: string }[];
  owner_name: string;
  owner_email: string;
  team: string;
  note: string;
  status: "open" | "fixed";
  fixed_how: "marked" | "auto" | null;
  sent_at: string | null;
  reminded_at: string | null;
  fixed_at: string | null;
  created_at: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Picks who should fix a problem: an owner set for both the table and the column wins,
 * then one set for the column, then for the table, then a catch-all owner.
 */
export function ownerFor(owners: TeamOwner[], table: string, column: string | null): TeamOwner | null {
  const t = norm(table);
  const c = norm(column ?? "");
  let best: { o: TeamOwner; score: number } | null = null;
  for (const o of owners) {
    const tm = norm(o.table_match);
    const cm = norm(o.column_match);
    if (tm && !t.includes(tm)) continue;
    if (cm && !(c && c.includes(cm))) continue;
    const score = (cm ? 2 : 0) + (tm ? 1 : 0);
    if (!best || score > best.score) best = { o, score };
  }
  return best?.o ?? null;
}

/** Same problem = same table, kind and column. Used to spot problems that are gone after a re-upload. */
export const issueKey = (kind: string, column: string | null) => `${kind}|${column ?? ""}`;
