import postgres from "postgres";
import { ConfigError } from "./errors";

/**
 * Database access. Uses DATABASE_URL (Neon, Supabase or any Postgres).
 * Tables are created automatically on first use, so there is no separate migration step.
 */

declare global {
  // eslint-disable-next-line no-var
  var __thDb: ReturnType<typeof postgres> | undefined;
  // eslint-disable-next-line no-var
  var __thMigrated: Promise<void> | undefined;
}

/**
 * Finds the database address. Vercel's Neon integration may name it DATABASE_URL, POSTGRES_URL,
 * or "<PREFIX>_DATABASE_URL" / "<PREFIX>_POSTGRES_URL" when a custom prefix was chosen; it also sets PG* parts.
 */
export function databaseUrl(): string | undefined {
  const env = process.env;
  const direct = env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || env.NEON_DATABASE_URL;
  if (direct) return direct;
  const keys = Object.keys(env).sort();
  const pick = (re: RegExp) => keys.find((k) => re.test(k) && /^postgres(ql)?:\/\//.test(env[k] || ""));
  const named = pick(/_DATABASE_URL$/) || pick(/_POSTGRES_URL$/) || pick(/(^|_)(DATABASE|POSTGRES)_URL_UNPOOLED$/);
  if (named) return env[named];
  if (env.PGHOST && env.PGUSER && env.PGPASSWORD) {
    const db = env.PGDATABASE || "neondb";
    return `postgresql://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}/${encodeURIComponent(db)}?sslmode=require`;
  }
  return undefined;
}

function connect() {
  const url = databaseUrl();
  if (!url) throw new ConfigError("Setup isn't finished: the database isn't connected to this deployment. In Vercel, open Storage, connect the Neon database to this project for Production and Preview, then redeploy.");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || url.includes("host=/");
  return postgres(url, {
    max: 5,
    prepare: false, // works with connection poolers (Neon, Supabase pooler)
    ssl: local ? false : "require",
    idle_timeout: 20,
    onnotice: () => {},
  });
}

export function sql() {
  if (!globalThis.__thDb) globalThis.__thDb = connect();
  return globalThis.__thDb;
}

const SCHEMA = `
create table if not exists properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  city text not null default '',
  address text not null default '',
  notes text not null default '',
  hostaway_id text unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists technicians (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  phone text not null default '',
  password_hash text not null,
  is_admin boolean not null default false,
  receive_alerts boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists issues (
  id uuid primary key default gen_random_uuid(),
  ref serial,
  property_id uuid not null references properties(id),
  guest_name text not null,
  guest_phone text not null default '',
  guest_lang text not null default 'en',
  guest_token_hash text not null,
  category text not null,
  title text not null,
  description text not null,
  description_en text,
  severity text not null default 'routine',
  status text not null default 'troubleshooting',
  ai_pending boolean not null default false,
  entry_permission text,
  availability text,
  assigned_tech_id uuid references technicians(id),
  fix_note text,
  fix_parts text,
  fix_cost numeric(10,2),
  rating int,
  rating_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  escalated_at timestamptz,
  assigned_at timestamptz,
  closed_at timestamptz
);
create index if not exists issues_status_idx on issues(status);
create index if not exists issues_property_idx on issues(property_id);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  role text not null,            -- guest | ai | staff | system
  tech_id uuid references technicians(id),
  body text not null,            -- as written
  body_en text,                  -- English for the team (null when body is English)
  body_guest text,               -- guest's language (null when body is already in it)
  created_at timestamptz not null default now()
);
create index if not exists messages_issue_idx on messages(issue_id, created_at);

create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  kind text not null default 'report', -- report | fix
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists photos_issue_idx on photos(issue_id);

create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  kind text not null default 'report',
  pathname text not null unique,
  url text not null,
  access text not null,
  content_type text not null,
  size bigint not null default 0,
  poster_photo_id uuid references photos(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists videos_issue_idx on videos(issue_id);

create table if not exists alerts (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid references issues(id) on delete cascade,
  tech_id uuid references technicians(id) on delete set null,
  channel text not null,   -- sms | call
  status text not null,    -- sent | failed | skipped
  detail text,
  created_at timestamptz not null default now()
);
`;

export async function db() {
  const s = sql();
  if (!globalThis.__thMigrated) {
    globalThis.__thMigrated = (async () => {
      await s.unsafe("create extension if not exists pgcrypto").catch(() => {});
      await s.unsafe(SCHEMA);
    })().catch((e) => {
      globalThis.__thMigrated = undefined;
      console.error("database setup failed", e);
      throw new ConfigError("The app can't reach its database. Check that DATABASE_URL in Vercel is the Neon connection string, then redeploy.");
    });
  }
  await globalThis.__thMigrated;
  return s;
}
