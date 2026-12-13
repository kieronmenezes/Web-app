import { db } from "./db";
import { HttpError } from "./errors";

/**
 * Stops the same form being saved twice (a double tap, a slow network retried, two tabs).
 *
 * The browser sends a random request key with a "create" request. The first request with that key does the work and
 * keeps its answer; any repeat with the same key gets that same answer back instead of creating a second record. If
 * the first is still running, the repeat waits for it. If the first fails, the key is released so the host can retry.
 * Keys are kept for 24 hours and belong to one account, so one host's key can never return another host's result.
 */
const SCHEMA = `
create table if not exists request_once (
  account_id uuid not null,
  key text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (account_id, key)
);
`;
let ready: Promise<void> | null = null;
async function odb() {
  const s = await db();
  if (!ready) ready = s.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export const validKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(k);

export async function once<T>(accountId: string, key: unknown, work: () => Promise<T>): Promise<{ result: T; repeat: boolean }> {
  if (!validKey(key)) return { result: await work(), repeat: false };
  const s = await odb();
  await s`delete from request_once where created_at < now() - interval '24 hours'`.catch(() => {});
  const [mine] = await s<{ key: string }[]>`insert into request_once (account_id, key) values (${accountId}, ${key}) on conflict do nothing returning key`;
  if (mine) {
    try {
      const result = await work();
      await s`update request_once set result = ${s.json(result as never)} where account_id = ${accountId} and key = ${key}`;
      return { result, repeat: false };
    } catch (e) {
      await s`delete from request_once where account_id = ${accountId} and key = ${key}`.catch(() => {});
      throw e;
    }
  }
  // Someone already sent this: wait (up to 25 seconds) for their answer.
  for (let i = 0; i < 50; i++) {
    const [r] = await s<{ result: T | null }[]>`select result from request_once where account_id = ${accountId} and key = ${key}`;
    if (!r) break; // the first attempt failed and released the key
    if (r.result !== null) return { result: r.result, repeat: true };
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new HttpError(409, "This is already being saved. Please wait a moment and refresh.");
}
