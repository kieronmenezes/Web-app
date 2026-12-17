import { plans } from "./best-bookings";
import { channelDb } from "./channels";
import { tenantDb } from "./tenant";
import { bad, str } from "./http";

/** What each booking site keeps from what the guest paid, in %, unless the host sets their own.
 * Airbnb: the host-only service fee charged to hosts who use software (15.5%; 18.6% with UK VAT on the fee). */
export const DEFAULT_FEES: Record<string, number> = { airbnb: 15.5, booking: 15, vrbo: 8, expedia: 15, plumguide: 15, direct: 0, manual: 0, other: 0 };
export const FEE_SITES: [string, string][] = [["airbnb", "Airbnb"], ["booking", "Booking.com"], ["vrbo", "Vrbo"], ["expedia", "Expedia"], ["direct", "Direct bookings"], ["other", "Other sites"]];

export async function feeSettings(accountId: string): Promise<Record<string, number>> {
  const t = await fdb(accountId);
  const [r] = await t<{ fees: Record<string, number> }[]>`select fees from finance_settings where id = 1`;
  return { ...DEFAULT_FEES, ...(r?.fees ?? {}) };
}
export async function saveFees(accountId: string, b: Record<string, unknown>) {
  const fees: Record<string, number> = {};
  for (const [k] of FEE_SITES) {
    if (b[k] === undefined || b[k] === "") continue;
    const n = Number(String(b[k]).replace("%", ""));
    if (!Number.isFinite(n) || n < 0 || n > 50) bad("Enter each fee as a percentage from 0 to 50.");
    fees[k] = Math.round(n * 100) / 100;
  }
  const t = await fdb(accountId);
  await t`insert into finance_settings (id, fees) values (1, ${t.json(fees)}) on conflict (id) do update set fees = excluded.fees`;
}
/** The amount the booking site actually paid out for one booking (from the host's payout report), or null to use the fee. */
export async function setPayout(accountId: string, bookingId: string, v: unknown) {
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) bad("Booking not found.", 404);
  const t = await channelDb(accountId);
  const [b] = await t`select 1 from bookings where id::text = ${bookingId}`;
  if (!b) bad("Booking not found.", 404);
  await plans(accountId, { withOff: true }); // makes sure booking_money has its payout column
  if (v === null || v === "") { await t`update booking_money set payout = null, updated_at = now() where booking_id::text = ${bookingId}`; return; }
  const n = Number(String(v).replace(/[£,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) bad("Enter the payout as a number, like 512.40.");
  await t`insert into booking_money (booking_id, payout) values (${bookingId}, ${Math.round(n * 100) / 100})
    on conflict (booking_id) do update set payout = excluded.payout, updated_at = now()`;
}

/** Cleaning charged for each turnover when a home has no cost set in Best Bookings. */
export const DEFAULT_CLEAN = 90;

export type FinMonth = { month: string; start: string; end: string; revenue: number; cleaning: number; expenses: number; net: number; stays: number; upcoming: boolean };
/** A cost for one home: typed in by the host, a bill from Bills, or a repair cost from Maintenance. */
export type FinExpense = { id: string; source: "manual" | "bill" | "maintenance"; category: string; label: string; amount: number;
  date: string; month: string; repeat: boolean; upcoming: boolean;
  /** A monthly cost: its usual amount, and whether this rent month was skipped or given another amount. */
  usual?: number; skipped?: boolean; changed?: boolean };
type Monthly = { id: string; category: string; note: string; amount: number; first: string; ends: string | null; overrides: Map<string, { amount: number | null; skip: boolean }> };

/** Categories offered when adding an expense; the host's own ones are added to the list as they use them. */
export const EXPENSE_CATEGORIES = ["Rent to landlord", "Maintenance", "Utilities", "Council tax", "Insurance", "Supplies", "Furniture & fittings", "Licences & fees", "Other"];

const SCHEMA = `
create table if not exists finance_expenses (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null,                  -- the Best Bookings home (home_groups.id)
  category text not null,
  note text not null default '',
  amount numeric(10,2) not null,
  spent_on date not null,                 -- for a monthly cost, the first month it applies
  repeat text not null default 'once',    -- once | monthly
  ends_on date,                           -- a monthly cost stops after this month
  created_at timestamptz not null default now()
);
create index if not exists finance_expenses_home on finance_expenses (home_id);
create table if not exists finance_expense_months (
  expense_id uuid not null references finance_expenses(id) on delete cascade,
  month text not null,                    -- the rent month (YYYY-MM, the month it starts in)
  amount numeric(10,2),                   -- another amount for this month only
  skip boolean not null default false,    -- not paid this month
  primary key (expense_id, month)
);
create table if not exists finance_settings (
  id int primary key default 1 check (id = 1),
  fees jsonb not null default '{}'       -- booking site -> % it keeps from what the guest paid
);
create table if not exists finance_homes (
  home_id uuid primary key,
  rent_day int                            -- profit runs from this day to the same day next month; null = work it out from the rent
);
`;
type Sql = Awaited<ReturnType<typeof tenantDb>>;
const ready = new WeakMap<object, Promise<void>>();
async function fdb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}
export type FinStay = { id: string; listing: string; guest: string; channel: string; check_in: string; check_out: string; nights: number;
  /** What the guest paid, the booking site's cut, and what reached the host (revenue). payoutSet: the host typed the real payout in. */
  paid: number; fee: number; feePct: number; payoutSet: boolean;
  revenue: number; estimated: boolean; cleaning: number; net: number; upcoming: boolean;
  /** The stay split by rent month: each month gets its share of the nights and money; the clean goes with the last night. */
  parts: FinPart[] };
