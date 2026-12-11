import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";
import { SOLUTIONS } from "@/lib/solutions";
import { AUDIENCES } from "@/lib/site-menu";

/** Every public marketing page, so search engines find them all. */
export default function sitemap(): MetadataRoute.Sitemap {
  const url = siteUrl();
  const now = new Date();
  return [
    { url: `${url}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${url}/signup`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    ...SOLUTIONS.map((s) => ({ url: `${url}/platform/${s.key}`, lastModified: now, changeFrequency: "monthly" as const, priority: s.live ? 0.8 : 0.5 })),
    ...AUDIENCES.map((a) => ({ url: `${url}/solutions/${a.slug}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.7 })),
  ];
}
