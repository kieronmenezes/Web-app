import postgres from "postgres";
import { db, databaseUrl } from "./db";

/**
 * Every host account (tenant) keeps its guest data (reports, chats, photos, videos, alert log) in its own database.
 * The main database keeps the shared directory: accounts, sign-ins, properties and billing.
 *
 * New hosts get a database named t_<account id> on the same Postgres server, created at sign-up.
 * The TrustiHost account, and any host whose database couldn't be created, use the main database.
 */

type Sql = ReturnType<typeof postgres>;

declare global {
  // eslint-disable-next-line no-var
  var __thTenants: Map<string, { sql: Sql; ready: Promise<void> }> | undefined;
  // eslint-disable-next-line no-var
  var __thTenantDbName: Map<string, string | null> | undefined;
}
const pools = (globalThis.__thTenants ??= new Map());
const dbNames = (globalThis.__thTenantDbName ??= new Map());

const TENANT_SCHEMA = `
create table if not exists issues (
  id uuid primary key default gen_random_uuid(),
  ref serial,
  property_id uuid not null,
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
  assigned_tech_id uuid,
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
  role text not null,
  tech_id uuid,
  body text not null,
  body_en text,
  body_guest text,
  created_at timestamptz not null default now()
);
create index if not exists messages_issue_idx on messages(issue_id, created_at);
create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  kind text not null default 'report',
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
  tech_id uuid,
  channel text not null,
  status text not null,
  detail text,
  created_at timestamptz not null default now()
);

-- When the guest last had their report open, so we only text them when they've left.
alter table issues add column if not exists guest_seen_at timestamptz;
`;

/** Database name for an account's own database. */
export const tenantDbName = (accountId: string) => "t_" + accountId.replace(/-/g, "");

function withDatabase(url: string, name: string) {
  const u = new URL(url);
  u.pathname = "/" + name;
  return u.toString();
}

/** A direct (non-pooled) connection string, needed for CREATE DATABASE on Neon. */
function directUrl() {
  const env = process.env;
  const direct = env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING;
  if (direct) return direct;
  const base = databaseUrl()!;
  try { const u = new URL(base); u.hostname = u.hostname.replace("-pooler.", "."); return u.toString(); } catch { return base; }
}

async function lookupDbName(accountId: string): Promise<string | null> {
  if (dbNames.has(accountId)) return dbNames.get(accountId)!;
  const s = await db();
  const [a] = await s<{ db_name: string | null }[]>`select db_name from accounts where id = ${accountId}`;
  const name = a?.db_name ?? null;
  if (name) dbNames.set(accountId, name); // a separate database never changes once set
  return name;
}

/** The database holding an account's guest data. */
export async function tenantDb(accountId: string): Promise<Sql> {
  const name = await lookupDbName(accountId);
  if (!name) return db();
  let entry = pools.get(name);
  if (!entry) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl() || "");
    const sql = postgres(withDatabase(databaseUrl()!, name), { max: 3, prepare: false, ssl: local ? false : "require", idle_timeout: 20, onnotice: () => {} });
    const ready = (async () => {
      // Same as the main database: a database that's waking up gets a few more tries.
      for (let attempt = 0; ; attempt++) {
        try {
          await sql.unsafe("create extension if not exists pgcrypto").catch(() => {});
          await sql.unsafe(TENANT_SCHEMA);
          return;
        } catch (e) {
          if (attempt >= 3) throw e;
          await new Promise((r) => setTimeout(r, [400, 1200, 2500][attempt]));
        }
      }
    })();
    entry = { sql, ready };
    pools.set(name, entry);
    ready.catch(() => pools.delete(name));
  }
  await entry.ready;
  return entry.sql;
}

/**
 * Creates the host's own database. If the server won't allow it, the host keeps working in the
 * main database (still separated by account) and the owner dashboard shows "Shared".
 */
export async function provisionTenantDb(accountId: string): Promise<boolean> {
  if (process.env.TENANT_DATABASES === "off") return false;
  const name = tenantDbName(accountId);
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl() || "");
  const admin = postgres(directUrl(), { max: 1, prepare: false, ssl: local ? false : "require", onnotice: () => {} });
  try {
    await admin.unsafe(`create database ${name}`).catch((e: { code?: string }) => { if (e?.code !== "42P04") throw e; }); // 42P04: already exists
    const s = await db();
    await s`update accounts set db_name = ${name} where id = ${accountId}`;
    dbNames.set(accountId, name);
    await tenantDb(accountId); // create its tables now
    return true;
  } catch (e) {
    console.error("couldn't create a separate database for account", accountId, e);
    return false;
  } finally {
    await admin.end({ timeout: 5 }).catch(() => {});
  }
}

/** Which account a report belongs to (kept in the main database so guest links can find the right tenant). */
export async function accountOfIssue(issueId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(issueId)) return null;
  const s = await db();
  const [r] = await s<{ account_id: string }[]>`select account_id from issue_index where issue_id = ${issueId}`;
  return r?.account_id ?? null;
}
