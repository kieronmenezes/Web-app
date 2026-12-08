/**
 * The Property Onboarding checklist: what a host collects from a landlord, an agent or themselves when taking on a
 * property. Shared by the server (validation, compliance) and both screens (host and landlord), so no server imports.
 *
 * Compliance notes describe UK rules in plain words. They are a guide, not legal advice, and the screens say so.
 */

export type FieldType = "text" | "long" | "number" | "date" | "select" | "yesno" | "secret" | "phone" | "email";
export type Field = { key: string; label: string; type: FieldType; options?: string[]; hint?: string; placeholder?: string; wide?: boolean };
/** A group of fields repeated for several named rows, e.g. one row per bill: electricity, gas, water… */
export type Rows = { rows: string[]; fields: Field[] };
export type Kind = "form" | "cert" | "files";

export type Item = {
  key: string;
  section: SectionKey;
  title: string;
  short: string;          // one line under the title
  why?: string;           // the rule or the reason, shown as "Why we need this"
  kind: Kind;
  fields?: Field[];
  rows?: Rows;
  files?: "required" | "optional" | false;
  /** Certificates: how long one lasts, to fill the expiry date from the issue date. */
  validMonths?: number;
  /** Can be marked "doesn't apply" (no gas supply, no meter…). */
  canSkip?: string;
  /** Counted in the compliance score. */
  compliance?: boolean;
  /** Codes and passwords: stored encrypted. */
  sensitive?: boolean;
  /** Usually filled by the host rather than the landlord. */
  hostUsually?: boolean;
};

export type SectionKey = "property" | "compliance" | "access" | "bills" | "inventory" | "contacts";
export const SECTIONS: { key: SectionKey; title: string; blurb: string; icon: string; color: string }[] = [
  { key: "property", title: "The property", blurb: "The basics about the home", icon: "home", color: "#0a84ff" },
  { key: "compliance", title: "Safety & compliance", blurb: "Certificates and permissions the law asks for", icon: "shield", color: "#30a46c" },
  { key: "access", title: "Access & keys", blurb: "Door codes, key safe and Wi-Fi, kept encrypted", icon: "key", color: "#ff9f0a" },
  { key: "bills", title: "Bills & meters", blurb: "Who supplies what, and handover readings", icon: "bolt", color: "#af52de" },
  { key: "inventory", title: "Inventory & condition", blurb: "What's in the home and how it was handed over", icon: "list", color: "#ff375f" },
  { key: "contacts", title: "Contacts", blurb: "Who to call when something needs sorting", icon: "phone", color: "#64d2ff" },
];

const YESNO = ["Yes", "No"];

