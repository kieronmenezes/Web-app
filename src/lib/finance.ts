import { plans } from "./best-bookings";

/** Cleaning charged for each turnover when a home has no cost set in Best Bookings. */
export const DEFAULT_CLEAN = 90;

export type FinMonth = { month: string; revenue: number; cleaning: number; net: number; stays: number; upcoming: boolean };
export type FinStay = { id: string; listing: string; guest: string; channel: string; check_in: string; check_out: string; nights: number;
  revenue: number; estimated: boolean; cleaning: number; net: number; upcoming: boolean };
export type FinHome = { id: string; name: string; city: string; listings: number; clean: number; cleanIsDefault: boolean;
  revenue: number; cleaning: number; net: number; stays: number; nights: number; estimated: number; months: FinMonth[]; list: FinStay[] };

const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const ym = (d: string) => d.slice(0, 7);
function monthsBetween(from: string, to: string) {
  const out: string[] = []; let [y, m] = from.split("-").map(Number); const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}

/** Revenue from every stay Best Bookings keeps, per home, by the month the stay starts,
 * less a turnover clean after each one. `from`/`to` are the first and last month (YYYY-MM). */
export async function finance(accountId: string, from: string, to: string) {
  const today = ukToday();
  const { plans: list } = await plans(accountId, { from: `${from}-01` });
  const months = monthsBetween(from, to);
  const inRange = (d: string) => ym(d) >= from && ym(d) <= to;
  const homes: FinHome[] = list.map((p) => {
    const clean = p.changeover > 0 ? p.changeover : DEFAULT_CLEAN;
    const kept = p.stays.filter((x) => x.decision !== "pass" && inRange(x.check_in));
    const rows: FinStay[] = kept.map((x) => {
      const revenue = Math.round((x.amount ?? x.guide ?? 0) * 100) / 100;
      return { id: x.id, listing: x.listing, guest: x.guest, channel: x.channel, check_in: x.check_in, check_out: x.check_out, nights: x.nights,
        revenue, estimated: x.amount === null, cleaning: clean, net: Math.round((revenue - clean) * 100) / 100, upcoming: x.check_out > today };
    });
    const mm: FinMonth[] = months.map((m) => {
      const r = rows.filter((x) => ym(x.check_in) === m);
      const revenue = r.reduce((a, x) => a + x.revenue, 0), cleaning = r.length * clean;
      return { month: m, revenue: Math.round(revenue), cleaning: Math.round(cleaning), net: Math.round(revenue - cleaning), stays: r.length, upcoming: m > ym(today) || (m === ym(today) && r.some((x) => x.upcoming)) };
    });
    const revenue = rows.reduce((a, x) => a + x.revenue, 0);
    return { id: p.id, name: p.name, city: p.city, listings: p.listings.length, clean, cleanIsDefault: !(p.changeover > 0),
      revenue: Math.round(revenue), cleaning: Math.round(rows.length * clean), net: Math.round(revenue - rows.length * clean),
      stays: rows.length, nights: rows.reduce((a, x) => a + x.nights, 0), estimated: rows.filter((x) => x.estimated).length,
      months: mm, list: rows.sort((a, b) => b.check_in.localeCompare(a.check_in)) };
  }).sort((a, b) => b.net - a.net);
  const sum = (k: "revenue" | "cleaning" | "net" | "stays") => homes.reduce((a, h) => a + h[k], 0);
  return { from, to, today, months, homes, total: { revenue: sum("revenue"), cleaning: sum("cleaning"), net: sum("net"), stays: sum("stays") } };
}
