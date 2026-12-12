import { requireOwner } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { checkListings, decide, type Decision } from "@/lib/listing-review";
import { chargeBackbill, reviewsWithBackbill as allReviews } from "@/lib/backbill";
import { syncQuantity } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** For TrustiHost only: every host's duplicate homes and room buildings, problems first. */
export const GET = handle(async () => {
  await requireOwner();
  return json({ reviews: await allReviews() });
});

/** Approve (keep the cheaper price), reject (bill as separate homes) or hand back to the automatic checks; re-run the checks; or add a back-bill. */
export const POST = handle(async (req: Request) => {
  await requireOwner();
  const b = await req.json().catch(() => ({}));
  const account = str(b.accountId, 40, "Host");
  const kind = b.kind === "building" ? "building" : "home";
  if (b.action === "backbill") {
    const amount = b.amountPence === undefined ? undefined : Number(b.amountPence);
    const charged = await chargeBackbill(account, kind, str(b.key, 120, "Home"), amount);
    return json({ reviews: await allReviews(), charged });
  }
  if (b.action === "recheck") { await checkListings(account, true); await syncQuantity(account); return json({ reviews: await allReviews() }); }
  const decision = b.decision as Decision;
  if (!["auto", "approved", "rejected"].includes(decision)) bad("Unknown decision.");
  if (!(await decide(account, b.kind === "building" ? "building" : "home", str(b.key, 120, "Home"), decision))) bad("That home wasn't found. Reload the page.", 404);
  await syncQuantity(account);
  return json({ reviews: await allReviews() });
});
