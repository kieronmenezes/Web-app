import { requireStaff } from "@/lib/auth";
import { handle } from "@/lib/http";
import { guestList } from "@/lib/crm";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+[\d ]+$/.test(s)) s = "'" + s; // stop spreadsheets running it as a formula (phone numbers are safe)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Download guests as a spreadsheet (CSV). ?marketing=1 gives only guests who agreed to hear from you. Admins only. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const onlyMarketing = new URL(req.url).searchParams.get("marketing") === "1";
  const rows = (await guestList(me.account_id)).filter((g) => !onlyMarketing || (g.marketing && !g.blocked && (g.email || g.phone)));
  const head = ["Name", "Email", "Phone", "Tags", "Stays", "Nights", "Spent", "Currency", "First stay", "Last stay", "Next stay", "Stayed at", "Booked through", "Happy to hear from us", "Do not rebook"];
  const lines = [head, ...rows.map((g) => [g.name, g.email, g.phone, g.tags.join("; "), g.stays, g.nights, g.spent, g.currency, g.first, g.last, g.next, g.places.join("; "), g.channels.join("; "), g.marketing ? "Yes" : "No", g.blocked ? "Yes" : "No"])];
  const csv = lines.map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response("﻿" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="guests${onlyMarketing ? "-marketing" : ""}.csv"`, "cache-control": "no-store" } });
});
