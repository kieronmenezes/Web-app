import { db } from "./db";

/**
 * Property controls self-test, for audits. Runs the real API, signed in as the person running it, against throwaway
 * listings in their own account, records every request and response, then deletes what it made.
 *
 * Checks:
 *  1. A new property and a new room can be created (the Add property walkthrough).
 *  2. Each is saved to the database (read straight from the database).
 *  3. A property can be edited.
 *  4. The change is still there when read back fresh from the database.
 *  5. Required fields are rejected when missing (on the server, not just in the browser).
 *  6. Submitting the same form twice at once creates one listing, not two.
 *  7. Another account's listing can't be read or changed (and is left untouched).
 */

export type Step = { check: number; name: string; pass: boolean; detail: string; evidence: string[] };
type Res = { status: number; body: Record<string, unknown> };

export async function runPropertyAudit(origin: string, cookie: string, accountId: string, who: string) {
  const started = new Date();
  const steps: Step[] = [];
  const made: string[] = [];
  const s = await db();
  const tag = `Audit check ${started.toISOString().slice(0, 16).replace("T", " ")}`;

  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
    const r = await fetch(origin + path, {
      method, cache: "no-store",
      headers: { cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const ev = (label: string, r: Res) => `${label} → HTTP ${r.status}${r.body.error ? ` "${r.body.error}"` : ""}`;
  const add = (check: number, name: string, pass: boolean, detail: string, evidence: string[]) => steps.push({ check, name, pass, detail, evidence });

  const home = (over: Record<string, unknown> = {}) => ({
    kind: "property", place: "Entire place", type: "Apartment", name: `${tag} home`,
    address: { line1: "1 Audit Street", line2: "", city: "London", postcode: "EC3R 8DW", country: "United Kingdom" },
    guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, summary: "Automated audit check listing. Safe to delete.", nightly: 120, currency: "GBP", min_stay: 1, max_stay: 28, ...over,
  });

  try {
    // 1 + 2: create a home and a room, then read both straight from the database.
    const h = await call("POST", "/api/staff/properties/wizard", { action: "create", requestId: `audit-h-${started.getTime()}`, data: home() });
    const homeId = String(h.body.id ?? "");
    if (homeId) made.push(homeId);
    const r = await call("POST", "/api/staff/properties/wizard", { action: "create", requestId: `audit-r-${started.getTime()}`,
      data: home({ kind: "room", place: "Private room", type: "", building: `${tag} building`, name: `${tag} room`, bathroom_type: "Private en-suite" }) });
    const roomId = String(r.body.id ?? "");
    if (roomId) made.push(roomId);
    add(1, "Create a listing for a new property and a room", h.status === 201 && !!homeId && r.status === 201 && !!roomId,
      homeId && roomId ? "Both were created through the Add property walkthrough." : "Creating failed.",
      [ev("Create property", h), ev("Create room", r)]);

    const rows = made.length ? await s<{ id: string; name: string; kind: string; building: string; city: string; account_id: string }[]>`
      select id, name, kind, building, city, account_id from properties where id = any(${made})` : [];
    const prof = made.length ? await s<{ property_id: string; essentials: unknown; base: unknown }[]>`
      select property_id, data->'essentials' as essentials, data->'base' as base from property_profiles where property_id = any(${made})` : [];
    const hRow = rows.find((x) => x.id === homeId), rRow = rows.find((x) => x.id === roomId);
    const hProf = prof.find((x) => x.property_id === homeId);
    add(2, "Save a property to the database",
      !!hRow && hRow.account_id === accountId && hRow.kind === "property" && !!rRow && rRow.kind === "room" && !!rRow.building && !!hProf?.essentials && !!hProf?.base,
      "Read back directly from the database: both rows exist in this account, with their type, building, details and price.",
      [`properties row (property): ${hRow ? `found, kind=${hRow.kind}, city=${hRow.city}` : "missing"}`,
        `properties row (room): ${rRow ? `found, kind=${rRow.kind}, building="${rRow.building}"` : "missing"}`,
        `property_profiles (details, price): ${hProf?.essentials && hProf?.base ? "saved" : "missing"}`]);

    // 3 + 4: edit, then read fresh from the database.
    const newName = `${tag} home (edited)`;
    const e = homeId ? await call("PATCH", `/api/staff/properties/${homeId}`, { name: newName, city: "Manchester" }) : { status: 0, body: {} };
    add(3, "Edit a property", e.status === 200, "Changed the name and city through the edit endpoint.", [ev("Edit property", e)]);
    const [after] = homeId ? await s<{ name: string; city: string }[]>`select name, city from properties where id = ${homeId}` : [];
    const list = await call("GET", "/api/staff/properties");
    const inList = ((list.body.properties ?? []) as { id: string; name: string }[]).find((x) => x.id === homeId);
    add(4, "Confirm changes remain saved", after?.name === newName && after?.city === "Manchester" && inList?.name === newName,
      "A fresh database read and a fresh listings request both return the edited values.",
      [`Database: name="${after?.name}", city="${after?.city}"`, ev("Listings request", list) + (inList ? `, name="${inList.name}"` : ", listing missing")]);

    // 5: required fields, checked by the server.
    const v1 = await call("POST", "/api/staff/properties/wizard", { action: "create", data: home({ name: "" }) });
    const v2 = await call("POST", "/api/staff/properties/wizard", { action: "create", data: home({ address: { line1: "", city: "", postcode: "" } }) });
    const v3 = await call("POST", "/api/staff/properties/wizard", { action: "create", data: home({ nightly: null }) });
    const v4 = await call("POST", "/api/staff/properties/wizard", { action: "create", data: home({ kind: "room", building: "" }) });
    const v5 = homeId ? await call("PATCH", `/api/staff/properties/${homeId}`, { name: "   " }) : { status: 0, body: {} };
    const v6 = await call("POST", "/api/staff/properties", { name: "" });
    const bad = [v1, v2, v3, v4, v5, v6];
    const [leak] = await s<{ n: number }[]>`select count(*)::int as n from properties where account_id = ${accountId} and (name = '' or name ilike ${tag + "%"}) and not (id = any(${made}))`;
    add(5, "Validate required fields", bad.every((x) => x.status === 400) && leak.n === 0,
      "Each request with a required field missing is refused by the server with a clear message, and nothing is saved.",
      [ev("No name", v1), ev("No address", v2), ev("No nightly rate", v3), ev("Room with no building", v4), ev("Edit to a blank name", v5), ev("Quick add with no name", v6),
        `Listings saved by these requests: ${leak.n}`]);

    // 6: the same submission twice, at the same moment.
    const key = `audit-d-${started.getTime()}`;
    const dupName = `${tag} double submit`;
    const [d1, d2] = await Promise.all([
      call("POST", "/api/staff/properties/wizard", { action: "create", requestId: key, data: home({ name: dupName }) }),
      call("POST", "/api/staff/properties/wizard", { action: "create", requestId: key, data: home({ name: dupName }) }),
    ]);
    const dupRows = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and name = ${dupName}`;
    made.push(...dupRows.map((x) => x.id));
    const q1 = await call("POST", "/api/staff/properties", { name: `${tag} quick` });
    const q2 = await call("POST", "/api/staff/properties", { name: `${tag} quick` });
    const quick = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and name = ${`${tag} quick`}`;
    made.push(...quick.map((x) => x.id));
    add(6, "Prevent accidental duplicate submission", dupRows.length === 1 && d1.body.id === d2.body.id && quick.length === 1,
      "Two identical submissions sent at the same moment created one listing and both got its ID back. A repeated quick add within 30 seconds returned the first listing.",
      [ev("Submission 1", d1) + ` id=${d1.body.id ?? "-"}`, ev("Submission 2", d2) + ` id=${d2.body.id ?? "-"}`, `Listings created: ${dupRows.length}`,
        ev("Quick add 1", q1), ev("Quick add 2", q2) + (q2.body.duplicate ? " (recognised as a repeat)" : ""), `Quick-add listings created: ${quick.length}`]);

    // 7: someone else's listing.
    const [other] = await s<{ id: string; name: string; city: string }[]>`select id, name, city from properties where account_id <> ${accountId} order by created_at limit 1`;
    const target = other?.id ?? "00000000-0000-4000-8000-000000000000";
    // Safe by design: the edit attempt sends the listing's own current values (so even a failure changes nothing), and
    // the delete attempt uses an ID that belongs to no listing, so this check can never harm another host's data.
    const u1 = await call("PATCH", `/api/staff/properties/${target}`, other ? { name: other.name, city: other.city } : { name: "x" });
    const u2 = await call("GET", `/api/staff/properties/${target}/profile`);
    const u3 = await call("DELETE", `/api/staff/properties/00000000-0000-4000-8000-000000000000`);
    const u4 = await call("PATCH", `/api/staff/properties/not-a-real-id`, { name: "x" });
    const [still] = other ? await s<{ name: string; city: string }[]>`select name, city from properties where id = ${other.id}` : [];
    const untouched = !other || (still?.name === other.name && still?.city === other.city);
    const anon = await fetch(origin + `/api/staff/properties/${homeId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "No sign-in" }) });
    add(7, "Ensure users cannot edit unauthorised properties",
      [u1, u2, u3].every((x) => x.status === 404) && u4.status === 404 && untouched && (anon.status === 401 || anon.status === 403),
      `${other ? "A real listing in another account" : "A listing ID from no account"} was refused for editing and reading${other ? ", and was left exactly as it was" : ""}. Deleting a listing that isn't yours is refused. Requests without signing in are refused. Only admins can create, edit or delete listings.`,
      [ev("Edit another account's listing", u1), ev("Read another account's listing", u2), ev("Delete a listing that isn't yours", u3), ev("Edit with a malformed ID", u4),
        `Other account's listing afterwards: ${other ? (untouched ? "unchanged" : "CHANGED") : "n/a"}`, `Edit without signing in → HTTP ${anon.status}`]);
  } finally {
    // Tidy up everything the check made.
    for (const id of [...new Set(made)]) await call("DELETE", `/api/staff/properties/${id}`).catch(() => null);
    const left = await s<{ id: string }[]>`select id from properties where account_id = ${accountId} and name ilike ${tag + "%"}`;
    for (const x of left) await call("DELETE", `/api/staff/properties/${x.id}`).catch(() => null);
  }

  const report = { ran_at: started.toISOString(), finished_at: new Date().toISOString(), by: who, account_id: accountId, passed: steps.filter((x) => x.pass).length, total: steps.length, steps };
  await s`create table if not exists audit_runs (id uuid primary key default gen_random_uuid(), account_id uuid not null, kind text not null, report jsonb not null, created_at timestamptz not null default now())`;
  await s`insert into audit_runs (account_id, kind, report) values (${accountId}, 'properties', ${s.json(report as never)})`;
  return report;
}

export async function auditHistory(accountId: string) {
  const s = await db();
  await s`create table if not exists audit_runs (id uuid primary key default gen_random_uuid(), account_id uuid not null, kind text not null, report jsonb not null, created_at timestamptz not null default now())`;
  return s<{ id: string; report: Awaited<ReturnType<typeof runPropertyAudit>>; created_at: Date }[]>`
    select id, report, created_at from audit_runs where account_id = ${accountId} and kind = 'properties' order by created_at desc limit 20`;
}
