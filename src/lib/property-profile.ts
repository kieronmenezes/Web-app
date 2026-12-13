/**
 * Everything a host can set up for one home, section by section (safe to use in the browser).
 * The settings page draws its forms from these lists, and the server checks what's saved against them.
 */

export type Option = { v: string; l: string; d?: string };
export type FieldType = "text" | "textarea" | "number" | "money" | "percent" | "select" | "toggle" | "time" | "checks" | "cleaner";
export type Field = {
  key: string; label: string; type: FieldType; help?: string; placeholder?: string;
  options?: Option[]; min?: number; max?: number; suffix?: string; maxLen?: number;
  /** Stored encrypted and never sent back in full (bank details, door codes). */
  secret?: boolean;
  /** Saved on the property itself rather than in its settings. */
  column?: "name" | "city" | "address";
};
export type Tab = { key: string; title: string; about: string; fields: Field[]; note?: string };
export type Section = { key: string; label: string; icon: string; about: string; tabs?: Tab[] };

const o = (...xs: string[]): Option[] => xs.map((x) => ({ v: x, l: x }));
const DAYS = o("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday");
const n = (key: string, label: string, help?: string, extra: Partial<Field> = {}): Field => ({ key, label, help, type: "number", min: 0, max: 999, ...extra });
const money = (key: string, label: string, help?: string): Field => ({ key, label, help, type: "money" });
const pct = (key: string, label: string, help?: string): Field => ({ key, label, help, type: "percent" });
const text = (key: string, label: string, help?: string, extra: Partial<Field> = {}): Field => ({ key, label, help, type: "text", ...extra });
const long = (key: string, label: string, help?: string, extra: Partial<Field> = {}): Field => ({ key, label, help, type: "textarea", ...extra });
const toggle = (key: string, label: string, help?: string): Field => ({ key, label, help, type: "toggle" });
const select = (key: string, label: string, options: Option[], help?: string): Field => ({ key, label, help, type: "select", options });
const time = (key: string, label: string, help?: string): Field => ({ key, label, help, type: "time" });

export const CANCEL_POLICIES: Option[] = [
  { v: "flexible", l: "Flexible", d: "Full refund if the guest cancels at least 24 hours before check-in." },
  { v: "moderate", l: "Moderate", d: "Full refund if the guest cancels at least 5 days before check-in. After that, the first night and 50% of the other unused nights are kept." },
  { v: "firm", l: "Firm", d: "Full refund up to 30 days before check-in, 50% refund up to 7 days before. Nothing after that." },
  { v: "strict", l: "Strict", d: "Full refund within 48 hours of booking if check-in is at least 14 days away, 50% refund up to 7 days before. Nothing after that." },
  { v: "nonrefundable", l: "Non-refundable", d: "No refund if the guest cancels. Usually paired with a lower price." },
];