export const ITEMS: Item[] = [
  /* ---------------- The property ---------------- */
  {
    key: "details", section: "property", kind: "form", title: "Property details", short: "Address, layout and how many it sleeps",
    fields: [
      { key: "address", label: "Full address", type: "long", wide: true },
      { key: "postcode", label: "Postcode", type: "text" },
      { key: "type", label: "Type of home", type: "select", options: ["Flat / apartment", "House", "Maisonette", "Studio", "Cottage", "Other"] },
      { key: "bedrooms", label: "Bedrooms", type: "number" },
      { key: "bathrooms", label: "Bathrooms", type: "number" },
      { key: "sleeps", label: "Sleeps up to", type: "number" },
      { key: "beds", label: "Beds (e.g. 1 king, 2 singles, sofa bed)", type: "text", wide: true },
      { key: "floor", label: "Floor and lift", type: "text", placeholder: "3rd floor, lift" },
      { key: "parking", label: "Parking", type: "text", placeholder: "Permit bay 12, or street parking" },
      { key: "tenure", label: "Freehold or leasehold", type: "select", options: ["Freehold", "Leasehold", "Share of freehold", "Not sure"] },
      { key: "council", label: "Local council", type: "text" },
      { key: "council_tax_band", label: "Council tax band", type: "select", options: ["A", "B", "C", "D", "E", "F", "G", "H", "Not sure"] },
      { key: "notes", label: "Anything we should know", type: "long", wide: true, placeholder: "Quirks, recent works, neighbours, building rules" },
    ],
  },
  {
    key: "photos", section: "property", kind: "files", files: "optional", title: "Photos of the home", short: "Current photos, any you already have",
    why: "They help us plan the furnishing, listing photos and cleaning checklist before the first visit.",
  },
  {
    key: "agreement", section: "property", kind: "form", files: "optional", title: "Agreement & term", short: "The signed agreement between landlord and host",
    fields: [
      { key: "type", label: "Arrangement", type: "select", options: ["Company let / rent-to-rent", "Management agreement", "Guaranteed rent", "Owner-operated", "Other"] },
      { key: "start", label: "Start date", type: "date" },
      { key: "end", label: "End or break date", type: "date" },
      { key: "notes", label: "Key terms to remember", type: "long", wide: true },
    ],
    why: "Keeps the start date, break clause and responsibilities in one place, next to the property they relate to.",
  },

  /* ---------------- Safety & compliance ---------------- */
  {
    key: "gas", section: "compliance", kind: "cert", files: "required", validMonths: 12, compliance: true, canSkip: "No gas at this property",
    title: "Gas Safety Certificate (CP12)", short: "Every 12 months, by a Gas Safe registered engineer",
    why: "Landlords must have every gas appliance, fitting and flue checked every 12 months by a Gas Safe registered engineer and give a copy of the record to whoever occupies the home.",
    fields: [{ key: "engineer", label: "Engineer or company", type: "text" }, { key: "gas_safe_no", label: "Gas Safe number", type: "text" }],
  },
  {
    key: "eicr", section: "compliance", kind: "cert", files: "required", validMonths: 60, compliance: true,
    title: "Electrical safety report (EICR)", short: "At least every 5 years, by a qualified electrician",
    why: "Rented homes in England need the electrics inspected at least every five years, with any urgent work fixed within 28 days. Insurers and booking sites expect it for short lets too.",
    fields: [{ key: "result", label: "Result", type: "select", options: ["Satisfactory", "Unsatisfactory: works done", "Unsatisfactory: works outstanding"] }, { key: "electrician", label: "Electrician or company", type: "text" }],
  },
  {
    key: "epc", section: "compliance", kind: "cert", files: "optional", validMonths: 120, compliance: true,
    title: "Energy Performance Certificate (EPC)", short: "Valid for 10 years, with a rating from A to G",
    why: "A valid EPC is needed to let a home. In England and Wales homes rated F or G can't be let, and the government plans to raise the minimum to C. You can find an existing EPC on the government's EPC register by postcode.",
    fields: [{ key: "rating", label: "Rating", type: "select", options: ["A", "B", "C", "D", "E", "F", "G"] }, { key: "number", label: "Certificate number", type: "text" }],
  },
  {
    key: "alarms", section: "compliance", kind: "cert", files: "optional", validMonths: 12, compliance: true,
    title: "Smoke & carbon monoxide alarms", short: "On every floor, and by anything that burns fuel",
    why: "In England there must be a smoke alarm on every storey used as living space, and a carbon monoxide alarm in any room with a fixed fuel-burning appliance (not gas cookers). They must work at the start of every let.",
    fields: [
      { key: "smoke", label: "Smoke alarm on every floor", type: "yesno", options: YESNO },
      { key: "co", label: "CO alarm by boiler, fire or stove", type: "yesno", options: YESNO },
      { key: "heat", label: "Heat alarm in the kitchen", type: "yesno", options: YESNO },
      { key: "blanket", label: "Fire blanket in the kitchen", type: "yesno", options: YESNO },
    ],
  },
  {
    key: "fra", section: "compliance", kind: "cert", files: "required", validMonths: 12, compliance: true, hostUsually: true,
    title: "Fire risk assessment", short: "Written down, and reviewed at least once a year",
    why: "Fire safety law treats short lets and holiday lets as businesses: the person running them must carry out a fire risk assessment and record it in full. Review it each year and after any change.",
    fields: [{ key: "by", label: "Carried out by", type: "text" }],
  },
  {
    key: "legionella", section: "compliance", kind: "cert", files: "optional", validMonths: 24, compliance: true,
    title: "Legionella risk assessment", short: "Water safety check, reviewed every couple of years",
    why: "Landlords must assess and control the risk of Legionella in the water system. There's no fixed renewal date, but reviewing it every two years, or when anything changes, is good practice.",
  },
  {
    key: "pat", section: "compliance", kind: "cert", files: "optional", validMonths: 12, compliance: false, canSkip: "No appliances supplied",
    title: "Portable appliance test (PAT)", short: "Recommended for kettles, toasters, lamps and the like",
    why: "Not required by law for most lets, but recommended, and often asked for by insurers when the home is let to guests.",
  },
  {
    key: "furniture", section: "compliance", kind: "form", files: "optional", compliance: true,
    title: "Furniture fire safety", short: "Sofas, mattresses and cushions carry fire labels",
    why: "Upholstered furniture supplied with a let must meet the furniture fire safety regulations. Look for the permanent label on sofas, mattresses and cushions.",
    fields: [{ key: "labels", label: "All upholstered furniture has fire labels", type: "yesno", options: YESNO }, { key: "notes", label: "Notes", type: "long", wide: true }],
  },
  {
    key: "insurance", section: "compliance", kind: "cert", files: "required", validMonths: 12, compliance: true,
    title: "Buildings insurance", short: "With cover for short-term or serviced lets",
    why: "Many standard landlord policies don't cover short lets. Check the policy allows serviced accommodation or holiday letting, and keep the schedule here.",
    fields: [{ key: "insurer", label: "Insurer", type: "text" }, { key: "policy", label: "Policy number", type: "text" }, { key: "short_lets", label: "Covers short-term lets", type: "yesno", options: YESNO }],
  },
  {
    key: "consent", section: "compliance", kind: "form", files: "optional", compliance: true,
    title: "Permission to short-let", short: "Mortgage lender, freeholder and landlord consent",
    why: "Mortgage lenders and freeholders often have to agree to short-term letting in writing, and many leases forbid it without consent. Getting it first avoids losing the property later.",
    fields: [
      { key: "mortgage", label: "Mortgage lender consent", type: "select", options: ["Given", "Not needed: no mortgage", "Asked, waiting", "Not asked yet"] },
      { key: "freeholder", label: "Freeholder / lease allows it", type: "select", options: ["Yes, in writing", "Not needed: freehold", "Asked, waiting", "Not checked"] },
      { key: "landlord", label: "Landlord's written consent", type: "select", options: ["In the agreement", "Separate letter", "Not yet"] },
    ],
  },
  {
    key: "licence", section: "compliance", kind: "cert", files: "optional", compliance: true, canSkip: "No licence or registration needed here",
    title: "Licence & local registration", short: "Short-let licence, registration or planning",
    why: "Rules depend on where the home is. Scotland requires a short-term let licence. In London, letting a whole home for more than 90 nights a year needs planning permission. Wales and England are bringing in registration for short lets, and some councils also run selective or HMO licensing.",
    fields: [
      { key: "nation", label: "Where is the property", type: "select", options: ["England (London)", "England (outside London)", "Scotland", "Wales", "Northern Ireland"] },
      { key: "type", label: "What applies", type: "select", options: ["Short-term let licence", "Registration number", "Planning permission", "Selective / HMO licence", "Nothing yet"] },
      { key: "number", label: "Licence or registration number", type: "text" },
    ],
  },

  /* ---------------- Access & keys ---------------- */
  {
    key: "access", section: "access", kind: "form", sensitive: true, title: "Door codes & keys", short: "How to get in, kept encrypted",
    fields: [
      { key: "building_code", label: "Building / street door code", type: "secret" },
      { key: "door_code", label: "Front door code or smart lock", type: "secret" },
      { key: "keysafe_where", label: "Key safe location", type: "text", placeholder: "Left of the front door, behind the plant" },
      { key: "keysafe_code", label: "Key safe code", type: "secret" },
      { key: "alarm_code", label: "Alarm code", type: "secret" },
      { key: "key_sets", label: "Sets of keys handed over", type: "number" },
      { key: "fobs", label: "Fobs, permits or cards", type: "text", placeholder: "2 fobs, 1 parking permit" },
      { key: "other_codes", label: "Other codes (bins, bike store, gate)", type: "secret", wide: true },
      { key: "notes", label: "Getting in: anything else", type: "long", wide: true, placeholder: "Concierge hours, tricky lock, which buzzer" },
    ],
  },
  {
    key: "wifi", section: "access", kind: "form", sensitive: true, title: "Wi-Fi", short: "Network name and password",
    fields: [
      { key: "network", label: "Network name", type: "text" },
      { key: "password", label: "Password", type: "secret" },
      { key: "router", label: "Where the router is", type: "text" },
    ],
  },

  /* ---------------- Bills & meters ---------------- */
  {
    // Online account logins are kept with the bills, so the whole item is encrypted like door codes.
    key: "utilities", section: "bills", kind: "form", sensitive: true, title: "Bill providers", short: "Who supplies each service, who pays and the online login, kept encrypted",
    rows: {
      rows: ["Electricity", "Gas", "Water", "Council tax / business rates", "Broadband", "TV licence"],
      fields: [
        { key: "supplier", label: "Supplier", type: "text" },
        { key: "account", label: "Account number", type: "text" },
        { key: "payer", label: "Who pays", type: "select", options: ["Host", "Landlord", "Included in rent", "Not applicable"] },
        { key: "login", label: "Login email or username", type: "text", placeholder: "bills@yourcompany.co.uk" },
        { key: "password", label: "Login password", type: "secret" },
      ],
    },
    why: "When the host takes over the bills, suppliers need the account numbers and a meter reading on the handover date. With the online login you can check bills and send readings without chasing anyone. Logins and passwords are stored encrypted, and only admins on your account can see them.",
  },
  {
    key: "meters", section: "bills", kind: "form", files: "optional", title: "Meter readings", short: "Readings on handover day, with a photo",
    rows: {
      rows: ["Electricity", "Gas", "Water"],
      fields: [
        { key: "reading", label: "Reading", type: "text" },
        { key: "serial", label: "Meter serial", type: "text" },
        { key: "where", label: "Where it is", type: "text" },
      ],
    },
    fields: [{ key: "date", label: "Date of readings", type: "date" }],
    why: "A dated photo of each meter settles any argument about who used what.",
  },
  {
    key: "locations", section: "bills", kind: "form", title: "Where things are", short: "Stopcock, fuse box, boiler and bin day",
    fields: [
      { key: "stopcock", label: "Water stopcock", type: "text" },
      { key: "fusebox", label: "Fuse box / consumer unit", type: "text" },
      { key: "gas_valve", label: "Gas shut-off", type: "text" },
      { key: "boiler", label: "Boiler make and model", type: "text" },
      { key: "heating", label: "How the heating and hot water work", type: "long", wide: true },
      { key: "bins", label: "Bins and collection day", type: "text", wide: true },
    ],
  },

  /* ---------------- Inventory & condition ---------------- */
  {
    key: "inventory", section: "inventory", kind: "files", files: "required", title: "Inventory", short: "The inventory report, or photos of each room",
    fields: [{ key: "date", label: "Inventory date", type: "date" }, { key: "by", label: "Prepared by", type: "text" }],
    why: "A dated inventory with photos protects both sides at the end of the agreement.",
  },
  {
    key: "condition", section: "inventory", kind: "form", files: "optional", title: "Condition at handover", short: "Anything worn, broken or due for repair",
    fields: [
      { key: "notes", label: "Known issues", type: "long", wide: true, placeholder: "Scratch on the dining table, slow shower drain…" },
      { key: "repairs", label: "Repairs the landlord will do", type: "long", wide: true },
    ],
  },
  {
    key: "manuals", section: "inventory", kind: "files", files: "optional", title: "Appliance manuals & warranties", short: "Oven, washer, boiler and the rest",
  },

  /* ---------------- Contacts ---------------- */
  {
    key: "contacts", section: "contacts", kind: "form", title: "Key contacts", short: "Landlord, agent, building and trades",
    rows: {
      rows: ["Landlord (emergencies)", "Managing agent", "Building / block manager", "Plumber", "Electrician", "Gas engineer"],
      fields: [
        { key: "name", label: "Name", type: "text" },
        { key: "phone", label: "Phone", type: "phone" },
        { key: "email", label: "Email", type: "email" },
      ],
    },
  },
];

