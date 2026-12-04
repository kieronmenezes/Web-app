import { bad } from "./http";
import { instalments, planTotal } from "./instalments";

/** The amount a guest paid, its currency and how many guests, from a booking form. Blank means not given. */
export function money(body: Record<string, unknown>) {
  const raw = body.total === undefined || body.total === null ? "" : String(body.total).replace(/[£€$,\s]/g, "");
  const total = raw === "" ? null : Number(raw);
  if (total !== null && (!Number.isFinite(total) || total < 0 || total > 10_000_000)) bad("Enter the amount paid as a number, e.g. 450 or 450.50.");
  const currency = typeof body.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : "GBP";
  const g = body.guests === undefined || body.guests === null || body.guests === "" ? null : Number(body.guests);
  if (g !== null && (!Number.isInteger(g) || g < 1 || g > 100)) bad("Enter the number of guests as a whole number.");
  return { total: total === null ? null : Math.round(total * 100) / 100, currency, guests: g };
}

/** Monthly rent from a booking form ({payment: "monthly", monthly: "700"}), or null for a single payment. */
export function monthlyRent(body: Record<string, unknown>) {
  if (body.payment !== "monthly") return null;
  const raw = String(body.monthly ?? "").replace(/[£€$,\s]/g, "");
  const m = Number(raw);
  if (!raw || !Number.isFinite(m) || m <= 0 || m > 1_000_000) bad("Enter the monthly rent as a number, e.g. 700.");
  return Math.round(m * 100) / 100;
}

/** The whole stay's total for a monthly plan, in pounds (what all the payments add up to). */
export const monthlyTotal = (checkIn: string, checkOut: string, monthly: number) => planTotal(instalments(checkIn, checkOut, Math.round(monthly * 100))) / 100;