export const SECTIONS: Section[] = [
  { key: "overview", label: "Overview", icon: "home", about: "Booking sites, calendar links, guest page and setup progress for this home." },
  { key: "details", label: "Details", icon: "note", about: "What guests see when they book.", tabs: [
    { key: "essentials", title: "Essentials", about: "The main details guests see when they book.", fields: [
      text("listing_title", "Listing title", "The headline guests see on booking sites and your direct booking page.", { maxLen: 120, placeholder: "e.g. Sleeps 5 | Award-winning apartment | Parking" }),
      long("summary", "Description", "Describe the home: the space, the feel and what's nearby.", { maxLen: 5000 }),
      select("place", "Guests have", o("Entire place", "Private room", "Shared room")),
      select("type", "Type of home", o("Entire home", "Apartment", "House", "Cottage", "Studio", "Townhouse", "Bungalow", "Cabin", "Villa", "Guest house", "Bed and breakfast", "Boat", "Private room", "Shared room", "Serviced apartment", "Other")),
      n("bedrooms", "Bedrooms"), n("beds", "Beds"), n("bathrooms", "Bathrooms", undefined, { max: 50 }),
      n("sleeps", "Sleeps", "The most guests who can stay."), n("size_sqm", "Size", undefined, { suffix: "m²", max: 100000 }),
      select("bathroom_type", "Bathroom", o("Private en-suite", "Private, outside the room", "Shared"), "For rooms let separately."),
      long("sleeping", "Sleeping arrangements", "Which beds are in which room, e.g. Bedroom 1: 1 double bed.", { maxLen: 1000 }),
      long("special", "What makes it special", "In your own words. TrustiHost AI uses it when it writes about the home.", { maxLen: 1000 }),
    ] },
    { key: "arrival", title: "Arrival", about: "How guests get in and settle in. The guest assistant uses this to answer questions.", fields: [
      time("checkin_from", "Check-in from"), time("checkin_until", "Latest check-in"), time("checkout_by", "Check-out by"),
      select("checkin_method", "How guests get in", o("Lockbox", "Smart lock", "Keypad", "Key collection", "Concierge or front desk", "I meet guests")),
      long("arrival_steps", "Arrival instructions", "Step by step, from the street to the front door. Don't put door or lockbox codes here: add those under Operations → Access, which only your team sees."),
      text("wifi_name", "Wi-Fi network name"), text("wifi_password", "Wi-Fi password"),
      long("parking", "Parking", "Where guests can park, and whether they need a permit."),
    ] },
    { key: "location", title: "Location", about: "Where the home is.", fields: [
      text("address", "Street address", undefined, { column: "address", maxLen: 200 }), text("city", "Town or city", undefined, { column: "city", maxLen: 80 }),
      text("postcode", "Postcode", undefined, { maxLen: 12 }), text("country", "Country", undefined, { maxLen: 60, placeholder: "United Kingdom" }),
      text("area", "Neighbourhood", "e.g. Brentford, Camden, Old Town", { maxLen: 80 }),
      long("neighbourhood", "About the neighbourhood", "What the area is like, and what's nearby.", { maxLen: 2000 }),
      long("getting_there", "Getting around", "Nearest station, bus routes and walking."),
      long("by_car", "Directions by car", undefined, { maxLen: 1500 }), long("by_air", "Directions from the airport", undefined, { maxLen: 1500 }), long("by_train", "Directions by train", undefined, { maxLen: 1500 }),
    ] },
    { key: "amenities", title: "Amenities", about: "Tick everything the home has.", fields: [
      { key: "list", label: "Amenities", type: "checks", options: o("Wi-Fi", "Dedicated workspace", "TV", "Streaming apps", "Kitchen", "Oven", "Hob", "Microwave", "Dishwasher", "Fridge", "Freezer", "Coffee machine", "Kettle", "Toaster", "Washing machine", "Tumble dryer", "Iron", "Hair dryer", "Heating", "Hot water", "Air conditioning", "Bed linen", "Towels", "Toiletries", "Cot", "High chair", "Free parking", "Paid parking", "EV charger", "Garden", "Balcony or terrace", "Patio", "Lift", "Gym", "Pool", "Indoor pool", "Outdoor pool", "Hot tub", "Bath", "BBQ", "Outdoor dining", "Fire pit", "Sofa bed", "Smoke alarm", "Carbon monoxide alarm", "Fire extinguisher", "First aid kit", "Step-free access") },
      text("extra", "Anything else", "Other amenities, separated by commas.", { maxLen: 300 }),
    ] },
    { key: "rules", title: "Rules", about: "House rules guests agree to.", fields: [
      select("pets", "Pets", o("Not allowed", "Allowed", "Ask first")), select("smoking", "Smoking", o("Not allowed", "Outside only", "Allowed")),
      select("parties", "Parties and events", o("Not allowed", "Small gatherings only", "Allowed")), select("children", "Children", o("Welcome", "Babies welcome, not older children", "Not suitable for under 12s", "Not suitable for children")),
      time("quiet_from", "Quiet hours from"), time("quiet_to", "Quiet hours until"),
      long("house_rules", "Other house rules"),
    ] },
  ] },
  { key: "pricing", label: "Pricing", icon: "pound", about: "Nightly rates, fees and taxes.", tabs: [
    { key: "base", title: "Base price", about: "The standard nightly rate for open dates that don't have their own price. Set prices for particular dates in Calendar.", fields: [
      money("nightly", "Nightly rate", "The price per night."), money("weekend", "Weekend rate", "For Friday and Saturday nights. Leave at 0 to use the nightly rate."),
      select("currency", "Currency", [{ v: "GBP", l: "£ Pound sterling" }, { v: "EUR", l: "€ Euro" }, { v: "USD", l: "$ US dollar" }]),
    ], note: "Booking sites only share dates with TrustiHost, so prices set here are used for direct bookings, Host Connect and your calendar. Keep each booking site's price in line by hand, or through Hostaway." },
    { key: "guests", title: "Extra guests", about: "Charge more when more people stay.", fields: [
      n("included", "Guests included in the price"), money("extra_fee", "Extra guest fee", "Per extra guest, per night."),
    ] },
    { key: "fees", title: "Fees", about: "One-off charges added to each booking.", fields: [
      money("cleaning", "Cleaning fee"), money("pet", "Pet fee"), money("linen", "Linen fee"),
      pct("management", "Management fee", "Added to the price of each stay for managing the home."),
      text("other_name", "Other fee name", undefined, { maxLen: 60, placeholder: "e.g. Early check-in" }), money("other", "Other fee amount"),
    ] },
    { key: "deposit", title: "Security deposit", about: "Money held in case of damage.", fields: [
      money("amount", "Deposit"), select("method", "How it's taken", o("Not taken", "Card hold", "Bank transfer", "Through the booking site")),
      n("refund_days", "Returned within", "Days after check-out.", { suffix: "days", max: 60 }),
    ] },
    { key: "taxes", title: "Taxes", about: "Taxes you charge on top of the price.", fields: [
      toggle("vat_registered", "VAT registered"), pct("vat", "VAT rate"), money("city_tax", "Tourist or city tax", "Per guest, per night."),
      long("tax_note", "Notes for your accountant", undefined, { maxLen: 1000 }),
    ] },
    { key: "markups", title: "Site markups", about: "Add a percentage to your price on each site so you earn the same after their fees.", fields: [
      pct("airbnb", "Airbnb"), pct("booking", "Booking.com"), pct("vrbo", "Vrbo"), pct("direct", "Direct bookings"),
    ] },
  ] },
  { key: "availability", label: "Availability", icon: "calendar", about: "When this home can be booked.", tabs: [
    { key: "general", title: "General", about: "The core rules for when this home can be booked.", fields: [
      n("min_stay", "Minimum stay", "The shortest stay guests can book. Set different minimums for particular dates in Calendar.", { suffix: "nights", min: 1, max: 365 }),
      n("max_stay", "Maximum stay", "The longest stay guests can book.", { suffix: "nights", min: 1, max: 1000 }),
      toggle("longer_requests", "Accept requests for longer stays", "Guests can ask to stay longer than your maximum. You approve or decline each one."),
    ] },
    { key: "booking_rules", title: "Booking rules", about: "Notice, gaps between stays and how far ahead guests can book.", fields: [
      select("notice", "Advance notice", o("Same day", "1 day", "2 days", "3 days", "7 days"), "How much notice you need before a guest arrives."),
      n("prep_days", "Nights blocked between stays", "For cleaning and repairs.", { suffix: "nights", max: 7 }),
      select("window", "How far ahead guests can book", o("1 month", "2 months", "3 months", "6 months", "9 months", "12 months", "24 months", "Any future date")),
      { key: "checkin_days", label: "Days guests can check in", type: "checks", options: DAYS, help: "Leave all unticked for any day." },
      { key: "checkout_days", label: "Days guests can check out", type: "checks", options: DAYS, help: "Leave all unticked for any day." },
    ] },
    { key: "instant", title: "Instant book", about: "Whether guests can book straight away or must ask first.", fields: [
      toggle("direct", "Instant book for direct bookings"),
      select("who", "Who can book instantly", o("Anyone", "Guests with verified ID", "Guests with good reviews")),
      long("request_note", "Message to guests who must ask first", undefined, { maxLen: 1000 }),
    ] },
  ] },
  { key: "calendar", label: "Calendar", icon: "calendar", about: "Bookings, blocked dates and prices for each night." },
  { key: "discounts", label: "Discounts", icon: "percent", about: "Lower prices for longer stays and timely bookings.", tabs: [
    { key: "discounts", title: "Discounts", about: "Lower prices for longer stays and timely bookings.", fields: [
      pct("weekly", "Weekly discount", "For stays of 7 nights or more."), pct("monthly", "Monthly discount", "For stays of 28 nights or more."),
      n("early_days", "Early bird: booked at least", undefined, { suffix: "days ahead", max: 365 }), pct("early", "Early bird discount"),
      n("last_days", "Last minute: booked within", undefined, { suffix: "days", max: 60 }), pct("last", "Last minute discount"),
      pct("returning", "Returning guest discount", "For guests who have stayed before and book direct."),
    ], note: "Discounts apply to direct bookings and Host Connect. Set the same discounts on each booking site so your prices match." },
  ] },
  { key: "knowledge", label: "Knowledge hub", icon: "book", about: "What the guest assistant knows about this home." },
  { key: "policies", label: "Booking policies", icon: "shield", about: "What happens when guests cancel.", tabs: [
    { key: "cancellation", title: "Cancellation policies", about: "Your policy for direct bookings and Host Connect, and a record of what you use on each booking site.", fields: [
      select("direct", "Direct bookings", CANCEL_POLICIES), select("long_stay", "Long stays (28 nights or more)", CANCEL_POLICIES),
      toggle("nonrefundable_option", "Offer a cheaper non-refundable rate", "On direct bookings."), pct("nonrefundable_discount", "Non-refundable discount"),
      select("airbnb", "On Airbnb", CANCEL_POLICIES), select("booking", "On Booking.com", CANCEL_POLICIES), select("vrbo", "On Vrbo", CANCEL_POLICIES),
    ], note: "Each booking site applies its own policy. Change those on the site itself; what you pick here is a record for you and your team." },
  ] },
  { key: "guest", label: "Guest experience", icon: "heart", about: "Messages and tips that make each stay easy.", tabs: [
    { key: "messages", title: "Messages", about: "Message templates for each stay. Copy them into your inbox or booking site when you need them.", fields: [
      long("confirmation", "Booking confirmed", "Sent when a booking is made.", { placeholder: "Hi {guest}, thanks for booking {home}! We'll send check-in details before you arrive." }),
      long("checkin", "Check-in details"), select("checkin_when", "Send check-in details", o("7 days before", "3 days before", "2 days before", "1 day before", "Morning of arrival")),
      long("during", "During the stay", "e.g. a message the morning after arrival."), long("checkout", "Check-out reminder"), long("review", "Review request"),
    ], note: "Use {guest}, {home}, {checkin} and {checkout} where you want names and dates." },
    { key: "guidebook", title: "Guidebook", about: "Local tips. The guest assistant uses these to answer questions.", fields: [
      long("welcome", "Welcome note"), long("eat", "Where to eat and drink"), long("do", "Things to do"),
      long("shops", "Shops and essentials", "Nearest supermarket, pharmacy and cash machine."), long("emergency", "In an emergency", "Nearest A&E, out-of-hours GP and your urgent contact number."),
    ] },
  ] },
  { key: "operations", label: "Operations", icon: "check", about: "Cleaning, access and upkeep. Only your team sees this.", tabs: [
    { key: "cleaning", title: "Cleaning", about: "How turnovers run at this home.", fields: [
      { key: "usual_cleaner", label: "Usual cleaner", type: "cleaner", help: "New cleans from bookings go to them automatically, and they get a notification. Leave empty to choose each time." },
      n("clean_minutes", "Usual cleaning time", undefined, { suffix: "minutes", max: 1440 }), money("clean_pay", "Paid to the cleaner per clean"),
      select("linen", "Linen", o("Our own linen", "Linen hire service", "Guests bring their own")),
      long("supplies", "Where supplies are kept"), long("cleaner_notes", "Notes for cleaners"),
    ] },
    { key: "access", title: "Access", about: "Keys and codes for your team. Never shown to guests or the guest assistant.", fields: [
      text("key_location", "Where the keys are"), text("lockbox", "Lockbox or keypad code", "Stored encrypted.", { secret: true, maxLen: 40 }),
      text("alarm", "Alarm code", "Stored encrypted.", { secret: true, maxLen: 40 }), long("building", "Building access", "Gates, fobs, concierge or parking barrier."),
    ] },
    { key: "upkeep", title: "Upkeep", about: "Useful details when something breaks. The guest assistant can use these to guide guests.", fields: [
      text("fuse_box", "Fuse box"), text("stopcock", "Stopcock"), text("boiler", "Boiler make and model"),
      select("bin_day", "Bin day", DAYS), long("bins", "Bins and recycling"),
      text("plumber", "Plumber"), text("electrician", "Electrician"), text("handyman", "Handyman"),
    ] },
  ] },
  { key: "direct", label: "Direct bookings", icon: "send", about: "Take bookings straight from guests, without booking site fees.", tabs: [
    { key: "site", title: "Direct bookings", about: "Whether you take direct bookings for this home.", fields: [
      toggle("enabled", "Take direct bookings for this home", "Direct bookings and Host Connect stays use the prices, rules and policies you set here."),
      text("contact", "Where guests book", "e.g. your website, phone number or email.", { maxLen: 200 }),
    ] },
    { key: "payments", title: "Payments", about: "Where guests pay, and when.", fields: [
      text("account_name", "Account name", undefined, { maxLen: 80 }), text("bank", "Bank", undefined, { maxLen: 60 }),
      text("sort_code", "Sort code", undefined, { maxLen: 8, placeholder: "00-00-00" }), text("account_number", "Account number", "Stored encrypted.", { secret: true, maxLen: 12 }),
      pct("deposit_pct", "Deposit to secure a booking"), n("balance_days", "Balance due", "Days before check-in.", { suffix: "days", max: 120 }),
      long("terms", "Payment terms"),
    ] },
  ] },
];

export const ALL_TABS = SECTIONS.flatMap((s) => s.tabs ?? []);
export const tabByKey = (k: string) => ALL_TABS.find((t) => t.key === k);

export const TOPICS = ["Arrival and access", "Wi-Fi and TV", "Heating and hot water", "Kitchen and appliances", "Bins and recycling", "Parking and transport", "House rules", "Local area", "Safety and emergencies", "Other"];
export type Knowledge = { id: string; topic: string; title: string; body: string };

// Each tab's values sit under its key; the Knowledge hub list sits under "knowledge".
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ProfileData = { knowledge?: Knowledge[]; [tab: string]: any };
