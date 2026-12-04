/**
 * Monthly payment plans for long stays (e.g. a room let by the month). A guest paying monthly pays on check-in and then on the
 * same day each following month until they leave. If the stay ends part-way through a month, that last payment covers only the
 * nights they stay (pro-rated). Shared by the booking forms (to preview the plan), statements and insights.
 * Amounts are in pence.
 */
export type Instalment = { n: number; of: number; due: string; from: string; to: string; nights: number; amount: number; partial: boolean };

const days = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
/** The same day k months later, kept to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: string, k: number) {
  const [y, m, day] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + k, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}

export function instalments(checkIn: string, checkOut: string, monthly: number): Instalment[] {
  if (!(monthly >= 0) || !checkIn || !checkOut || checkOut <= checkIn) return [];
  const out: Omit<Instalment, "of">[] = [];
  for (let k = 0; k < 600; k++) {
    const from = addMonths(checkIn, k);
    if (from >= checkOut) break;
    const next = addMonths(checkIn, k + 1);
    const to = next < checkOut ? next : checkOut;
    const partial = to < next;
    out.push({ n: k + 1, due: from, from, to, nights: days(from, to), partial, amount: partial ? Math.round((monthly * days(from, to)) / days(from, next)) : monthly });
  }
  return out.map((x) => ({ ...x, of: out.length }));
}

export const planTotal = (p: Instalment[]) => p.reduce((n, x) => n + x.amount, 0);
