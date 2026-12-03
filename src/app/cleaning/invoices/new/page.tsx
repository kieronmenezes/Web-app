"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import Editor from "../Editor";

export default function NewInvoicePage() {
  return <StaffGate>{() => <main className="wrap"><div className="col ios cl inv-wide"><Suspense><New /></Suspense></div></main>}</StaffGate>;
}

function New() {
  const as = useSearchParams().get("host") ?? "";
  const [host, setHost] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ hosts: { as: string; host: string }[] }>("/api/cleaning/hosts").then((r) => {
      const h = r.hosts.find((x) => x.as === as);
      if (h) setHost(h.host); else setErr("Choose who the invoice is for from the Invoices page.");
    }).catch((e) => setErr(e.message));
  }, [as]);
  if (err) return <p className="callout">{err}</p>;
  if (!host) return <p className="muted">Loading…</p>;
  return <Editor as={as} hostName={host} />;
}
