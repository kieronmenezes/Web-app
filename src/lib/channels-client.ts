/** Booking platforms the Channel Manager connects to (safe to use in the browser). */
export const PLATFORMS = [
  { key: "airbnb", name: "Airbnb", color: "#e0565b",
    exportHelp: "In Airbnb: Listings → choose the listing → Availability (or Calendar) → Connect calendars → Export calendar → copy the link.",
    importHelp: "In Airbnb: same place → Connect another calendar → paste the TrustiHost link → name it TrustiHost." },
  { key: "booking", name: "Booking.com", color: "#2f5fb3",
    exportHelp: "In the Booking.com extranet: Rates & Availability → Sync calendars → Add calendar connection → copy the export link.",
    importHelp: "In the Booking.com extranet: Rates & Availability → Sync calendars → import → paste the TrustiHost link." },
  { key: "vrbo", name: "Vrbo", color: "#2b6cb0",
    exportHelp: "In Vrbo: Calendar → Import/Export (or Settings → Sync calendars) → Export → copy the link.",
    importHelp: "In Vrbo: Calendar → Import/Export → Import calendar → paste the TrustiHost link." },
  { key: "expedia", name: "Expedia", color: "#c9a400",
    exportHelp: "Expedia only offers a calendar link for some properties (in Partner Central, under Rooms and rates). If you can't find one, skip it.",
    importHelp: "If Partner Central offers calendar import, paste the TrustiHost link there." },
  { key: "google", name: "Google Calendar", color: "#3b8d5b",
    exportHelp: "In Google Calendar: Settings → the calendar → Integrate calendar → Secret address in iCal format.",
    importHelp: "In Google Calendar: Other calendars → + → From URL → paste the TrustiHost link." },
  { key: "other", name: "Other (iCal link)", color: "#7a6a9b",
    exportHelp: "Any booking site or calendar that gives you an .ics / iCal export link.",
    importHelp: "Paste the TrustiHost link wherever the site lets you import a calendar." },
] as const;
export type PlatformKey = (typeof PLATFORMS)[number]["key"];
export const platform = (k: string) => PLATFORMS.find((p) => p.key === k);
/** Extra booking sources that aren't iCal connections. */
export const SOURCE_COLORS: Record<string, string> = { direct: "#073d1d", plumguide: "#1f2a44" };
