import { db } from "./db";

/**
 * Error log for the TrustiHost owner: every error a host (or the owner) sees on screen, and every unexpected server
 * error, in one list in the Owner Portal. The same error on the same page for the same account on the same day is
 * counted, not repeated.
 */
const SCHEMA = `
create table if not exists error_log (
  id uuid primary key default gen_random_uuid(),
  day date not null default current_date,
  account_id uuid,
  account_name text,
  person text,
  page text not null default '',
  message text not null,
  status int,
  source text not null default 'screen',
  count int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists error_log_dedupe on error_log (day, coalesce(account_id::text, ''), page, md5(message));
create index if not exists error_log_recent on error_log (last_at desc);
`;
let ready: Promise<void> | null = null;
async function sdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export type ErrorEntry = { accountId?: string | null; accountName?: string | null; person?: string | null; page?: string | null; message: string; status?: number | null; source?: "screen" | "server" | "browser" };

export async function logError(e: ErrorEntry) {
  try {
    const s = await sdb();
    const message = String(e.message ?? "").replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9*]+/g, "$1_$2_…").replace(/Bearer\s+\S+/g, "Bearer …").slice(0, 600);
    if (!message.trim()) return;
    const page = String(e.page ?? "").slice(0, 200);
    await s`insert into error_log (account_id, account_name, person, page, message, status, source)
      values (${e.accountId ?? null}, ${e.accountName?.slice(0, 120) ?? null}, ${e.person?.slice(0, 120) ?? null}, ${page}, ${message}, ${e.status ?? null}, ${e.source ?? "screen"})
      on conflict (day, coalesce(account_id::text, ''), page, md5(message)) do update set count = error_log.count + 1, last_at = now(), resolved_at = null,
        person = coalesce(excluded.person, error_log.person), status = coalesce(excluded.status, error_log.status)`;
    // Now and then, clear out entries nobody will look at again (the Errors page shows 30 days).
    if (Math.random() < 0.02) await s`delete from error_log where last_at < now() - interval '60 days'`;
  } catch (err) { console.error("error log write failed", err); }
}

export async function recentErrors(limit = 300, showResolved = false) {
  const s = await sdb();
  return s<{ id: string; account_name: string | null; person: string | null; page: string; message: string; status: number | null; source: string; count: number; first_at: string; last_at: string; resolved_at: string | null }[]>`
    select id, account_name, person, page, message, status, source, count, first_at, last_at, resolved_at from error_log
    where (${showResolved} or resolved_at is null) and last_at > now() - interval '30 days' order by last_at desc limit ${limit}`;
}

export async function resolveErrors(ids: string[] | "all") {
  const s = await sdb();
  if (ids === "all") await s`update error_log set resolved_at = now() where resolved_at is null`;
  else if (ids.length) await s`update error_log set resolved_at = now() where id = any(${ids})`;
}
