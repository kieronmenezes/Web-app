import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { amountChanges, billBankInfo, matchedBy } from "@/lib/banking";
import { FREQUENCIES, SERVICES, importFromOnboarding, monthBills, monthStart, saveAccount, type BillRow } from "@/lib/bills";
import { councilFromName, councilFromPostcode, isCouncilBill } from "@/lib/councils";
import { rawProfile } from "@/lib/property-profile-server";
import { postcodeOf } from "@/lib/listing-review";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** One month of bills (?m=2026-12) and whether each is paid. Brings in new bill providers from onboarding first. Admins only. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const month = monthStart(new URL(req.url).searchParams.get("m"));
  const added = await importFromOnboarding(me.account_id).catch((e) => { console.error("bills import failed", e); return 0; });
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: "/bills" }).catch(() => {});
  const data = await monthBills(me.account_id, month);
  const properties = (await accountProperties(me.account_id)).map((p) => ({ id: p.id, name: p.name }));
  const bank = await billBankInfo(me.account_id, month).catch((e) => { console.error("bill bank info failed", e); return { accounts: [], paidFrom: {}, usualDay: {}, brand: {}, suggestions: [] }; });
  // Council tax and business rates show the local council's logo (it wins over whatever the bank reported).
  const brands = { ...bank.brand, ...(await councilLogos(me.account_id, data.bills).catch((e) => { console.error("council logos failed", e); return {}; })) };
  return json({ month: month.slice(0, 7), ...data, added, properties, services: SERVICES, frequencies: FREQUENCIES, bank_accounts: bank.accounts, paid_from: bank.paidFrom, usual_day: bank.usualDay, brands, suggestions: bank.suggestions,
    changes: await amountChanges(me.account_id).catch(() => ({})), matched_by: await matchedBy(me.account_id, month).catch(() => ({})) });
});

/** The council's web address for each council bill: from the council named on the bill, else from the property's postcode. */
async function councilLogos(accountId: string, bills: BillRow[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const props = new Map((await accountProperties(accountId)).map((p) => [p.id, p]));
  const byPostcode = new Map<string, Promise<{ domain: string } | null>>();
  for (const b of bills) {
    if (!isCouncilBill(b.service, b.supplier)) continue;
    const named = councilFromName(b.supplier);
    if (named) { out[b.id] = named; continue; }
    const p = b.property_id ? props.get(b.property_id) : undefined;
    if (!p) continue;
    const loc = (await rawProfile(p.id)).location as Record<string, unknown> | undefined;
    const s = await db();
    const [row] = await s<{ address: string | null }[]>`select address from properties where id = ${p.id}`;
    const pc = postcodeOf(String(loc?.postcode ?? "")) ?? postcodeOf(`${row?.address ?? ""} ${p.city ?? ""}`);
    if (!pc) continue;
    if (!byPostcode.has(pc)) byPostcode.set(pc, councilFromPostcode(pc));
    const c = await byPostcode.get(pc);
    if (c) out[b.id] = c.domain;
  }
  return out;
}

/** Adds a bill to track. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  return json({ id: await saveAccount(me.account_id, null, b) }, 201);
});
