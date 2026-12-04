/** A landlord's monthly statement, as the landlord sees it and as it prints. */

export type SLine = { id: string; property: string; guest: string; channel: string; check_in: string; check_out: string; nights: number; amount: number | null; fee: number | null; net: number | null;
  part?: { n: number; of: number; monthly: number; stay_in: string; stay_out: string; partial: boolean } };
export type SData = { month: string; landlord: string; host: string; fee_percent: number; currency: string; homes: string[]; lines: SLine[]; gross: number; fee: number; net: number; nights: number; missing: number; issued_at: string | null };

export const cash = (p: number | null, c: string) => (p === null ? "–" : new Intl.NumberFormat("en-GB", { style: "currency", currency: c }).format(p / 100));
export const monthLabel = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const dayLabel = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const CHANNEL: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", google: "Google", direct: "Direct", other: "Other" };
const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")}%`;

export default function StatementPaper({ s, draft }: { s: SData; draft?: boolean }) {
  return (
    <article className="inv-paper st-paper" aria-label={`${monthLabel(s.month)} statement`}>
      <header className="inv-top">
        <div className="inv-brand">
          <span className="inv-mono" aria-hidden="true">{s.host.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•"}</span>
          <div><b>{s.host}</b><span>Statement for {s.landlord}</span>{s.homes.length > 0 && <span>{s.homes.join(", ")}</span>}</div>
        </div>
        <div className="inv-title"><h2>Statement</h2><span>{monthLabel(s.month)}{draft ? " (so far)" : ""}</span></div>
      </header>
      <div className="st-sum">
        <div><span className="inv-k">Guests paid</span><b>{cash(s.gross, s.currency)}</b><span>{(() => { const st = s.lines.filter((l) => !l.part).length, pay = s.lines.length - st;
          return [st || !pay ? `${st} stay${st === 1 ? "" : "s"}` : "", pay ? `${pay} monthly payment${pay === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "); })()} · {s.nights} night{s.nights === 1 ? "" : "s"}</span></div>
        <div><span className="inv-k">Our fee ({pct(s.fee_percent)})</span><b>{cash(s.fee, s.currency)}</b><span>{pct(s.fee_percent)} of every stay</span></div>
        <div className="st-net"><span className="inv-k">Your share</span><b>{cash(s.net, s.currency)}</b></div>
      </div>
      {s.lines.length === 0 ? <p className="muted" style={{ textAlign: "center" }}>No stays arriving in {monthLabel(s.month)}.</p> :
      <div className="scroll-x"><table className="inv-lines st-lines">
        <thead><tr><th>Guest</th><th>Stay</th><th className="n">Guest paid</th><th className="n">Our fee ({pct(s.fee_percent)})</th><th className="n">Your share</th></tr></thead>
        <tbody>{s.lines.map((l) => (
          <tr key={l.id}>
            <td><b>{l.guest}</b><span className="st-sub">{l.property}{CHANNEL[l.channel] ? ` · ${CHANNEL[l.channel]}` : ""}</span></td>
            <td>{dayLabel(l.check_in)} – {dayLabel(l.check_out)}<span className="st-sub">{l.part
              ? <>Monthly payment {l.part.n} of {l.part.of}{l.part.partial ? ` (${l.nights} night${l.nights === 1 ? "" : "s"})` : ""} · {cash(l.part.monthly, s.currency)} a month</>
              : <>{l.nights} night{l.nights === 1 ? "" : "s"}</>}</span></td>
            <td className="n">{cash(l.amount, s.currency)}</td><td className="n">{cash(l.fee, s.currency)}</td><td className="n"><b>{cash(l.net, s.currency)}</b></td>
          </tr>))}</tbody>
      </table></div>}
      {s.missing > 0 && <p className="muted small">{s.missing} stay{s.missing === 1 ? " doesn't" : "s don't"} have an amount yet.</p>}
      <p className="inv-thanks">Stays are listed in the month the guests arrive{s.lines.some((l) => l.part) ? ". Monthly stays are listed in the month each payment is due" : ""}.{s.issued_at ? ` Sent ${new Date(s.issued_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.` : ""}</p>
    </article>
  );
}
