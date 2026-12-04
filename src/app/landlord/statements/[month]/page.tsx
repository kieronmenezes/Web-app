"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { api } from "@/components/client";
import StatementPaper, { type SData } from "@/components/StatementPaper";
import { Top, type Me } from "../../shared";

export default function StatementPage({ params }: { params: Promise<{ month: string }> }) {
  const { month } = use(params);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [s, setS] = useState<{ statement: SData; draft: boolean } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ me: Me | null }>("/api/landlord/me").then((r) => { setMe(r.me); if (!r.me) window.location.href = "/landlord"; }).catch((e) => setErr(e.message));
    api<{ statement: SData; draft: boolean }>(`/api/landlord/statements/${month}`).then(setS).catch((e) => setErr(e.message));
  }, [month]);
  return (
    <main className="ll-page">
      {me && <Top me={me} />}
      <div className="cl-topline"><Link className="cl-back" href="/landlord">‹ Home</Link>{s && <button className="ios-btn ghost" onClick={() => window.print()}>Download PDF</button>}</div>
      {s?.draft && <p className="callout">This month isn&apos;t over yet, so these figures may still change. Your final statement arrives at the start of next month.</p>}
      {err && <p className="callout">{err}</p>}
      {s ? <StatementPaper s={s.statement} draft={s.draft} /> : !err && <p className="muted">Loading…</p>}
    </main>
  );
}
