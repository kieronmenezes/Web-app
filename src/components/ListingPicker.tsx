"use client";
import { DUPLICATE_PENCE, ROOM_QUOTE_OVER, SELF_SERVE_MAX, QUOTE_EMAIL, billTotal, gbp, periodPence, type Interval } from "@/lib/plans";

export type Counts = { homes: number; rooms: number; dups: number };

/**
 * Hosts choose how many listings they're paying for: properties (each pays the package price), rooms in houses let
 * room by room, and duplicate listings of the same home. `live` is what they already have; the bill is never below it.
 */
export default function ListingPicker({ value, onChange, packagePence, roomPence, billing, live }: {
  value: Counts; onChange: (c: Counts) => void; packagePence: number; roomPence: number; billing: Interval; live?: Counts;
}) {
  const per = billing === "year" ? "a year" : "a month";
  const billed = { homes: Math.max(value.homes, live?.homes ?? 0, 1), rooms: Math.max(value.rooms, live?.rooms ?? 0), dups: Math.max(value.dups, live?.dups ?? 0) };
  const total = billTotal(packagePence, billing, billed.homes, billed.dups, billed.rooms, roomPence);
  const rows: { k: keyof Counts; label: string; help: string; price: number; min: number; max: number }[] = [
    { k: "homes", label: "Properties", help: "Each home or flat. A house let room by room counts as 1.", price: packagePence, min: 1, max: SELF_SERVE_MAX },
    { k: "rooms", label: "Rooms let separately", help: "Bedrooms in houses you let room by room.", price: roomPence, min: 0, max: ROOM_QUOTE_OVER },
    { k: "dups", label: "Duplicate listings", help: "Extra listings of a home you already counted.", price: DUPLICATE_PENCE, min: 0, max: SELF_SERVE_MAX },
  ];
  const set = (k: keyof Counts, n: number, min: number, max: number) => onChange({ ...value, [k]: Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n) : min)) });
  return (
    <div className="lp" role="group" aria-label="How many listings">
      {rows.map((r) => (
        <div key={r.k} className="lp-row">
          <div className="lp-text">
            <b>{r.label}</b>
            <span>{r.help} {gbp(periodPence(r.price, billing))} each {per}.</span>
            {live && live[r.k] > value[r.k] && <span className="lp-live">You already have {live[r.k]}, so {live[r.k]} {live[r.k] === 1 ? "is" : "are"} billed.</span>}
          </div>
          <div className="lp-step">
            <button type="button" aria-label={`Fewer ${r.label.toLowerCase()}`} disabled={value[r.k] <= r.min} onClick={() => set(r.k, value[r.k] - 1, r.min, r.max)}>−</button>
            <input type="number" inputMode="numeric" min={r.min} max={r.max} aria-label={r.label} value={value[r.k]} onChange={(e) => set(r.k, e.target.valueAsNumber, r.min, r.max)} />
            <button type="button" aria-label={`More ${r.label.toLowerCase()}`} disabled={value[r.k] >= r.max} onClick={() => set(r.k, value[r.k] + 1, r.min, r.max)}>+</button>
          </div>
        </div>
      ))}
      {value.rooms >= ROOM_QUOTE_OVER && <p className="lp-quote">More than {ROOM_QUOTE_OVER} rooms? <a href={`mailto:${QUOTE_EMAIL}?subject=Room%20pricing%20quote`}>Email us for a quote</a> with better pricing.</p>}
      <div className="lp-total"><span>Your total</span><b>{gbp(total)} <small>{per}</small></b></div>
      <p className="lp-note">Add more listings later and the bill goes up to match, part-month adjusted. You can change these numbers any time on the Billing page.</p>
    </div>
  );
}
