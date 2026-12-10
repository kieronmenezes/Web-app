"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { api } from "@/components/client";

export default function SignupDonePage() {
  return <Suspense><Done /></Suspense>;
}

/** Back from Stripe after the card step at sign-up. Records the trial, then sends the host to confirm their email. */
function Done() {
  const params = useSearchParams();
  const [state, setState] = useState<{ ok?: boolean; email?: string; err?: string }>({});
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    const sessionId = params.get("session_id");
    if (!sessionId) { setState({ err: params.get("cancelled") ? "You didn't finish adding your card. Sign in and you'll be asked for it there." : "Something went wrong. Sign in to carry on." }); return; }
    api<{ email: string }>("/api/signup/complete", { body: { sessionId } })
      .then((r) => { setState({ ok: true, email: r.email }); setTimeout(() => { window.location.href = `/staff?welcome=1&email=${encodeURIComponent(r.email)}`; }, 2500); })
      .catch((e) => setState({ err: (e as Error).message }));
  }, [params]);
  return (
    <AuthShell alt={{ href: "/staff", text: "Ready?", cta: "Sign in" }}>
      <div className="au-intro">
        <span className="label">Step 3 of 3</span>
        <h1>{state.ok ? "Payment received. Welcome to TrustiHost" : state.err ? "Almost there" : "Finishing up…"}</h1>
        <p className="muted">{state.ok ? "Last step: confirm your email. Sign in and we'll email you a 6-digit code." : state.err ?? "Confirming your payment with Stripe."}</p>
      </div>
      {(state.ok || state.err) && <a className="btn primary big" href={`/staff?welcome=1${state.email ? `&email=${encodeURIComponent(state.email)}` : ""}`}>Sign in and confirm email</a>}
    </AuthShell>
  );
}
