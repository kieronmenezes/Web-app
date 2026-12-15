"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Me, type Account } from "@/components/StaffGate";
import { api } from "@/components/client";
import { useNativeApp } from "@/components/app-mode";
import { DUPLICATE_PENCE, gbp, planByKey } from "@/lib/plans";

type Live = { managed: boolean; slots: number | null; rows: { on: boolean }[]; addPrice?: string | null };
const SITES: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", plumguide: "Plum Guide" };

/**
 * "Before you add listings": every way of bringing in new listings (Import, Bring in new listings, signing in to a booking
 * site again) comes here first, so the host knows what it costs before anything is added.
 */
export default function AddListingsPage() {
  return <StaffGate>{(me, _s, account) => <main className="wrap"><div className="col al" style={{ gap: 18, maxWidth: 760 }}>
    {me.is_admin ? <Suspense><AddListings me={me} account={account} /></Suspense> : <p className="callout">Only admins can add listings.</p>}
  </div></main>}</StaffGate>;
}

function AddListings({ me, account }: { me: Me; account: Account | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const native = useNativeApp();
  const via = sp.get("via") === "signin" ? "signin" : "import";
  const provider = /^[a-z0-9._-]{2,40}$/.test(sp.get("provider") ?? "") ? sp.get("provider")! : "airbnb";
  const site = SITES[provider] ?? "your booking site";
  const [live, setLive] = useState<Live | null>(null);
  const [ok, setOk] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { api<Live>("/api/staff/live-listings").then(setLive).catch(() => setLive(null)); }, []);

  const free = me.is_owner;
  const plan = planByKey(account?.plan);
  const per = account?.pricePence ? gbp(account.pricePence) : plan ? gbp(plan.pence) : null;
  const year = account?.billingInterval === "year";
  const room = account?.roomPence ?? plan?.roomPence ?? null;
  const used = live?.rows.filter((r) => r.on).length ?? null;
  const spare = live?.slots != null && used != null ? Math.max(0, live.slots - used) : null;

  async function go() {
    setBusy(true); setErr("");
    try {
      if (via === "signin") {
        const r = await api<{ url?: string }>("/api/channels/sites", { body: { action: "connect", provider } });
        if (r.url) { window.location.href = r.url; return; }
        throw new Error("The sign-in page couldn't be opened. Please try again.");
      }
      router.push("/staff/integrations?import=1#live-listings");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <section className="panel axl">
      <span className="label">Add listings</span>
      <h1>Before you add listings</h1>
      <p className="muted">{via === "signin"
        ? `You'll sign in to ${site} again. Every listing on that ${site} account comes into TrustiHost, including new ones.`
        : "TrustiHost will look for listings you've created on Airbnb, Booking.com or Vrbo that aren't in TrustiHost yet."}</p>

      {free ? <p className="callout ok">This is the TrustiHost team account, so adding listings costs nothing.</p> : <>
        <div className="axl-cost">
          <div><small>Your package</small><b>{plan?.name ?? "Your plan"}</b></div>
          <div><small>Each listing</small><b>{per ?? "Your plan price"}<span>{year ? " a year" : " a month"}</span></b></div>
          {spare !== null && <div><small>Spare places on your plan</small><b>{spare}</b></div>}
        </div>
        <h2>What it costs</h2>
        <ul className="axl-list">
          {spare !== null && spare > 0
            ? <li><b>Your first {spare === 1 ? "new listing is" : `${spare} new listings are`} covered:</b> your plan has {spare} spare place{spare === 1 ? "" : "s"}, so {spare === 1 ? "it goes" : "they go"} live at no extra cost.</li>
            : <li><b>Your plan is full,</b> so each listing you add increases your plan.</li>}
          <li><b>Each extra listing adds {per ?? "your plan price"}{year ? " a year" : " a month"}</b> to your subscription. You&apos;re charged for the rest of this {year ? "year" : "month"} straight away, then it&apos;s on your normal bill.</li>
          {room != null && plan && room < plan.pence && <li><b>Rooms let separately</b> are {gbp(room)} each on {plan.name}.</li>}
          <li><b>Another listing of a home you already have</b> (the same place on a different site or with a different title) is {gbp(DUPLICATE_PENCE)} a month.</li>
          <li><b>Nothing is charged until you choose.</b> New listings show in <b>New listings found</b>, and you add only the ones you want.</li>
          <li><b>You can remove a listing any time</b> in Integrations. It&apos;s switched off everywhere and comes off your next bill.</li>
        </ul>
        {native && <p className="callout small">Changes to your plan are made on the TrustiHost website.</p>}
        <label className="axl-ok"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I understand that adding listings can increase my subscription.</label>
      </>}

      {err && <p className="callout">{err}</p>}
      <div className="axl-foot">
        <Link className="btn" href="/staff/integrations#live-listings">Cancel</Link>
        <button className="btn primary" disabled={busy || (!free && !ok)} onClick={go}>{busy ? "Opening…" : via === "signin" ? `Continue to ${site}` : "Look for new listings"}</button>
      </div>
    </section>
  );
}