export const ITEM = Object.fromEntries(ITEMS.map((i) => [i.key, i])) as Record<string, Item>;
export const ALL_KEYS = ITEMS.map((i) => i.key);

export type Source = "landlord" | "agent" | "self";
export const SOURCES: { key: Source; title: string; blurb: string }[] = [
  { key: "landlord", title: "A landlord", blurb: "They send the certificates, codes and bills" },
  { key: "agent", title: "A letting agent", blurb: "The agent sends what they hold for the landlord" },
  { key: "self", title: "My own property", blurb: "You fill it in yourself" },
];
/** What's asked for by default, by who it comes from. */
export const PRESETS: Record<Source, string[]> = {
  landlord: ALL_KEYS.filter((k) => !ITEM[k].hostUsually && k !== "manuals"),
  agent: ALL_KEYS.filter((k) => !ITEM[k].hostUsually && !["manuals", "wifi", "locations"].includes(k)),
  self: ALL_KEYS,
};

export type ItemStatus = "todo" | "submitted" | "approved" | "changes" | "skipped";
export const STATUS_TEXT: Record<ItemStatus, string> = {
  todo: "To do", submitted: "Ready to review", approved: "Approved", changes: "Changes asked", skipped: "Doesn't apply",
};

/** Expiry state of a certificate. `soon` = within 60 days. */
export type Expiry = "none" | "ok" | "soon" | "expired";
export function expiryOf(expires: string | null | undefined, today = new Date()): Expiry {
  if (!expires) return "none";
  const d = new Date(expires + "T00:00:00Z").getTime(), t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (d < t) return "expired";
  if (d - t <= 60 * 86400000) return "soon";
  return "ok";
}
export function addMonths(iso: string, months: number) {
  const d = new Date(iso + "T00:00:00Z");
  if (isNaN(d.getTime())) return "";
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  d.setUTCDate(d.getUTCDate() - 1); // a 12-month certificate issued 3 Dec runs to 2 Dec
  return d.toISOString().slice(0, 10);
}
