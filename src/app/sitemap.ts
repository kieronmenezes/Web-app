import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";
import { SOLUTIONS } from "@/lib/solutions";
import { AUDIENCES } from "@/lib/site-menu";
import { POSTS } from "@/lib/blog";

/** Every public marketing page, so search engines find them all. */
export default function sitemap(): MetadataRoute.Sitemap {
  const url = siteUrl();
  const now = new Date();
  return [
    { url: `${url}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${url}/signup`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    ...SOLUTIONS.filter((s) => s.live).map((s) => ({ url: `${url}/platform/${s.key}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${url}/blog`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${url}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    ...POSTS.map((p) => ({ url: `${url}/blog/${p.slug}`, lastModified: new Date(`${p.updated ?? p.published}T12:00:00Z`), changeFrequency: "monthly" as const, priority: 0.7 })),
    ...AUDIENCES.map((a) => ({ url: `${url}/solutions/${a.slug}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.7 })),
  ];
}