export type FinPart = { month: string; nights: number; paid: number; fee: number; revenue: number; cleaning: number; net: number; first: boolean; last: boolean };
export type FinHome = { id: string; name: string; city: string; listings: number; clean: number; cleanIsDefault: boolean;
  revenue: number; cleaning: number; expenses: number; net: number; stays: number; nights: number; estimated: number; months: FinMonth[]; list: FinStay[];
  paid: number; fees: number;
  costs: FinExpense[]; listingIds: string[];
  /** Profit runs from this day of the month to the same day next month (when rent is due); 1 = calendar months. */
  rentDay: number; rentDaySource: "set" | "auto" | "none" };

const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const ym = (d: string) => d.slice(0, 7);
function monthsBetween(from: string, to: string) {
  const out: string[] = []; let [y, m] = from.split("-").map(Number); const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const nextMonth = (m: string) => { let [y, mo] = m.split("-").map(Number); mo++; if (mo > 12) { mo = 1; y++; } return `${y}-${pad2(mo)}`; };
const dayIn = (m: string, d: number) => { const [y, mo] = m.split("-").map(Number); return `${m}-${pad2(Math.min(d, new Date(Date.UTC(y, mo, 0)).getUTCDate()))}`; };

/** The day rent to the landlord is due, from a monthly rent cost (typed in or from Bills). */
function rentDayOf(costs: FinExpense[]) {
  const days = costs.filter((c) => c.repeat && /rent/i.test(c.category)).map((c) => Number(c.date.slice(8, 10)));
  if (!days.length) return null;
  const count = new Map<number, number>();
  for (const d of days) count.set(d, (count.get(d) ?? 0) + 1);
  return Math.min(31, [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]);
}

/** Revenue from every stay Best Bookings keeps, per home, less a turnover clean after each one and the home's expenses.
 * Each home's months run from the day its rent is due to the same day next month (4th to 4th, say), or calendar
 * months when there's no rent. A stay that crosses the rent day is split by nights between the two months, and its
 * clean counts in the month of its last night. `from`/`to` are the first and last month (YYYY-MM). */
export async function finance(accountId: string, from: string, to: string) {
  const today = ukToday();
  const { plans: list } = await plans(accountId, { from: `${from}-01`, withOff: true });
  // A stay that starts in the range but runs past its end (29 Dec – 3 Jan in a range ending December) also shows in
  // the month(s) it runs into, so both halves of the split can be seen. At most 2 extra months.
  const rangeLast = dayIn(to, 31), capTo = nextMonth(nextMonth(to));
  const spill = list.flatMap((p) => p.stays).filter((x) => x.decision !== "pass" && x.check_in <= rangeLast && x.check_out > rangeLast)
    .reduce((m, x) => { const last = new Date(x.check_out + "T00:00:00Z"); last.setUTCDate(last.getUTCDate() - 1); const k = last.toISOString().slice(0, 7); return k > m ? k : m; }, to);
  const months = monthsBetween(from, spill < capTo ? spill : capTo);
  const { out: costs, monthly } = await expensesFor(accountId, list.map((p) => ({ id: p.id, listings: p.listings.map((l) => l.id) })), [...months, nextMonth(to)], today);
  const t = await fdb(accountId);
  const feesPct = await feeSettings(accountId);
  const feeOf = (channel: string) => feesPct[channel] ?? feesPct.other ?? 0;
  const set = new Map((await t<{ home_id: string; rent_day: number | null }[]>`select home_id::text, rent_day from finance_homes`).map((r) => [r.home_id, r.rent_day]));
  const homes: FinHome[] = list.map((p) => {
    const all = costs.get(p.id) ?? [];
    const mon = monthly.get(p.id) ?? [];
    const chosen = set.get(p.id), auto = rentDayOf([...all, ...mon.map((x) => ({ repeat: true, category: x.category, date: x.first } as FinExpense))]);
    const rentDay = chosen ?? auto ?? 1;
    // Rent paid at the end of the month (28th–31st) belongs to that month: use calendar months, so December is
    // 1–31 December with one rent payment, not "31 December to 31 January" (which looks like rent paid twice or in advance).
    const startDay = rentDay >= 28 ? 1 : rentDay;
    const periods = months.map((m) => ({ month: m, start: dayIn(m, startDay), end: dayIn(nextMonth(m), startDay) }));
    const at = (d: string) => periods.findIndex((x) => d >= x.start && d < x.end);
    // A monthly cost (rent, a bill) counts exactly once in each rent month, on its day within that month,
    // from its first date on, unless that month was skipped or given another amount.
    const recurring: FinExpense[] = mon.flatMap((x) => periods.flatMap((per) => {
      const d = Number(x.first.slice(8, 10));
      let date = dayIn(per.month, d);
      if (date < per.start) date = dayIn(nextMonth(per.month), d);
      if (date >= per.end) date = per.start;
      if (date < x.first || (x.ends && date > dayIn(ym(x.ends), 31))) return [];
      const o = x.overrides.get(per.month);
      const amount = o?.skip ? 0 : o?.amount ?? x.amount;
      return [{ id: x.id, source: "manual" as const, category: x.category, label: x.note, amount, usual: x.amount, skipped: !!o?.skip, changed: !o?.skip && o?.amount != null,
        date, month: per.month, repeat: true, upcoming: date > today }];
    }));
    const mine = [...all.filter((e) => at(e.date) >= 0).map((e) => ({ ...e, month: periods[at(e.date)].month })), ...recurring];
    const clean = p.changeover > 0 ? p.changeover : DEFAULT_CLEAN;
    const rangeStart = periods[0]?.start ?? "", rangeEnd = periods[periods.length - 1]?.end ?? "";
    const kept = p.stays.filter((x) => x.decision !== "pass" && x.check_in < rangeEnd && x.check_out > rangeStart);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
    const lastNight = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
    /** Splits a stay across the rent months it spans, by nights, so the pennies add back up to the whole stay. */
    const split = (x: { check_in: string; check_out: string }, paid: number, revenue: number): FinPart[] => {
      const total = Math.max(1, nightsBetween(x.check_in, x.check_out)), out: FinPart[] = [];
      let paidLeft = paid, revLeft = revenue, nLeft = total;
      const cleanAt = lastNight(x.check_out);
      for (const per of periods) {
        const a = x.check_in > per.start ? x.check_in : per.start, b = x.check_out < per.end ? x.check_out : per.end;
        if (b <= a) continue;
        const n = nightsBetween(a, b);
        nLeft -= n;
        const pd = nLeft <= 0 ? paidLeft : r2((paid * n) / total), rv = nLeft <= 0 ? revLeft : r2((revenue * n) / total);
        paidLeft = r2(paidLeft - pd); revLeft = r2(revLeft - rv);
        const c = cleanAt >= per.start && cleanAt < per.end ? clean : 0;
        out.push({ month: per.month, nights: n, paid: pd, fee: r2(pd - rv), revenue: rv, cleaning: c, net: r2(rv - c), first: a === x.check_in, last: b === x.check_out });
      }
      return out;
    };
    const rows: FinStay[] = kept.map((x) => {
      const paid = Math.round((x.amount ?? x.guide ?? 0) * 100) / 100, feePct = feeOf(x.channel);
      const revenue = x.payout ?? Math.round(paid * (1 - feePct / 100) * 100) / 100;
      return { id: x.id, listing: x.listing, guest: x.guest, channel: x.channel, check_in: x.check_in, check_out: x.check_out, nights: x.nights,
        paid, fee: Math.round((paid - revenue) * 100) / 100, feePct, payoutSet: x.payout !== null, revenue, estimated: x.amount === null, cleaning: clean, net: Math.round((revenue - clean) * 100) / 100, upcoming: x.check_out > today,
        parts: split(x, paid, revenue) };
    }).filter((x) => x.parts.length);
    const parts = rows.flatMap((x) => x.parts);
    const mm: FinMonth[] = periods.map((per) => {
      const mp = parts.filter((x) => x.month === per.month);
      const r = rows.filter((x) => x.parts.some((q) => q.month === per.month));
      const revenue = mp.reduce((a, x) => a + x.revenue, 0), cleaning = mp.reduce((a, x) => a + x.cleaning, 0);
      const expenses = mine.filter((e) => e.month === per.month).reduce((a, e) => a + e.amount, 0);
      return { ...per, revenue: Math.round(revenue), cleaning: Math.round(cleaning), expenses: Math.round(expenses), net: Math.round(revenue - cleaning - expenses), stays: r.length,
        upcoming: per.start > today || (per.end > today && r.some((x) => x.upcoming)) };
    });
    const revenue = parts.reduce((a, x) => a + x.revenue, 0), expenses = mine.reduce((a, e) => a + e.amount, 0);
    const cleanTotal = parts.reduce((a, x) => a + x.cleaning, 0);
    return { id: p.id, name: p.name, city: p.city, listings: p.listings.length, clean, cleanIsDefault: !(p.changeover > 0),
      revenue: Math.round(revenue), cleaning: Math.round(cleanTotal), expenses: Math.round(expenses), net: Math.round(revenue - cleanTotal - expenses),
      costs: mine.sort((a, b) => b.date.localeCompare(a.date)), listingIds: p.listings.map((l) => l.id),
      paid: Math.round(parts.reduce((a, x) => a + x.paid, 0)), fees: Math.round(parts.reduce((a, x) => a + x.paid - x.revenue, 0)),
      rentDay, rentDaySource: (chosen ? "set" : auto ? "auto" : "none") as FinHome["rentDaySource"],
      stays: rows.length, nights: parts.reduce((a, x) => a + x.nights, 0), estimated: rows.filter((x) => x.estimated).length,
      months: mm, list: rows.sort((a, b) => b.check_in.localeCompare(a.check_in)) };
  }).sort((a, b) => b.net - a.net);
  const sum = (k: "revenue" | "cleaning" | "expenses" | "net" | "stays") => homes.reduce((a, h) => a + h[k], 0);
  const used = (await t<{ category: string }[]>`select distinct category from finance_expenses order by category`).map((r) => r.category);
  return { from, to: months[months.length - 1] ?? to, today, months, homes, fees: feesPct, categories: [...new Set([...EXPENSE_CATEGORIES, ...used])],
    total: { paid: homes.reduce((a, h) => a + h.paid, 0), fees: homes.reduce((a, h) => a + h.fees, 0), revenue: sum("revenue"), cleaning: sum("cleaning"), expenses: sum("expenses"), net: sum("net"), stays: sum("stays") } };
}

/** Sets the day each month's profit is worked out from for a home (1-31; shorter months use their last day), or null to follow its rent. */
export async function setRentDay(accountId: string, homeId: string, day: unknown) {
  const { plans: list } = await plans(accountId, { withOff: true });
  if (!list.some((p) => p.id === homeId)) bad("Home not found.", 404);
  const d = day === null || day === "" || day === "auto" ? null : Number(day);
  if (d !== null && (!Number.isInteger(d) || d < 1 || d > 31)) bad("Choose a day from 1 to 31.");
  const t = await fdb(accountId);
  await t`insert into finance_homes (home_id, rent_day) values (${homeId}, ${d}) on conflict (home_id) do update set rent_day = excluded.rent_day`;
}


/** Every cost for each home in these months: the host's own expenses (monthly ones returned apart, to be counted once
 * per rent month) and repair costs recorded on fixed Maintenance jobs. */
async function expensesFor(accountId: string, homes: { id: string; listings: string[] }[], months: string[], today: string) {
  const out = new Map<string, FinExpense[]>(homes.map((h) => [h.id, []]));
  if (!homes.length || !months.length) return { out, monthly: new Map<string, Monthly[]>() };
  const homeOf = new Map<string, string>();
  for (const h of homes) for (const l of h.listings) homeOf.set(l, h.id);
  const first = `${months[0]}-01`;
  const add = (home: string | undefined, e: FinExpense) => { if (home && out.has(home)) out.get(home)!.push(e); };

  // Typed in by the host.
  const t = await fdb(accountId);
  const own = await t<{ id: string; home_id: string; category: string; note: string; amount: string; spent_on: string; repeat: string; ends_on: string | null }[]>`
    select id::text, home_id::text, category, note, amount, to_char(spent_on, 'YYYY-MM-DD') as spent_on, repeat, to_char(ends_on, 'YYYY-MM-DD') as ends_on
    from finance_expenses where home_id::text = any(${homes.map((h) => h.id)})`;
  const ov = own.length ? await t<{ expense_id: string; month: string; amount: string | null; skip: boolean }[]>`
    select expense_id::text, month, amount, skip from finance_expense_months where expense_id::text = any(${own.map((e) => e.id)})` : [];
  const monthly = new Map<string, Monthly[]>(homes.map((h) => [h.id, []]));
  for (const e of own) {
    if (e.repeat === "monthly") {
      const overrides = new Map(ov.filter((o) => o.expense_id === e.id).map((o) => [o.month, { amount: o.amount === null ? null : Number(o.amount), skip: o.skip }]));
      monthly.get(e.home_id)?.push({ id: e.id, category: e.category, note: e.note, amount: Number(e.amount), first: e.spent_on, ends: e.ends_on, overrides });
      continue;
    }
    if (!months.includes(ym(e.spent_on))) continue;
    add(e.home_id, { id: e.id, source: "manual", category: e.category, label: e.note, amount: Number(e.amount), date: e.spent_on, month: ym(e.spent_on), repeat: false, upcoming: e.spent_on > today });
  }
  // Bills from the Bills portal are not counted here: Finance keeps its own rent and bills (added under Expenses).

  // Repair costs recorded when a Maintenance job was marked fixed.
  try {
    const jobs = await t<{ id: string; ref: number; property_id: string; title: string; fix_cost: string; day: string }[]>`
      select id::text, ref, property_id::text, title, fix_cost, to_char(coalesce(closed_at, updated_at, created_at) at time zone 'Europe/London', 'YYYY-MM-DD') as day
      from issues where fix_cost is not null and fix_cost > 0 and property_id::text = any(${[...homeOf.keys()]})
        and coalesce(closed_at, updated_at, created_at) >= ${first}::date`;
    for (const j of jobs) {
      const m = ym(j.day);
      if (!months.includes(m)) continue;
      add(homeOf.get(j.property_id), { id: `job-${j.id}`, source: "maintenance", category: "Maintenance", label: `#${j.ref} ${j.title}`, amount: Number(j.fix_cost), date: j.day, month: m, repeat: false, upcoming: false });
    }
  } catch (e) { console.error("finance: maintenance", e); }
  return { out, monthly };
}

const money = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[£,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) bad("Enter the amount as a number, like 850.");
  return Math.round(n * 100) / 100;
};
const dateOf = (v: unknown) => {
  const d = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) bad("Choose a date.");
  return d;
};

