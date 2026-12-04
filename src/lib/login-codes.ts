import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { db } from "./db";

/** Six-digit sign-in codes sent by text, for people who'd rather not use a password (mostly cleaners on the app). */

const SCHEMA = `
create table if not exists login_codes (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  code_hash text not null,
  attempts int not null default 0,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists login_codes_phone_idx on login_codes(phone, created_at);
`;
let ready: Promise<unknown> | null = null;
export async function codeDb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

const hash = (phone: string, code: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "").update(`${phone}:${code}`).digest("hex");
export const newCode = () => String(randomInt(0, 1000000)).padStart(6, "0");
export const codeHash = hash;
export function sameCode(phone: string, code: string, stored: string) {
  const a = Buffer.from(hash(phone, code)), b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Active team members whose saved mobile number matches, most recently used first. */
export async function staffByPhone(phone: string, e164: (s: string) => string | null) {
  const s = await db();
  const tail = phone.replace(/\D/g, "").slice(-9);
  const rows = await s<{ id: string; phone: string; account_id: string; cleaning_only: boolean; maintenance_only: boolean }[]>`
    select id, phone, account_id, cleaning_only, maintenance_only from technicians where active and phone <> '' and regexp_replace(phone, '[^0-9]', '', 'g') like ${"%" + tail}
    order by last_login_at desc nulls last`;
  return rows.filter((r) => e164(r.phone) === phone);
}
