import "server-only";
import postgres from "postgres";

let client: postgres.Sql | null = null;
let schemaReady: Promise<void> | null = null;

/**
 * Connects to the Supabase Postgres database. The Supabase–Vercel integration
 * already put POSTGRES_URL in the Vercel settings, so nothing to set up by hand.
 */
export function sql(): postgres.Sql {
  if (!client) {
    const raw = process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING || process.env.DATABASE_URL;
    if (!raw) throw new Error("MISSING_DATABASE_URL");
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    url.search = ""; // drop extras like ?supa=… that Postgres would reject
    client = postgres(url.toString(), {
      ssl: local ? false : { rejectUnauthorized: false },
      prepare: false, // required by Supabase's connection pooler
      max: 3,
      idle_timeout: 20,
      onnotice: () => {},
    });
  }
  return client;
}

const SCHEMA = `
create table if not exists public.datasets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  source text not null default '',
  sheet_url text,
  storage_path text not null,
  row_count integer not null default 0,
  columns jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  owner_email text,
  title text not null,
  question text not null default '',
  explanation text not null default '',
  sql text not null,
  chart jsonb not null default '{"type":"none","x":null,"y":[]}',
  tables text[] not null default '{}',
  schedule text not null default 'none' check (schedule in ('none','daily','weekly','monthly')),
  schedule_day integer not null default 1,
  format text not null default 'excel' check (format in ('excel','pdf','both')),
  recipients text[] not null default '{}',
  last_result jsonb,
  last_run_at timestamptz,
  last_sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists reports_user_idx on public.reports (user_id);
-- Notes / documentation kept with each report (what it is for, data source, how numbers are worked out).
alter table public.reports add column if not exists notes text not null default '';

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  report_id uuid not null references public.reports(id) on delete cascade,
  column_name text not null,
  measure text not null default 'latest' check (measure in ('latest','total')),
  condition text not null check (condition in ('drops_pct','rises_pct','below','above')),
  threshold double precision not null,
  last_value double precision,
  last_checked_at timestamptz,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists alerts_report_idx on public.alerts (report_id);

-- Only the server (which checks who is signed in) may read or write these tables.
alter table public.datasets enable row level security;
alter table public.reports enable row level security;
alter table public.alerts enable row level security;
`;

/** Creates the tables on first use. Safe to run many times. */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = sql()
      .unsafe(SCHEMA)
      .then(() => undefined)
      .catch((e) => {
        schemaReady = null;
        throw e;
      });
  }
  return schemaReady;
}

/** Ready-to-use database handle with the tables guaranteed to exist. */
export async function db(): Promise<postgres.Sql> {
  await ensureSchema();
  return sql();
}
