import type { Metadata } from "next";
import HomePage from "./HomePage";
import { SITE_DESCRIPTION, SITE_TITLE, homeJsonLd, ldJson } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_TITLE, description: SITE_DESCRIPTION, url: "/" },
};

/** The marketing home page. The page itself is interactive (pricing calculator, demo booking), so it lives in HomePage. */
export default function Home() {
  return (<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(homeJsonLd()) }} />
    <HomePage />
  </>);
}