/** Adds or changes one of the host's own expenses for a home. */
export async function saveExpense(accountId: string, id: string | null, b: Record<string, unknown>) {
  const { plans: list } = await plans(accountId, { withOff: true });
  const homeId = String(b.homeId ?? "");
  if (!list.some((p) => p.id === homeId)) bad("Home not found.", 404);
  const category = str(b.category, 60, "Category"), note = str(b.note ?? "", 200, "Note", false);
  const amount = money(b.amount), spent = dateOf(b.date), repeat = b.repeat === "monthly" ? "monthly" : "once";
  const ends = repeat === "monthly" && b.ends ? dateOf(b.ends) : null;
  if (ends && ends < spent) bad("The last month must be after the first.");
  const t = await fdb(accountId);
  // Refuse the same cost twice: same home, kind and amount, in a month the other one already covers.
  const others = await t<{ category: string; amount: string; spent_on: string; repeat: string; ends_on: string | null }[]>`
    select category, amount, to_char(spent_on, 'YYYY-MM-DD') as spent_on, repeat, to_char(ends_on, 'YYYY-MM-DD') as ends_on
    from finance_expenses where home_id::text = ${homeId} and amount = ${amount} and id::text <> ${id ?? ""}`;
  const kind = (c: string) => (/rent/i.test(c) ? "rent" : c.trim().toLowerCase());
  const span = (s: string, r: string, e: string | null): [string, string] => [ym(s), r === "monthly" ? (e ? ym(e) : "9999-12") : ym(s)];
  const [a0, a1] = span(spent, repeat, ends);
  const clash = others.find((o) => { const [b0, b1] = span(o.spent_on, o.repeat, o.ends_on); return kind(o.category) === kind(category) && a0 <= b1 && b0 <= a1; });
  const mon = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  if (clash) bad(`${category} (£${amount.toLocaleString("en-GB", { minimumFractionDigits: amount % 1 ? 2 : 0 })}) is already added for ${clash.repeat === "monthly" ? "every month from " + mon(clash.spent_on) : mon(clash.spent_on)}. Edit that one instead of adding it again.`, 409);
  if (id) {
    const [r] = await t`update finance_expenses set category = ${category}, note = ${note}, amount = ${amount}, spent_on = ${spent}, repeat = ${repeat}, ends_on = ${ends}
      where id::text = ${id} and home_id::text = ${homeId} returning id`;
    if (!r) bad("Expense not found.", 404);
    return id;
  }
  const [r] = await t<{ id: string }[]>`insert into finance_expenses (home_id, category, note, amount, spent_on, repeat, ends_on)
    values (${homeId}, ${category}, ${note}, ${amount}, ${spent}, ${repeat}, ${ends}) returning id::text`;
  return r.id;
}

