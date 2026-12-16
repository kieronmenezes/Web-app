# Guesty
Last checked: 2026-12-16

> **How this was checked.** On 2026-12-16 guesty.com and hostaway.com could not be opened directly from the research session (blocked by network settings). Every fact below comes from web search results for the linked page on that date, and was not read on the live page. "Vendor" means Guesty's own site, help centre or API docs. "Third party" means a review site, blog or competitor, and is labelled as such. Re-check figures on the live page before putting them in customer-facing copy.

## Snapshot
- Guesty sells property management software in tiers by portfolio size:
  - **Guesty Lite** for hosts with 1–3 listings ([guesty.com/guestylite](https://www.guesty.com/guestylite/), [Guesty blog](https://www.guesty.com/blog/guesty-the-pms-for-any-portfolio-size/), vendor, checked 2026-12-16).
  - **Pro** for 4–199 listings.
  - **Enterprise** for 200+ listings ([guesty.com/pricing](https://guesty.com/pricing), vendor, checked 2026-12-16).
- Size: Guesty says it runs 500,000+ properties across 100+ countries, in its September 2026 press release on acquiring the French PMS Smily ([guesty.com press](https://www.guesty.com/press/guesty-acquires-smily-deepening-its-investment-in-frances-booming-short-term-rental-market/), vendor, checked 2026-12-16). LinkedIn lists 501–1,000 employees ([linkedin.com](https://linkedin.com/company/guesty), checked 2026-12-16).
- UK presence: a London-based customer success role was advertised ([welcometothejungle.com](https://app.welcometothejungle.com/jobs/mti95CNn/company), third party, checked 2026-12-16). Guesty publishes a case study with London operator StayinLondon ([guesty.com](https://www.guesty.com/case-studies/guesty-stayin-london-case-study), vendor, checked 2026-12-16). No UK office address was confirmed.

## Pricing (as published on 2026-12-16)
- **Guesty Lite (1–3 listings), from Guesty's pricing pages** ([guesty.com/guestylite](https://www.guesty.com/guestylite/), [guesty.com/pricing](https://guesty.com/pricing), vendor, checked 2026-12-16; the split also appears at [igms.com](https://www.igms.com/go/guesty-pricing/), competitor):
  - From $9 a listing a month, which includes PriceOptimizer plus 1% of reservation revenue.
  - Without PriceOptimizer: $20 a listing a month billed annually, or $29 billed monthly.
  - 14-day free trial.
- **Lite billing** ([help-lite.guesty.com](https://help-lite.guesty.com/hc/en-gb/articles/26163270264605-How-are-Guesty-Lite-fees-calculated), vendor, checked 2026-12-16):
  - The fee is active listings × the per-listing fee.
  - Annual plans are charged upfront for the year.
  - Listings added mid-term are prorated.
  - Subscriptions show in USD by default, and Guesty does not cover currency-conversion costs.
- Older third-party figures for Lite ($27 annual and $39 monthly a listing) appear on [Capterra](https://capterra.com/p/159377/Guesty/pricing/) (checked 2026-12-16). They are likely out of date.
- **Pro (4–199 listings): quote only.** It is priced by listing count and the add-ons chosen, and Guesty says annual billing costs less ([guesty.com/pricing](https://guesty.com/pricing), vendor, checked 2026-12-16). Capterra lists 1:1 guided onboarding as part of Pro ([capterra.com](https://capterra.com/p/159377/Guesty/pricing/), third party, checked 2026-12-16).
- **Third-party Pro estimates (not published by Guesty):** about $40–$72 a listing a month plus about 1% a reservation ([enterprisedna.co](https://enterprisedna.co/omni/instead-of/guesty/pricing), [roommaster.com](https://www.roommaster.com/blog/guesty-pricing), third party, checked 2026-12-16).
- **Onboarding fee for Pro:** Guesty publishes no amount. Third-party figures conflict, so none is quoted here.
- **Contract:** annual contracts are described as standard for Pro and Enterprise. A customer who leaves after three months may still owe the rest of the year ([awning.com](https://www.awning.com/post/guesty-review), third party, checked 2026-12-16). Guesty publishes no terms on this.
- **Add-ons priced separately** include Guesty Damage Protection (named as an add-on on Guesty's site in search results on 2026-12-16; the exact page and price were not identified).

**What this means for a 3–30 unit UK SA operator:** above 3 listings, Lite no longer fits, so these operators land on Pro, which is priced by quote with an annual term reported as standard.

## What it does that we don't
- **Many more channels.** Guesty claims 60–70+ channels, and names Booking.com, Vrbo, Expedia, Airbnb, Hopper, Agoda, Google, Homes & Villas by Marriott, Tripadvisor and Mister B&B ([guesty.com/features/channel-management](https://www.guesty.com/features/channel-management/), [guesty.com/channel-manager](https://www.guesty.com/channel-manager/), vendor, checked 2026-12-16). TrustiHost connects Airbnb, Booking.com, Vrbo and Plum Guide directly, and other sites by iCal only (TrustiHost code, `src/lib/repull.ts`, `src/lib/channels-client.ts`, checked 2026-12-16).
- **Smart-lock management.** Guesty LocksManager supports 40+ lock brands and creates access codes for each reservation automatically (Guesty's own site, seen in search results on 2026-12-16; the exact page was not identified, so find it on [guesty.com](https://www.guesty.com/) before quoting). No smart-lock integration was found in TrustiHost's code. TrustiHost only records the check-in method and door code as text.
- **Owners Portal** listed among Guesty's features (same caveat as LocksManager). TrustiHost has landlord statements on Complete only (`src/lib/plans.ts`).
- **Open API and marketplace.** Guesty's public Open API includes CSV export endpoints ([open-api-docs.guesty.com](https://open-api-docs.guesty.com/docs/quick-start-guide), vendor, checked 2026-12-16), and its marketplace covers pricing, locks, cleaning and accounting tools ([capterra.com](https://capterra.com/p/159377/Guesty/), third party, checked 2026-12-16).
- **Guesty Damage Protection**, sold as an add-on (same caveat as LocksManager).
- Sales should not claim parity on channels, smart locks, integrations or enterprise scale.

## What we do that it doesn't, or charges extra for
Because Guesty's pages could only be seen through search results on 2026-12-16, this list is limited to points Guesty's own pages or help centre support.
- **One published price at every size.** Guesty publishes a price only for Lite (1–3 listings). Pro (4–199) is by quote ([guesty.com/pricing](https://guesty.com/pricing), checked 2026-12-16). TrustiHost publishes Starter £15, Pro £30 and Complete £55 a listing a month for up to 200 listings by self-serve (`src/lib/plans.ts`, `SELF_SERVE_MAX`, checked 2026-12-16).
- **Pricing in pounds.** Guesty Lite bills in USD by default and does not cover conversion costs ([help-lite.guesty.com](https://help-lite.guesty.com/hc/en-gb/articles/26163270264605-How-are-Guesty-Lite-fees-calculated), checked 2026-12-16). TrustiHost prices are in GBP (`src/lib/plans.ts`).
- **Monthly billing with no setup fee.** TrustiHost bills monthly, with annual as an option (two months free, `ANNUAL_MONTHS_PAID`), and charges no setup fee (`src/lib/plans.ts`, checked 2026-12-16). Guesty publishes no Pro term; a third party says annual terms are standard ([awning.com](https://www.awning.com/post/guesty-review), checked 2026-12-16).
- **No trial on TrustiHost.** Payment is taken at sign-up (`src/lib/billing.ts`), so don't compare trials. Guesty Lite offers 14 days ([guesty.com/guestylite](https://www.guesty.com/guestylite/), checked 2026-12-16).
- **No revenue share on the entry price.** Guesty Lite's $9 rate includes 1% of reservation revenue ([guesty.com/guestylite](https://www.guesty.com/guestylite/), checked 2026-12-16). TrustiHost takes no percentage of bookings, and its direct bookings go to the host's own Stripe account (`src/lib/site-booking.ts`, checked 2026-12-16).

## What its customers complain about
Where the date was visible in search results it is given. Otherwise open the link and note the review date before quoting a theme.
- **Price rises.** A Capterra reviewer reports a notice of a fee increase of nearly 200% ([capterra.com reviews](https://www.capterra.com/p/159377/Guesty/reviews/?page=3), checked 2026-12-16; review date not captured). Capterra's summary says some reviewers find pricing expensive and unclear, with add-ons raising the total ([capterra.com](https://capterra.com/p/159377/Guesty/), checked 2026-12-16).
- **Annual lock-in.** A third-party review warns that Pro and Enterprise customers may owe the rest of an annual commitment if they leave early ([awning.com](https://www.awning.com/post/guesty-review), checked 2026-12-16).
- **Support quality is mixed.** A Capterra reviewer in April 2026 rated support very poorly ([capterra.com reviews](https://www.capterra.com/p/159377/Guesty/reviews/?page=3), checked 2026-12-16). On Guesty Lite, a Software Advice reviewer says support is email only, with no live agent ([softwareadvice.com](https://www.softwareadvice.com/hotel-management/guesty-for-hosts-profile/), checked 2026-12-16; review date not captured). A 2024 GetApp UK review also cites poor support ([getapp.co.uk](https://www.getapp.co.uk/reviews/111047/your-porter-app), checked 2026-12-16).
- **Calendar sync errors on Lite.** A March 2026 Capterra review of Guesty Lite reports repeated double bookings ([capterra.com Lite reviews](https://www.capterra.com/p/169863/Your-Porter-App/reviews/), checked 2026-12-16). GetApp notes occasional calendar and messaging sync glitches ([getapp.com](https://www.getapp.com/real-estate-property-software/a/your-porter-app/), checked 2026-12-16).
- Balance: ratings are high overall. Software Advice shows Guesty Lite at 4.7 from 547 reviews ([softwareadvice.com](https://www.softwareadvice.com/hotel-management/guesty-for-hosts-profile/), checked 2026-12-16). Use these as themes, not as a verdict.
- No UK-specific or SA-specific complaint set was found on 2026-12-16.

## Switching
- **Contract:** reported as annual for Pro and Enterprise ([awning.com](https://www.awning.com/post/guesty-review), third party, checked 2026-12-16). Ask the prospect for their renewal date. No published Guesty notice period was found.
- **Data export:**
  - The reservations report can be exported as CSV if the user has export permission. Owner stays are exported separately ([help.guesty.com](https://help.guesty.com/hc/en-gb/articles/9370076145437-Setting-up-a-reservations-report), vendor, checked 2026-12-16).
  - The Open API has listings and reservations CSV endpoints, with reservations capped at 500 a request ([open-api-docs.guesty.com](https://open-api-docs.guesty.com/reference/post_reservations-csv), vendor, checked 2026-12-16).
  - No Guesty article on iCal export or leaving Guesty was found.
- **How TrustiHost helps** (TrustiHost code, checked 2026-12-16): connect Airbnb, Booking.com, Vrbo and Plum Guide directly, and listings, reservations, photos and messages come across (`src/lib/repull.ts`). Other sites can be linked by iCal (`src/lib/channels.ts`). Free trial: 30 days. There is no Guesty-specific importer.

## Signals that a business uses it
Verification method: found in Guesty's public help-centre articles through web search on 2026-12-16. Not yet seen in a live operator's page source. Confirm on the prospect's site before recording `confirmed`.
- **Booking engine on `<name>.guestybookings.com`.** This is the default address of a Guesty Booking Engine ([Creating a Guesty Booking Engine](https://help.guesty.com/hc/en-gb/articles/17271365860381-Creating-a-Guesty-Booking-Engine), [Changing the URL](https://help.guesty.com/hc/en-gb/articles/9365856938781-Changing-the-URL-of-your-Guesty-Booking-Engine), checked 2026-12-16).
- **Custom booking subdomain that is a CNAME to a guestybookings.com address** ([Connecting domains](https://help.guesty.com/hc/en-gb/articles/9363657381277-Connecting-and-configuring-domains-and-subdomains-for-your-Guesty-Booking-Engine), checked 2026-12-16). Check with a DNS lookup such as `dig CNAME book.example.co.uk`. Guesty suggests a separate "bookings" address when a business uses both Guesty Websites and the Booking Engine ([help.guesty.com](https://help.guesty.com/hc/en-gb/articles/9931604149533-Understanding-how-Guesty-Websites-work-with-the-Guesty-Booking-Engine), checked 2026-12-16).
- **Search widget on the operator's own site.** It is a container div plus a JavaScript file loaded from a Guesty-hosted S3 bucket, with the booking-engine URL passed in its settings ([Embedding the widget](https://help.guesty.com/hc/en-gb/articles/9365858646429), checked 2026-12-16). In page source, look for `guestybookings.com` in the script settings.
- **Guesty Lite booking website widget**, documented separately ([help-lite.guesty.com](https://help-lite.guesty.com/hc/en-gb/articles/24925238847261), checked 2026-12-16).
- Guesty case studies name customers ([StayinLondon](https://www.guesty.com/case-studies/guesty-stayin-london-case-study), checked 2026-12-16). Mark these `likely` until confirmed.

## Fair one-line comparison
"As checked on 16 December 2026, Guesty Lite is designed for 1 to 3 listings and Guesty Pro (4 to 199 listings) is priced by quote, while TrustiHost publishes one price per listing in pounds (Starter £15, Pro £30, Complete £55 a month) for any portfolio up to 200 listings, with no setup fee and monthly billing."
