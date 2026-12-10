"use client";
import { useMemo, useState } from "react";
import { api } from "./client";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";

/**
 * Stripe's secure payment form shown inside our page: Apple Pay (Safari / iPhone), Google Pay (Chrome / Android)
 * and debit or credit cards. Card details go straight to Stripe and never touch our servers.
 * When the trial is set up, Stripe sends the host on to the Billing page.
 */
export default function PaymentForm({ clientSecret, publishableKey, fallback }: { clientSecret: string; publishableKey: string; fallback?: () => Promise<string | undefined> }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // If Stripe's script is blocked (some ad blockers do this), offer Stripe's own payment page instead.
  const stripe = useMemo(() => loadStripe(publishableKey).catch(() => { setFailed(true); return null; }), [publishableKey]);
  if (failed) return (
    <div className="callout field" style={{ gap: 10 }}>
      <p>The payment form couldn&apos;t load in this browser, often because of an ad or content blocker.</p>
      <button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { const url = fallback ? await fallback() : (await api<{ url?: string }>("/api/staff/billing/checkout", { body: {} })).url; if (url) window.location.href = url; }
        catch { setBusy(false); }
      }}>{busy ? "Opening…" : "Pay on Stripe's secure page instead"}</button>
    </div>
  );
  return (
    <div className="pay-frame">
      <EmbeddedCheckoutProvider stripe={stripe} options={{ clientSecret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  );
}

/** The ways to pay, shown above the form. */
export function PayBadges() {
  return (
    <div className="pay-badges" aria-label="Accepted: Apple Pay, Google Pay, Visa, Mastercard, American Express">
      <span className="pay-badge pay-apple"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.4 2-3.6 2.1-3.6-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.2 1-4 2.5-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.6-1-2.6-4.1zM14 5.5c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1.1.1 2.1-.6 2.8-1.4z"/></svg>Pay</span>
      <span className="pay-badge">G Pay</span>
      <span className="pay-badge">VISA</span>
      <span className="pay-badge">Mastercard</span>
      <span className="pay-badge">Amex</span>
    </div>
  );
}
