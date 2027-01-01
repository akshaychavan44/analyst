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
-- Tables that come from a records list (customers/employees) are read live from the database.
alter table public.datasets add column if not exists records_list_id uuid;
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

-- Who looks after which data: problems in a matching table/column are sent to this person.
create table if not exists public.team_owners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  email text not null,
  team text not null default '',
  table_match text not null default '',
  column_match text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists team_owners_user_idx on public.team_owners (user_id);

-- Problems from the data check that were sent to someone to fix (open / fixed tracker).
create table if not exists public.issue_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  table_name text not null,
  source text not null default '',
  kind text not null,
  column_name text,
  title text not null,
  advice text not null default '',
  row_count integer not null default 0,
  sample jsonb not null default '[]',
  owner_name text not null default '',
  owner_email text not null,
  team text not null default '',
  note text not null default '',
  status text not null default 'open' check (status in ('open','fixed')),
  fixed_how text,
  sent_at timestamptz,
  reminded_at timestamptz,
  fixed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists issue_tasks_user_idx on public.issue_tasks (user_id, status);

-- Customer / employee records (Phase 3): a list has its own fields, each record is one row.
create table if not exists public.record_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  kind text not null default 'other',
  fields jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
create table if not exists public.records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  list_id uuid not null references public.record_lists(id) on delete cascade,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists records_list_idx on public.records (list_id);

-- Who may use the app: every new account waits here until the admin approves it.
create table if not exists public.app_users (
  user_id uuid primary key,
  email text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table public.app_users enable row level security;

-- Each account's choices. cloud_files: null = not asked yet.
create table if not exists public.user_prefs (
  user_id uuid primary key,
  cloud_files boolean,
  cloud_epoch uuid
);
alter table public.user_prefs enable row level security;

-- Uploaded files saved in the cloud, so they show on all of the account's devices.
-- Separate from "datasets", which holds the copies saved reports run on.
create table if not exists public.user_files (
  id uuid primary key,
  user_id uuid not null,
  info jsonb not null,
  hash text not null,
  bytes bigint not null,
  storage_path text not null,
  ready boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists user_files_user_idx on public.user_files (user_id);
alter table public.user_files enable row level security;

-- A view-only dashboard for someone without an account. No row = the link is off. The token is the link's secret part.
create table if not exists public.share_links (
  user_id uuid primary key,
  token text not null unique,
  title text not null default '',
  report_ids uuid[] not null default '{}',
  opens integer not null default 0,
  last_opened_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.share_links enable row level security;

-- Only the server (which checks who is signed in) may read or write these tables.
alter table public.datasets enable row level security;
alter table public.reports enable row level security;
alter table public.alerts enable row level security;
alter table public.team_owners enable row level security;
alter table public.issue_tasks enable row level security;
alter table public.record_lists enable row level security;
alter table public.records enable row level security;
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
