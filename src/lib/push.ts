import http2 from "node:http2";
import { SignJWT, importPKCS8 } from "jose";
import { db } from "./db";

/**
 * Phone notifications for the TrustiHost iPhone app, sent through Apple (APNs).
 * Needs APNS_KEY (the .p8 key text), APNS_KEY_ID, APNS_TEAM_ID and APNS_BUNDLE_ID in the environment.
 * Without them nothing is sent and callers fall back to a text message.
 */

const SCHEMA = `
create table if not exists push_devices (
  token text primary key,
  staff_id uuid not null,
  platform text not null default 'ios',
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists push_devices_staff_idx on push_devices(staff_id);
-- A cleaner who works for several hosts gets every host's notifications on the same phone.
alter table push_devices add column if not exists also uuid[] not null default '{}';
`;
let ready: Promise<unknown> | null = null;
async function pushDb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export const apnsReady = () => !!(process.env.APNS_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_BUNDLE_ID);

export async function registerDevice(staffId: string, token: string, platform: string, also: string[] = []) {
  const s = await pushDb();
  await s`insert into push_devices (token, staff_id, platform, also) values (${token}, ${staffId}, ${platform}, ${also})
    on conflict (token) do update set staff_id = excluded.staff_id, platform = excluded.platform, also = excluded.also, last_seen = now()`;
}
export async function forgetDevice(staffId: string, token: string) {
  const s = await pushDb();
  await s`delete from push_devices where token = ${token} and (staff_id = ${staffId} or ${staffId} = any(also))`;
}

/** Which of these people have the app installed (with notifications on). */
export async function withApp(staffIds: string[]): Promise<Set<string>> {
  if (!staffIds.length) return new Set();
  const s = await pushDb();
  return new Set((await s<{ staff_id: string; also: string[] }[]>`select staff_id, also from push_devices where platform = 'ios' and (staff_id = any(${staffIds}) or also && ${staffIds}::uuid[])`).flatMap((r) => [r.staff_id, ...r.also]));
}

let jwt: { token: string; at: number } | null = null;
async function apnsJwt() {
  if (jwt && Date.now() - jwt.at < 40 * 60 * 1000) return jwt.token;
  const pem = process.env.APNS_KEY!.replace(/\\n/g, "\n");
  const key = await importPKCS8(pem, "ES256");
  const token = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: process.env.APNS_KEY_ID! }).setIssuer(process.env.APNS_TEAM_ID!).setIssuedAt().sign(key);
  jwt = { token, at: Date.now() };
  return token;
}

function sendOne(client: http2.ClientHttp2Session, token: string, auth: string, payload: string): Promise<{ ok: boolean; gone: boolean }> {
  return new Promise((resolve) => {
    const req = client.request({
      ":method": "POST", ":path": `/3/device/${token}`, authorization: `bearer ${auth}`,
      "apns-topic": process.env.APNS_BUNDLE_ID!, "apns-push-type": "alert", "apns-priority": "10", "content-type": "application/json",
    });
    let status = 0, body = "";
    req.setTimeout(8000, () => { req.close(); resolve({ ok: false, gone: false }); });
    req.on("response", (h) => { status = Number(h[":status"]); });
    req.on("data", (c) => { body += c; });
    req.on("end", () => resolve({ ok: status === 200, gone: status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(body) }));
    req.on("error", () => resolve({ ok: false, gone: false }));
    req.end(payload);
  });
}

/** Sends a notification to every phone these people use the app on. Returns how many phones it reached. */
export async function notify(staffIds: string[], msg: { title: string; body: string; url: string; badge?: number }): Promise<number> {
  if (!staffIds.length) return 0;
  const s = await pushDb();
  const devices = await s<{ token: string }[]>`select token from push_devices where (staff_id = any(${staffIds}) or also && ${staffIds}::uuid[]) and platform = 'ios'`;
  if (!devices.length || !apnsReady()) return 0;
  const host = process.env.APNS_ENV === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  let sent = 0;
  try {
    const auth = await apnsJwt();
    const client = http2.connect(host);
    client.on("error", () => {});
    const payload = JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body.slice(0, 180) }, sound: "default", ...(msg.badge !== undefined ? { badge: msg.badge } : {}) }, url: msg.url });
    for (const d of devices) {
      const r = await sendOne(client, d.token, auth, payload);
      if (r.ok) sent++;
      if (r.gone) await s`delete from push_devices where token = ${d.token}`;
    }
    client.close();
  } catch (e) { console.error("push failed", e); }
  return sent;
}
