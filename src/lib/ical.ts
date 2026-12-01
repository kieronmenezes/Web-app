/**
 * Minimal iCalendar (RFC 5545) reading and writing for booking-platform calendars.
 * Airbnb, Booking.com, Vrbo and others publish all-day VEVENTs: DTSTART = check-in date, DTEND = check-out date.
 */

export type IcalEvent = { uid: string; start: string; end: string; summary: string; description: string; status: string };

/** Unfolds continuation lines and splits into "NAME;PARAMS:VALUE" lines. */
function lines(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n").filter(Boolean);
}

function unescape(v: string) {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
}

/** "20261205", "20261205T150000Z" or "20261205T150000" → "2026-12-05" (the stay's date). */
export function toDate(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo}-${d}`;
}

export function parseIcal(text: string): IcalEvent[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That link didn't return a calendar (.ics) file.");
  const out: IcalEvent[] = [];
  let cur: Record<string, string> | null = null;
  for (const line of lines(text)) {
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VEVENT") { cur = {}; continue; }
    if (upper === "END:VEVENT") {
      if (cur) {
        const start = cur.DTSTART ? toDate(cur.DTSTART) : null;
        let end = cur.DTEND ? toDate(cur.DTEND) : null;
        if (start && !end) end = addDays(start, 1);
        if (start && end && end > start) {
          out.push({
            uid: cur.UID || `${start}_${end}_${cur.SUMMARY || ""}`,
            start, end,
            summary: unescape(cur.SUMMARY || ""),
            description: unescape(cur.DESCRIPTION || ""),
            status: (cur.STATUS || "").toUpperCase(),
          });
        }
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(";")[0].toUpperCase();
    if (!(name in cur)) cur[name] = line.slice(colon + 1);
  }
  return out;
}

export function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const fold = (l: string) => { const parts: string[] = []; for (let i = 0; i < l.length; i += 73) parts.push((i ? " " : "") + l.slice(i, i + 73)); return parts.join("\r\n"); };

/** Builds a calendar of unavailable dates for a booking platform to import. */
export function buildIcal(name: string, events: { uid: string; start: string; end: string; summary: string }[]) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const body = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TrustiHost//Channel Manager//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`,
    ...events.flatMap((e) => [
      "BEGIN:VEVENT",
      `UID:${esc(e.uid)}@trustihost`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${e.start.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${e.end.replace(/-/g, "")}`,
      `SUMMARY:${esc(e.summary)}`,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return body.map(fold).join("\r\n") + "\r\n";
}
