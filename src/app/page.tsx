import type { Metadata } from "next";
import HomePage from "./HomePage";
import { HOME_FAQ, SITE_DESCRIPTION, SITE_TITLE, faqLd, homeJsonLd, ldJson } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: SITE_TITLE, description: SITE_DESCRIPTION, url: "/" },
};

/** The marketing home page. The page itself is interactive (pricing calculator, demo booking), so it lives in HomePage. */
export default function Home() {
  return (<>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson([...homeJsonLd(), faqLd(HOME_FAQ)]) }} />
    <HomePage />
  </>);
}