export async function deleteExpense(accountId: string, id: string) {
  const t = await fdb(accountId);
  const { plans: list } = await plans(accountId, { withOff: true });
  const [r] = await t`delete from finance_expenses where id::text = ${id} and home_id::text = any(${list.map((p) => p.id)}) returning id`;
  if (!r) bad("Expense not found.", 404);
}

/** One of the host's own expenses, to fill the edit form. */
export async function expenseById(accountId: string, id: string) {
  const t = await fdb(accountId);
  const [r] = await t<{ id: string; home_id: string; category: string; note: string; amount: string; spent_on: string; repeat: string; ends_on: string | null }[]>`
    select id::text, home_id::text, category, note, amount, to_char(spent_on, 'YYYY-MM-DD') as spent_on, repeat, to_char(ends_on, 'YYYY-MM-DD') as ends_on
    from finance_expenses where id::text = ${id}`;
  return r ?? null;
}

/** Another amount, or a skip, for one rent month of a monthly cost. { month: "YYYY-MM", amount?, skip?, reset? } */
export async function setExpenseMonth(accountId: string, id: string, b: Record<string, unknown>) {
  const month = String(b.month ?? "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) bad("Month not found.");
  const t = await fdb(accountId);
  const { plans: list } = await plans(accountId, { withOff: true });
  const [e] = await t`select id from finance_expenses where id::text = ${id} and repeat = 'monthly' and home_id::text = any(${list.map((p) => p.id)})`;
  if (!e) bad("Expense not found.", 404);
  if (b.reset) { await t`delete from finance_expense_months where expense_id::text = ${id} and month = ${month}`; return; }
  const skip = b.skip === true, amount = skip ? null : money(b.amount);
  await t`insert into finance_expense_months (expense_id, month, amount, skip) values (${id}, ${month}, ${amount}, ${skip})
    on conflict (expense_id, month) do update set amount = excluded.amount, skip = excluded.skip`;
}
