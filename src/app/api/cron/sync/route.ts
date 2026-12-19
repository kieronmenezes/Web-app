import { logError } from "@/lib/errlog";
import { timingSafeEqual } from "crypto";
import { pruneNotifications } from "@/lib/notifications";
import { db } from "@/lib/db";
import { requireVa, syncVa } from "@/lib/va";
import { handle, json, bad } from "@/lib/http";
import { syncAccountFeeds } from "@/lib/channels";
import { USABLE, syncQuantity } from "@/lib/billing";
import { checkListings } from "@/lib/listing-review";
import { syncInbox, checkinMessages } from "@/lib/inbox";
import { syncReviews } from "@/lib/reviews";
import { generateCleans, requireCleaningPlan } from "@/lib/cleaning";
import { scheduledCleanAlerts } from "@/lib/clean-alerts";
import { morningTexts } from "@/lib/morning-text";
import { monthlyStatements } from "@/lib/landlords";
import { overdueAlerts } from "@/lib/bills";
import { sendKeptQuestions } from "@/lib/kept-guests";
import { syncBanks } from "@/lib/banking";
import { repullAccounts, staleRepullAccounts, syncRepull } from "@/lib/repull";
import { retryReferrals } from "@/lib/connect";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called by Vercel Cron every 30 minutes (see vercel.json) to keep every host's calendars in sync. */
export const GET = handle(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") || ""), want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) bad("Not allowed.", 401);
  const s = await db();
  const accounts = await s<{ id: string }[]>`select id from accounts where is_owner or plan_status = any(${USABLE})`;
  const started = Date.now();
  let synced = 0;
  for (const a of accounts) {
    if (Date.now() - started > 240_000) break; // leave time to finish; the rest go next run
    try { synced += await syncAccountFeeds(a.id, 25, 30); } catch (e) { bg("calendar sync", a.id, e); }
  }
  // Pass the Booking referral fees still waiting to be sent on to the host who passed the booking.
  await retryReferrals().catch((e) => bg("referral fees", "-", e));
  // Repull (Airbnb, Booking.com, Vrbo, ...): a backup for the instant updates, in case one was missed.
  let repull = 0;
  for (const id of await staleRepullAccounts(8).catch(() => [] as string[])) {
    if (Date.now() - started > 200_000) break;
    try { await syncRepull(id, true); repull++; } catch (e) { bg("repull sync", id, e); }
  }
  // Hospitable has been removed: TrustiHost only connects to the booking sites through Repull, behind the scenes.
  // Cleans: pick up new and cancelled bookings, then morning summaries for cleaners and "still no cleaner" reminders for hosts.
  let cleaning = 0;
  for (const a of accounts) {
    if (Date.now() - started > 270_000) break;
    try { await requireCleaningPlan(a.id); } catch { continue; }
    try { await generateCleans(a.id); await scheduledCleanAlerts(a.id); cleaning++; } catch (e) { bg("cleaning alerts", a.id, e); }
    try { await morningTexts(a.id); } catch (e) { bg("morning texts", a.id, e); }
  }
  // Landlord statements: once a month is over, send each landlord theirs (or ask the host for missing amounts).
  for (const a of accounts) {
    if (Date.now() - started > 280_000) break;
    try { await monthlyStatements(a.id); } catch (e) { bg("landlord statements", a.id, e); }
    // Bills: read connected banks (Enable Banking) and mark bills paid from matching payments.
    try { await syncBanks(a.id); } catch (e) { bg("bank sync", a.id, e); }
    // Duplicate listings and rooms: re-run the same-home checks every few hours and update the bill if a home failed them.
    try { await checkListings(a.id); await syncQuantity(a.id); } catch (e) { bg("listing checks", a.id, e); }
    // Bills: tell the host once about each bill past its due date that isn't marked as paid.
    try { await overdueAlerts(a.id); } catch (e) { bg("bill reminders", a.id, e); }
    // Best Bookings: welcome questions to guests whose stay is being kept.
    try { await sendKeptQuestions(a.id); } catch (e) { bg("welcome questions", a.id, e); }
  }
  // Keep the Unified Inbox fresh even when nobody has it open (a backup for Repull's instant updates).
  let inbox = 0;
  for (const id of await repullAccounts().catch(() => [] as string[])) {
    if (Date.now() - started > 290_000) break;
    try { inbox += (await syncInbox(id, 1)).messages; } catch (e) { bg("inbox sync", id, e); }
    // Check-in day: send each arriving guest the link to report a problem to the maintenance team.
    try { await checkinMessages(id); } catch (e) { bg("check-in messages", id, e); }
    try { await syncReviews(id, 1); } catch (e) { bg("reviews sync", id, e); }
  }
  // VA Desk: open and close the automatic tickets (guests waiting for a reply, empty nights to fill).
  for (const a of accounts) {
    if (Date.now() - started > 295_000) break;
    try { await requireVa(a.id); } catch { continue; }
    try { await syncVa(a.id, true); } catch (e) { bg("VA Desk tickets", a.id, e); }
  }
  await pruneNotifications().catch((e) => console.error("notification clean-up failed", e));
  return json({ accounts: accounts.length, synced, repull, inbox, cleaning });
});

/** A background job failed for an account: logged, and listed in the Owner Portal's Errors (once a day per job). */
function bg(job: string, accountId: string, e: unknown) {
  console.error(`${job} failed for`, accountId, e);
  void logError({ accountId, source: "server", page: `Background: ${job}`, message: (e as Error)?.message ?? String(e) });
}
