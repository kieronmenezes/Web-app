/**
 * The Add property / Add room walkthrough: what it asks and how the answers read as plain facts for TrustiHost AI
 * (safe to use in the browser and on the server).
 */

export type Kind = "property" | "room";
export const BED_TYPES = ["Single", "Double", "King", "Super king", "Bunk bed", "Cot"] as const;
export type BedType = (typeof BED_TYPES)[number];

export type WizardData = {
  kind: Kind;
  special: string;
  place: "Entire place" | "Private room" | "Shared room";
  type: string;
  building: string;
  address: { line1: string; line2: string; city: string; postcode: string; country: string };
  pin: { lat: number; lng: number } | null;
  area: string;
  neighbourhood: string; getting_around: string; by_car: string; by_air: string; by_train: string;
  guests: number; bedrooms: number; beds: number; bathrooms: number; bathroom_type: string;
  layout: Partial<Record<BedType, number>>[];
  sofa_bed: boolean;
  amenities: string[]; standout: string[]; safety: string[];
  name: string; summary: string;
  min_stay: number; max_stay: number; window: string; approve: "manual" | "auto";
  allow: { children: boolean; infants: boolean; pets: boolean; smoking: boolean; events: boolean };
  quiet_from: string; quiet_to: string; rules: string;
  currency: "GBP" | "EUR" | "USD"; nightly: number | null; weekend: number | null; cleaning: number | null; management: number | null;
};

export const blank = (kind: Kind, building = ""): WizardData => ({
  kind, special: "", place: kind === "room" ? "Private room" : "Entire place", type: kind === "room" ? "Private room" : "", building,
  address: { line1: "", line2: "", city: "", postcode: "", country: "United Kingdom" }, pin: null, area: "",
  neighbourhood: "", getting_around: "", by_car: "", by_air: "", by_train: "",
  guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, bathroom_type: kind === "room" ? "Private en-suite" : "",
  layout: [{ Double: 1 }], sofa_bed: false, amenities: [], standout: [], safety: [],
  name: "", summary: "", min_stay: 2, max_stay: 28, window: "6 months", approve: "manual",
  allow: { children: true, infants: true, pets: false, smoking: false, events: false },
  quiet_from: "22:00", quiet_to: "07:00", rules: "",
  currency: "GBP", nightly: null, weekend: null, cleaning: null, management: null,
});

export const PROPERTY_TYPES = ["Apartment", "House", "Cottage", "Townhouse", "Bungalow", "Studio", "Cabin", "Villa", "Serviced apartment", "Guest house", "Bed and breakfast", "Boat", "Other"];
// Labels shown in the walkthrough → the matching item in the home's Amenities list.
export const EVERYDAY: [string, string][] = [["Wi-Fi", "Wi-Fi"], ["TV", "TV"], ["Air conditioning", "Air conditioning"], ["Kitchen", "Kitchen"], ["Washing machine", "Washing machine"], ["Tumble dryer", "Tumble dryer"], ["Hair dryer", "Hair dryer"], ["Hot water", "Hot water"], ["Heating", "Heating"], ["Iron", "Iron"], ["Free parking", "Free parking"], ["Paid parking", "Paid parking"], ["EV charger", "EV charger"], ["Workspace for a laptop", "Dedicated workspace"], ["Bed linen and towels", "Bed linen"]];
export const STANDOUT: [string, string][] = [["Indoor pool", "Indoor pool"], ["Outdoor pool", "Outdoor pool"], ["Hot tub", "Hot tub"], ["Bath", "Bath"], ["Garden", "Garden"], ["Patio", "Patio"], ["Balcony or terrace", "Balcony or terrace"], ["BBQ", "BBQ"], ["Outdoor dining", "Outdoor dining"], ["Fire pit", "Fire pit"], ["Gym", "Gym"], ["Lift", "Lift"]];
export const SAFETY: [string, string][] = [["Smoke alarm", "Smoke alarm"], ["Carbon monoxide alarm", "Carbon monoxide alarm"], ["Fire extinguisher", "Fire extinguisher"], ["First aid kit", "First aid kit"]];
export const WINDOWS = ["1 month", "2 months", "3 months", "6 months", "12 months"];

const list = (xs: string[]) => xs.join(", ");
export const bedsLine = (d: WizardData) => d.layout.map((r, i) => {
  const beds = Object.entries(r).filter(([, n]) => (n ?? 0) > 0).map(([t, n]) => `${n} ${t.toLowerCase()}${n! > 1 ? " beds" : " bed"}`);
  return `${d.kind === "room" ? "The room" : `Bedroom ${i + 1}`}: ${beds.join(", ") || "no beds set"}`;
}).join("; ") + (d.sofa_bed ? `; ${d.kind === "room" ? "plus a sofa bed" : "Living room: sofa bed"}` : "");

/** Everything known so far, as plain facts for the AI. Never includes codes or anything private. */
export function factsOf(d: WizardData): string {
  const loc = [d.address.line1, d.area, d.address.city, d.address.postcode].filter(Boolean).join(", ");
  const yes = (b: boolean) => (b ? "allowed" : "not allowed");
  return [
    d.kind === "room" ? `A private room let on its own${d.building ? ` in ${d.building}` : ""}.` : `${d.place}: ${d.type || "home"}.`,
    loc && `Location: ${loc}.`,
    d.special && `What the host says makes it special: ${d.special}`,
    `Sleeps ${d.guests}. ${d.kind === "room" ? `Bathroom: ${d.bathroom_type || "not given"}.` : `${d.bedrooms} bedroom${d.bedrooms === 1 ? "" : "s"}, ${d.beds} bed${d.beds === 1 ? "" : "s"}, ${d.bathrooms} bathroom${d.bathrooms === 1 ? "" : "s"}.`}`,
    `Beds: ${bedsLine(d)}.`,
    d.amenities.length && `Amenities: ${list(d.amenities)}.`,
    d.standout.length && `Stand-out features: ${list(d.standout)}.`,
    d.neighbourhood && `Neighbourhood: ${d.neighbourhood}`,
    d.getting_around && `Getting around: ${d.getting_around}`,
    d.name && `Listing name: ${d.name}.`,
    `Children ${yes(d.allow.children)}, babies ${yes(d.allow.infants)}, pets ${yes(d.allow.pets)}, smoking ${yes(d.allow.smoking)}, parties and events ${yes(d.allow.events)}.`,
    d.quiet_from && d.quiet_to && `Quiet hours: ${d.quiet_from} to ${d.quiet_to}.`,
  ].filter(Boolean).join("\n");
}
