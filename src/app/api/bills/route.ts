import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { billBankInfo } from "@/lib/banking";
import { FREQUENCIES, SERVICES, importFromOnboarding, monthBills, monthStart, saveAccount } from "@/lib/bills";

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
  return json({ month: month.slice(0, 7), ...data, added, properties, services: SERVICES, frequencies: FREQUENCIES, bank_accounts: bank.accounts, paid_from: bank.paidFrom, usual_day: bank.usualDay, brands: bank.brand, suggestions: bank.suggestions });
});

/** Adds a bill to track. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  return json({ id: await saveAccount(me.account_id, null, b) }, 201);
});
