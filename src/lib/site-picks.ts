import type { SiteCard } from "./booking-site";
import { money } from "./booking-site";
import type { Card } from "@/app/stay/Cards";

/** Amenities worth showing on a listing card, most useful first. */
const TAGS = ["Kitchen", "Air conditioning", "Pets allowed", "Washing machine", "Free parking", "Hot tub", "Pool", "Gym", "Dedicated workspace", "Wi-Fi"];
/** Amenities guests can filter by on the home page, when at least one home has them. */
const FILTERS = ["Air conditioning", "Gym", "Hot tub", "Pets allowed", "Pool", "Free parking", "Washing machine", "Dedicated workspace"];

export const tagsOf = (c: SiteCard) => TAGS.filter((t) => c.amenities.includes(t)).slice(0, 3);
export const filtersFor = (cards: SiteCard[]) => FILTERS.filter((f) => cards.some((c) => c.amenities.includes(f))).slice(0, 4);
export const toCard = (c: SiteCard, note?: string | null): Card => ({
  slug: c.slug, title: c.title, city: c.city, sleeps: c.sleeps, bedrooms: c.bedrooms, bathrooms: c.bathrooms, photos: c.photos, tags: tagsOf(c),
  price: c.nightly !== null ? money(c.nightly, c.currency) : null, note: note ?? null,
});
