# Samuel Leeds community: where SA operators gather, what they need, and a partnership pitch

**DRAFT for a person to review. Nothing here has been posted, sent or joined.** Written by the community scout on 2026-12-16 for the `/lead-gen` run.

How the research was done: web search only. Direct page fetches were blocked in this session for samuelleeds.com, property-investors.co.uk, en.wikipedia.org, trustpilot.com, reddit.com and casawarrior.gav.media, so every fact below comes from search-result summaries of those pages, checked 2026-12-16. **Before anything is sent or published, a person should open each linked page and confirm it.** No personal data about individual hosts was collected. Only themes and public URLs are recorded.

Prices for TrustiHost come from `src/lib/plans.ts` (Dec 2026): Starter £15, Pro £30, Complete £55 per listing per month, 30-day free trial (`TRIAL_DAYS`), yearly billing = pay 10 months get 12 (`ANNUAL_MONTHS_PAID`), duplicates £5, no base or setup fee.

---

## 0. What already exists on trustihost.com (so we don't duplicate it)

- Solutions pages (`src/lib/site-menu.tsx`): small-hosts, property-managers, enterprise, first-software, switching, onboarding, holiday-lets, bed-and-breakfast, outdoor-stays, city-apartments, aparthotels. **There is no rent-to-SA or serviced-accommodation-operator page.**
- Blog (`src/lib/blog.ts`): why we started, what is a channel manager, avoiding double bookings, cleaning checklist, Hospitable vs Hostaway vs TrustiHost pricing, letting room by room, landlord statements. **No switching guide for Hostaway, Smoobu or Lodgify, and nothing written for SA operators specifically.**
- Tracking is ready: the demo form's "How did you hear about us?" has "Samuel Leeds training or community" and "Samuel Leeds event" (`src/lib/heard-from.ts`), these file leads under the community (`src/lib/leads.ts:206`), and the Owner Portal shows "From the Samuel Leeds community · N won" (`src/app/owner/Leads.tsx:152`). Stripe checkout already accepts promotion codes (`src/lib/billing.ts:291`, `allow_promotion_codes: true`), so a student code is technically possible without new code.
- No competitor profiles exist yet: `docs/sales/competitors/` holds only a README. Every competitor fact below is a lead for the `competitor-analyst` to verify. Don't publish it as a claim until it's in a profile.

**Fix before any comparison work:** the published post `hospitable-vs-hostaway-pricing-uk` (blog.ts, around lines 210–244) still quotes TrustiHost at £12 / £20 / £32 with rooms at £8 / £12 / £15. `plans.ts` now says £15 / £30 / £55, with rooms at £15 / £30 / £35 from 15 Dec 2026. Its worked examples (£100 for 5 homes, £92 for a 6-room house) are now wrong. Under the playbook's comparative-claims rule this should be corrected before we point anyone at it.

---

## 1. Where they gather

### Samuel Leeds' own channels (start here)

| Place | Rough size | Promotion rules / are vendors welcome? | Source (checked 2026-12-16) |
|---|---|---|---|
| Samuel Leeds YouTube channel (property education; frequent SA and rent-to-SA "Winners Wednesday" student stories) | About 510k (vidIQ, Jun 2025) to 641k subscribers (Nexlev); 2.3k–3.9k videos | YouTube comments: no published channel rules found. Promotional comments are likely to be removed or look spammy. Answer the question only and leave out links. Note that the channel has warned about accounts impersonating him in comments, so a vendor reply must clearly be a company, never look like his team. | [Nexlev](https://www.nexlev.io/youtube-stats/@samuelleeds), [vidIQ](https://vidiq.com/youtube-stats/channel/UCS6SES6btXx2tVFzWy4oToA), [WFTV](https://www.wftv.com/news/local/samuel-leeds-builds-youtube-success-through-property-investment-education/O6QXTVLAXNFGBLNMWZ6OID4LYA/) |
| The Samuel Leeds Podcast (Audioboom, Audible). Many episodes about SA portfolios, e.g. "He Built a £38M Serviced Accommodation Portfolio…" (#323) | Not published | Interview format with his students. Not a vendor channel. Only relevant if a partnership is agreed. | [Audioboom #323](https://audioboom.com/posts/8736313), [Audible](https://www.audible.com.au/podcast/The-Samuel-Leeds-Podcast/episodes/B0DDQB2RJ7) |
| His "Property Facebook Group", promoted in episode notes as the place to ask property questions | Size not visible to us | **Rules not checked: read the group rules before any post.** Most such groups ban vendor promotion. Plan on answering questions only, with disclosure. | Linked from episode descriptions, e.g. [Audioboom](https://audioboom.com/posts/8769922) (group: facebook.com/groups/778613042238071) |
| Academy community: masterminds, "Inner Circle" local meetups, Sunday socials, live 2-day "Building Wealth With Property" | Not published | Paid-member spaces. **Not for us to join or prospect in.** Only usable through a partnership (a stand or talk). | [Inner Circle: Peterborough](https://www.samuelleeds.com/checkouts/the-inner-circle-peterborough/), [Hull](https://www.samuelleeds.com/checkouts/the-inner-circle-hull/), [Organiser page](https://www.samuelleeds.com/organiser/samuel-leeds/), [Building Wealth With Property](https://www.samuelleeds.com/checkouts/building-wealth-with-property/) |

### Wider UK SA and short-let communities

| Place | Rough size | Promotion rules / vendors | Source |
|---|---|---|---|
| Serviced Accommodation Secrets Podcast + its Facebook group and WhatsApp community (recently handed to a new operator host) | Not published | Group rules unknown: check before posting. Podcast guest slots are a realistic pitch: "running 5 units without 5 tools". | [Apple Podcasts](https://podcasts.apple.com/us/podcast/serviced-accommodation-secrets-podcast/id1441679780), group facebook.com/groups/2113059038913629 |
| The Serviced Accommodation Property Podcast (start, systemise, scale) | Not published | Interview show. Pitch a guest topic, not an ad. | [Apple Podcasts](https://podcasts.apple.com/podcast/id1436005279) |
| The Secret Serviced Podcast (UK SA operators) | Not published | Same approach as above. | [Acast](https://shows.acast.com/secret-serviced-podcast) |
| Hosts @ Home (SA and holiday-let operator podcast) | Not published | Same approach as above. | [Apple Podcasts](https://podcasts.apple.com/us/podcast/hosts-home-airbnb-serviced-accommodation/id1713384894) |
| UK Short Term Accommodation Association (STAA): runs the Short Stay Summit and The Associate newsletter | Membership open to hosts (reported £10/month), managers, OTAs and **companies serving the sector** | **Vendors are welcome as members.** The Summit and newsletter are legitimate paid routes. | [Lodgify encyclopedia](https://encyclopedia.lodgify.com/uk-short-term-accommodation-association), [Tourism Alliance](https://tourismalliance.com/members/short-term-accommodation-association-staa), [The Associate, Summer 25](https://issuu.com/ukstaa/docs/the_associate_summer_25), [Shorttermrentalz](https://shorttermrentalz.com/news/uk-staa-affiliate-members/) |
| PASC UK (Professional Association of Self-Caterers, England and Wales) | Buying club with almost 1,500 members taking discounts | **Has a buying club with supplier discounts.** A member offer is the natural route in. | [pascuk.co.uk](https://www.pascuk.co.uk/) |
| Property118 and MoneySavingExpert forums (landlord and property threads, including threads about Samuel Leeds) | Large | Forum rules generally ban advertising. Answer-only, with disclosure. **Avoid the threads about Samuel Leeds himself.** | [Property118](https://www.property118.com/soldier-on-property-training-course-committed-suicide/), [MSE](https://forums.moneysavingexpert.com/discussion/6235703/samuel-leeds-property-investor/p2) |
| Reddit (r/airbnb_hosts, r/HostingUK-style subs) | Large | Self-promotion rules vary by sub. **Not checked: reddit.com was blocked for search here.** | — |

---

## 2. What SA operators ask about tools and complain about

### Questions SA operators ask about tools (from the training's own content)

- **"Do I need a channel manager, and when?"** The training content says one is needed to list on several sites and avoid double bookings. Its SA Intensive course has a "Channel Manager" module, but the search snippets don't show which tool it recommends. [Serviced Accommodation, samuelleeds.com](https://www.samuelleeds.com/serviced-accommodation/), [SA Intensive](https://www.samuelleeds.com/courses/serviced-accommodation-intensive/), [SA Intensive Online](https://www.samuelleeds.com/advanced-training/online-training/serviced-accommodation-intensive-online/)
- **Which tool?** The only product named in his public content is eviivo, in a 2019 student story. Other student stories mention "a channel manager" for calendar sync and dynamic pricing without naming one. So no public software partner was found. [Property investor earning £5k a month](https://www.samuelleeds.com/property-investor-earning-5k-a-month/), [£10k a month after Academy](https://www.samuelleeds.com/10k-a-month-after-joining-samuel-leeds-academy/), [Academy helps entrepreneur turn around SAs](https://www.samuelleeds.com/samuel-leeds-academy-helps-entrepreneur/)
- **Recurring operator themes** across the SA podcasts and student stories: margins per unit on rent-to-SA, cleaner reliability and turnovers, dynamic pricing, getting direct bookings off the OTAs, and running the business in "two hours a week". These match the playbook's pitch.

### Complaints about competitors (public pages only, paraphrased)

Most of the sources below are review aggregators or competitor-written blogs. Treat them as signals, not proof, and have `competitor-analyst` verify them before any claim is published.

| Competitor | Recurring theme | Public source (checked 2026-12-16) | Do we solve it? |
|---|---|---|---|
| Hostaway | One-off setup or onboarding fee. Reported amounts vary widely, from about $100 to $1,000+. | [bnbcalc review 2026](https://www.bnbcalc.com/reviews/hostaway-review), [Casa Warrior 2026](https://casawarrior.gav.media/hostaway-review/), [Host Port](https://hostport.co/blog/best-hostaway-alternatives) | Yes: no setup fee (plans.ts) |
| Hostaway | Annual contract as the default, terms pushed by sales, and requests to start billing after onboarding refused | [bnbcalc](https://www.bnbcalc.com/reviews/hostaway-review), [mrprops](https://mrprops.io/reviews/hostaway) | Yes: monthly with no commitment, or yearly with 2 months free |
| Hostaway | Quote-only pricing and a reported minimum of 2 listings. Seen as built for 5–500+ units rather than beginners. A 1.8% booking-engine fee was reportedly added in Nov 2024. | [Casa Warrior](https://casawarrior.gav.media/hostaway-review/), [shouldiuse.io](https://shouldiuse.io/r/hostaway) | Yes: published per-listing price from 1 listing |
| Smoobu | Price rises at renewal, one reviewer citing about +27% with no added value; renewal notices missed | [Trustpilot p2](https://www.trustpilot.com/review/smoobu.com?page=2), [Trustpilot UK p6](https://uk.trustpilot.com/review/smoobu.com?page=6), [Capterra](https://www.capterra.com/p/160106/Smoobu/reviews/) | Partly: hosts keep their sign-up price (plans.ts comment on `accounts.price_pence`). **Confirm this is a public promise before using it.** |
| Smoobu | Hard to reach support once you're a paying customer (reviews are split; some praise it) | Same as above | Not a differentiator we can prove yet |
| Lodgify | Annual plans auto-renewing without a warning, and cancellation refunds refused (Capterra's summary says refunds are "often denied") | [Capterra reviews](https://www.capterra.com/p/131924/Lodgify/reviews/), [Trustpilot](https://www.trustpilot.com/review/lodgify.com) | Yes: monthly billing with no commitment |
| Many tools | Cleaning, maintenance and pricing are bought as separate tools on top of the channel manager | [Hospitality comparison, Rentals United Jul 2026](https://www.rentalsunited.com/?p=42817) (vendor), [GuestReady](https://www.guestready.com/blog/serviced-accommodation-management-software/) (vendor) | Yes: Pro includes cleaning, maintenance and dynamic pricing |

Review dates: the search summaries did not give per-review dates for most items, and Smoobu's reviews were described as "mostly 2025 or earlier". A person should note the month of each review when verifying.

---

## 3. Searches to rank for

| Search | What ranks now (2026-12-16) | What's missing / our angle |
|---|---|---|
| Hostaway alternative UK | Capterra UK, GetApp UK and Software Advice UK alternatives lists, plus vendor pages from Uplisting, Smoobu, Lodgify, eviivo and Hostfully ([Capterra UK](https://www.capterra.co.uk/alternatives/152433/hostaway), [Uplisting](https://uplisting.io/comparisons/hostaway-alternative), [eviivo](https://eviivo.com/trade-secrets/7-best-hostaway-alternatives-to-know-in-2026/)) | No UK-specific page in GBP covering setup fees, minimum listings and contract length. We have none. → **Outline A** |
| best software for serviced accommodation UK / rent to rent software UK | Vendor blogs (GuestReady, Rentals United, Guesty, LandlordVision) and Capterra UK directories ([GuestReady](https://www.guestready.com/blog/serviced-accommodation-management-software/), [LandlordVision](https://www.landlordvision.co.uk/blog/best-accommodation-management-software/)) | **Nothing for rent-to-SA specifically**: costs per unit, landlord or owner reporting, cleaners. Clear gap. → **Outline B** |
| serviced accommodation channel manager / when do I need a channel manager | Zeevou, eviivo, Cloudbeds, websiteforbookings ([Zeevou](https://zeevou.com/blog/at-what-point-do-i-need-a-channel-manager/)) | We already have "What is a channel manager". Add an SA section and internal links. |
| Smoobu vs Lodgify / Smoobu vs Hostaway / Lodgify alternative UK | Vendor comparison pages ([Smoobu](https://www.smoobu.com/en/comparisons/hostaway-alternatives/), [Lodgify](https://www.lodgify.com/comparisons/hostaway-alternatives/)), G2 compare | No neutral UK page with prices in GBP. → **Outline C** |
| cheaper than Guesty for 3 properties / channel manager for 1 property UK | Listicles. Pricing given in USD or EUR (Smoobu from €28 for 1 property, per [Smoobu](https://www.smoobu.com/channel-manager-vacation-rental/)) | Our "1 listing at £15 with no base fee" is the simplest answer. Fold this into Outline C. |
| rent to SA tool stack / rent to rent serviced accommodation software | Nothing specific found | → Outline B. This is the playbook's suggested "tool stack" article. |

---

## 4. Draft assets

### 4.1 Comparison and switching page outlines

**Before publishing any of these:** have `competitor-analyst` create the matching profiles in `docs/sales/competitors/` and replace the third-party leads below with dated, sourced facts. Compare like with like, name the plan and the date, and don't run anyone down (playbook, Compliance 5).

#### Outline A: "Switching from Hostaway to TrustiHost (UK, 2026)", a blog post or `/solutions/switching` sub-page

- H1: Moving from Hostaway to TrustiHost: what changes and what it costs
- H2: Who this is for (UK operators with 1–20 units, often rent-to-SA)
- H2: How the pricing models differ (table: per-listing price, base fee, setup fee, minimum listings, contract length, booking-engine fees)
  - Facts needed: Hostaway's current setup fee, minimum listings, contract terms and booking-engine fee, sourced from Hostaway's own pages or a dated profile. Leads to verify: bnbcalc, Casa Warrior, shouldiuse.io. Ours: £15/£30/£55 per listing, no setup or base fee, monthly or yearly (plans.ts).
- H2: What you'd stop paying for separately (cleaning scheduling, maintenance tracking, pricing tool), only as a checklist the reader fills in
- H2: Importing listings and reservations from Hostaway (the playbook says a direct import exists; confirm the steps with the product team, see `src/lib/channels.ts` / `src/lib/repull.ts`)
- H2: Timing your switch around your contract renewal (neutral advice: read your notice period)
- H2: Worked example: 5 rent-to-SA flats on Pro = 5 × £30 = £150 a month, no setup fee
- CTA: 30-day free trial

#### Outline B: "Rent-to-SA with 1 to 10 units: the software stack and what it costs (UK)", a new solutions page or blog post (the biggest gap)

- H1: Running rent-to-serviced-accommodation: the tools you need at 1, 5 and 10 units
- H2: The jobs to cover: calendar sync, pricing, guest messages, cleaners, maintenance, direct bookings, owner or landlord reporting
- H2: Typical stack A (separate tools) vs stack B (one tool): a cost worksheet with blanks, not competitor prices
- H2: Margins per unit: why a per-listing price with no base fee matters at 1–3 units
- H2: Turnovers and cleaners at 3–10 units (link the cleaning checklist post)
- H2: Direct bookings (Starter includes a direct booking website)
- H2: When you start managing for owners (landlord statements on Complete, link the landlord-statements guide)
- Facts needed: only our own facts from plans.ts. No competitor claims are needed, which makes this the safest page to publish first.
- **Do not** mention Samuel Leeds or "his students" on this page unless a written agreement allows it.

#### Outline C: "Smoobu vs Lodgify vs TrustiHost for small UK hosts (2026)", a blog post

- H1 and intro: who each tool suits, comparing like with like (entry plan for 1–3 properties)
- H2: Price for 1, 3 and 5 properties (Smoobu prices in EUR: state the date and the plan, and don't convert loosely)
- H2: Contract and renewal terms (annual vs monthly, cancellation, notice periods), from each vendor's own terms page
- H2: What's included: channel manager, website, cleaning, maintenance, pricing
- H2: Who should pick which (be fair: Lodgify's website builder is a real strength; Smoobu is simple and cheap at 1 unit)
- Facts needed: Smoobu and Lodgify plan prices and terms from their own sites, dated. Review-site complaints may be summarised only as "some reviewers report…" with links, never as fact.

### 4.2 Community answers (a person posts them, after reading each group's rules)

**Answer 1: "Do I need a channel manager for my first rent-to-SA flat?"** (does not mention TrustiHost)

> If you're only on Airbnb, you can start without one. The moment you add Booking.com or a second site, the risk of a double booking is real, because iCal links only sync every so often and a same-day booking can slip through. What I'd check before choosing one:
> 1. Is it a real API connection to Airbnb and Booking.com, or iCal only?
> 2. Is there a setup fee, a minimum number of listings, or an annual contract? At one unit those matter more than features.
> 3. Can it push prices (or connect to a pricing tool)? At one unit, getting pricing right moves your margin more than anything else.
> 4. Can you send your cleaner the turnover automatically?
> Lots of people run their first unit on Airbnb only for a month, learn the pricing, then add Booking.com with a channel manager. Write down the total monthly cost per unit including any add-ons, because that's the number that eats a rent-to-SA margin.

**Answer 2: "How do you manage cleaners across 4–5 units without it falling apart?"** (does not mention TrustiHost)

> What's worked for most operators I've seen:
> - One checklist per property, not one generic list. A flat with a balcony and one with a sofa bed need different steps.
> - Photos or a short video at the end of every clean, so damage and missing items can be dated.
> - Cleans created straight from check-outs, so a late booking or a cancellation reaches the rota without anyone retyping it. Most channel managers or cleaning apps can do this. Spreadsheets are where same-day turnovers get missed.
> - A par level for linen and consumables in each unit, with the cleaner reporting when it's low.
> - A backup cleaner for each area before you need one.
> Pay per clean, not per hour, and agree the price for a same-day turnover up front.

**Answer 3: "Hostaway quoted me a setup fee and an annual contract for 2 units. Is that normal? Alternatives?"** (mentions TrustiHost, so it carries the disclosure)

> Setup fees and annual terms are common at the bigger platforms, and for 2 units they can be a big share of your first-year cost. Before you sign anything, ask for the total first-year cost in writing: monthly fee × 12 + setup + any booking-engine or payment fees. Also check the notice period. Tools often suggested for 1–5 units include Smoobu, Lodgify and Hospitable, each priced differently, so compare their current pages on the same number of units.
> Disclosure: I work at TrustiHost, which is one of the options. It's a published per-listing price (from £15 a listing a month), with no setup fee and monthly billing, and the cleaning and maintenance tools are included on the Pro package. Whatever you pick, compare the full yearly cost, not the headline number.

(Before posting Answer 3, re-check the £15 figure against plans.ts and the date. If the group bans vendor mentions, post only the first paragraph.)

### 4.3 Partner ideas (people serving small hosts and SA operators)

All referral rewards below are **proposals for TrustiHost to decide**, not existing offers.

| Partner type | Why they fit | Referral offer idea (proposal) |
|---|---|---|
| SA turnover cleaning and linen companies | They're in every unit weekly, and operators ask them "what do you use?" | Their clients get an extended trial (e.g. 60 days instead of 30). Cleaners get free access to the cleaner app for jobs from TrustiHost hosts. "A cleaning or maintenance company" is already a demo-form answer. |
| Letting agents offering guaranteed-rent or rent-to-SA leases to landlords | They introduce landlords to operators, and landlords want statements | Landlord statements on Complete as the talking point. Agent gets one month of the referred account's fee per paying referral. |
| Accountants and bookkeepers for SA and short-let businesses | New Ltd companies need clean income and expense records | Finance export as a talking point. Client discount, e.g. 10% off the first 6 months (for TrustiHost to decide). Free account for the accountant. |
| Other UK SA trainers and podcasts (listed in section 1) | Same audience and less exclusive than one big trainer | Guest episode or webinar "the 5-unit tool stack", plus a tracked trial link. |
| Short-let insurers and brokers | Damage and deposit-free guests are a pain point. Our video inspections create dated evidence. | Co-written guide "evidence for a damage claim". Reciprocal links. No money changes hands. |
| STAA and PASC UK | Industry bodies with supplier membership or a buying club | Member offer through the PASC buying club. STAA supplier membership and Short Stay Summit presence. |
| Furniture-pack and smart-lock suppliers | Every new SA unit buys them in week 1 | Bundle insert or "new unit checklist" co-marketing. Extended trial for their customers. |

---

## 5. Samuel Leeds' business: what is public (all checked 2026-12-16 through search results; verify before sending)

### Company setup

- **Samuel Leeds Limited** (Companies House 10268407). Trades as the brand "Samuel Leeds Property Education". Registered at Kings Head House, 15 London End, Beaconsfield HP9 2HN. [Endole](https://open.endole.co.uk/insight/company/10268407-samuel-leeds-limited), [Companies House officers](https://find-and-update.company-information.service.gov.uk/company/10268407/officers), [Endole brand](https://open.endole.co.uk/insight/brand/209243-samuel-leeds-property-education)
- **Samuel Leeds Developments Ltd** (10859502, incorporated 11 Jul 2017, same Beaconsfield address, property-investors.co.uk is associated with it). [Endole](https://open.endole.co.uk/insight/company/10859502-samuel-leeds-developments-ltd)
- **Samuel Leeds Finance Limited** (15084809, registered 21 Aug 2023, mortgage finance). Describes itself as a lender and capital partner to Academy members. [Verif-AI](https://www.verif-ai.co.uk/company/15084809/samuel-leeds-finance-limited), [Samuel Leeds Finance page](https://www.samuelleeds.com/samuel-leeds-finance/)
- The site's legal pages also give a **Dubai registered office** (licence 1552286, TECOM). The Beaconsfield office is listed with Mon–Fri 9–5 hours, and the Academy page says some events, partner opportunities and services are provided separately by Samuel Leeds Ltd, Samuel Leeds Finance or third parties. **Confirm which entity contracts with suppliers before drafting any agreement.** [Contact page](https://www.samuelleeds.com/contact/), [Academy](https://www.samuelleeds.com/academy/)

### Courses and events

- Property Investors Crash Course: a one-day entry event, historically £1 or free, with a late-cancellation fee. [samuelleeds.com crash course](https://www.samuelleeds.com/property-training-property-investors-crash-course-samuel-leeds/), [LEP](https://lep.co.uk/must-read/property-dealing-join-crash-course-for-ps1-and-learn-how-an-investor-makes-money-from-buying-and-selling-4418399)
- Serviced Accommodation Intensive: online (6 weeks, reported £995) and live (2 days, reported £1,995), with a Channel Manager module. [SA Intensive](https://www.samuelleeds.com/courses/serviced-accommodation-intensive/), [Online](https://www.samuelleeds.com/advanced-training/online-training/serviced-accommodation-intensive-online/)
- Property Investors Academy: a 12-month programme with masterminds and mentoring. [Academy](https://www.samuelleeds.com/academy/)
- Other products: HMO, Lease Option and Rent to Rent bootcamps; Deal Analysis; Supercharge(ST). [Advanced training](https://www.samuelleeds.com/advanced-training/), [Supercharge(ST)](https://www.samuelleeds.com/online/superchargest/)
- Events seen in 2026 listings: "Building Wealth With Property" (live 2-day virtual; dates shown 15–16 Dec and 5–6 Jan), "The Inner Circle" local meetups (Torbay 16/10/26, Hull 15/10/26 and 11/11/26, Peterborough 03/11/26, Chesterfield 11/11/26, Plymouth 20/11/26), a Mastermind on 29/07/26, and Sunday socials. [Building Wealth With Property](https://www.samuelleeds.com/checkouts/building-wealth-with-property/), [Organiser page](https://www.samuelleeds.com/organiser/samuel-leeds/)

### Suppliers, partners and sponsors

- **"Samuel's Trusted Partners"**: a recommended-supplier list behind Academy membership, plus a "Little Black Book" of recommended suppliers. The list's contents are not public. [Deal Analysis](https://www.samuelleeds.com/online/deal-analysis/), [Black Book](https://www.samuelleeds.com/online/black-book/)
- **Certified Partner Scheme**: Academy members earn 5% of a referred customer's lifetime spend (help-centre articles, last updated around Dec 2023). This is for referring students to him, not for suppliers. [Scheme](https://help.samuelleeds.com/support/solutions/articles/43000718656-what-is-the-samuel-leeds-certified-partner-scheme-), [Commission](https://propertyinvestors.freshdesk.com/support/solutions/articles/43000718658-how-much-commission-can-i-earn-as-a-certified-partner-)
- **Sponsorship**: example of sponsoring an event (a 2023 boxing event). [Article](https://www.samuelleeds.com/tiktok-star-daniella-hemsley-trains-with-samuel-leeds-in-property-and-boxing/)
- **Software partner**: none found publicly. The only named channel manager is eviivo, in a 2019 student story. **No exhibitor or stand programme was found** for his events.

### Published contact route for partnerships

- **"Collaboration With Samuel Leeds" form**: covers speaking at your event, sponsoring your event or being sponsored, podcast bookings, and a separate partnering section. Says the team usually replies within 5 working days. The page was about 395 days old when indexed, so confirm the form is live. https://www.samuelleeds.com/lp/collaboration-with-samuel-leeds/
- General: the contact page https://www.samuelleeds.com/contact/ and the team email `team@samuelleeds.com` (from the site's structured data). **Use the collaboration form first.** No staff are named here, by design.

### Reputational context (for TrustiHost's internal decision only, not for outreach)

A person should weigh this before approaching. These are public reports, stated neutrally:
- His Wikipedia article reports criticism of his courses (they aren't regulated by a professional body; allegations of pressure selling, which he denies) and BBC reporting on a former student's death after taking loans for the Academy. [Wikipedia](https://en.wikipedia.org/wiki/Samuel_Leeds), [Property118](https://www.property118.com/soldier-on-property-training-course-committed-suicide/)
- It also reports that The Guardian (2022) found legal threats from his solicitors against at least 15 critics. The search summary attributed this to Wikipedia; verify it on the article.
- A Jan 2026 piece disputes one of his tax claims. [TaxPolicy](https://taxpolicy.org.uk/2026/01/06/samuel-leeds-bogus-tax-loopholes/)
- On the other side, he points to an independent Survation survey of Academy students.

Implications: (1) most of our audience is already here, so supporting them well is right whatever we decide; (2) a formal tie-up links our brand to his, so any agreement should say exactly how each side may describe the relationship; (3) keep all internal and external wording factual, and never comment on him or his reputation in community posts.

---

## 6. Partnership pitch (DRAFT: a person reviews, edits and sends it; do not send automatically)

### 6(a) First-approach email or collaboration-form message (about 160 words)

> **Subject:** Software offer for your serviced accommodation students
>
> Hello,
>
> I'm [name] from TrustiHost, a UK short-let software company. A lot of the operators who use TrustiHost tell us they trained on your serviced accommodation courses, so we'd like to ask whether we can work together to support them.
>
> TrustiHost is one tool for SA operators: a channel manager for Airbnb, Booking.com and Vrbo, a direct booking website, cleaning and maintenance scheduling, and dynamic pricing, priced per listing with no setup fee and a 30-day free trial.
>
> Some ideas we'd like to discuss:
> - a tracked discount or extended trial for your students
> - a place on your recommended-supplier list
> - a short, practical session at one of your events on running SA with the right tools
>
> We'd be happy to send a one-page proposal or show you the product in a 20-minute call.
>
> Kind regards,
> [name], [role], TrustiHost
> hello@trustihost.com · trustihost.com
> We found this contact route on your website's collaboration page. Privacy notice: trustihost.com/privacy. Reply "no thanks" and we won't contact you again.

Check before sending: confirm the "many operators tell us they trained with you" line is true from demo-form data (Owner Portal → Leads → "Samuel Leeds (all)"). If it isn't, change it to "Many SA operators we speak to have trained on courses like yours."

### 6(b) One-page partnership proposal

**TrustiHost × Samuel Leeds Property Education: proposal to work together (DRAFT)**

*From TrustiHost. This is a proposal, not an existing arrangement. Neither party endorses the other unless we both agree it in writing.*

**Why:** Many of your SA students go from 1 to 20 units in their first year or two. Software costs per unit, setup fees, annual contracts and juggling separate tools for cleaners, maintenance and pricing all eat into rent-to-SA margins. TrustiHost puts those jobs in one tool at one price per listing.

**What TrustiHost costs today** (from our price list, Dec 2026): Starter £15, Pro £30, Complete £55 per listing per month; duplicate listings of one home £5; no base fee, no setup fee; monthly with no commitment, or yearly billing that pays for 10 months and gets 12; 30-day free trial.

**Options** (the bracketed amounts are *proposals for TrustiHost to decide*, not agreed offers):

| | Option 1: Student offer | Option 2: Recommended-supplier listing | Option 3: Event session or stand |
|---|---|---|---|
| What it is | A code for your students and Academy members | TrustiHost in your Trusted Partners list or Black Book, under SA software | A 20–30 minute practical talk ("the 5-unit SA tool stack", built with your team), or a stand at a live SA event |
| What TrustiHost offers | [Proposal: 60-day trial instead of 30] and/or [Proposal: 15% off the first 6 months on any package] through a Stripe promotion code | The student offer from Option 1, plus a named onboarding contact and a free import-and-setup call for students | A speaker at our own cost, live setup help for attendees, and the student offer |
| What we ask | Mention in SA course materials or the student portal, worded as you choose; no endorsement claim | A listing that says what we are, nothing more | A slot, and a disclosure line in the agenda that TrustiHost is a supplier |
| Optional | [Proposal: a referral fee per paying account, disclosed to students] | — | Co-created checklist handout |

**How we'd measure success** (shared with you monthly, with no personal data about students):
- Demo requests answering "Samuel Leeds training or community" or "Samuel Leeds event" on our demo form's "How did you hear about us?" question
- The Owner Portal's Samuel Leeds figures: leads and won accounts
- Redemptions of the student promotion code
- Suggested review point: compare 90 days after launch with the 90 days before.

**What we won't do:** claim or imply your endorsement, use your name or logo without written approval, contact students using lists or group data, or make claims about other software that we can't support with a dated source.

### 6(c) Objections they might raise, with honest answers

1. **"We don't recommend software, and students should choose for themselves."**
   That's fair. Option 1 doesn't need a recommendation: it's a discount students can use if they choose TrustiHost. We'd also happily support a neutral "how to choose a channel manager" checklist that names no vendor.

2. **"You're a newer company. What if students have problems?"**
   That's a reasonable worry. We offer a 30-day free trial, monthly billing with no commitment and no setup fee, so a student who isn't happy can leave without being locked in. We'd add a named onboarding contact for students and share support response figures during the pilot. Suggest a 90-day pilot with a review before anything is listed more widely.

3. **"What's in it for us? Our partners usually pay a commission."**
   We can discuss a referral fee per paying account. If there is one, both sides must disclose it to students, because recommendations with a commission need to be clear under UK advertising rules. The main benefit we can promise is lower running costs for your SA students, which is in both our interests.

---

## Notes for the team

- Fix the outdated prices in the `hospitable-vs-hostaway-pricing-uk` blog post (section 0).
- Ask `competitor-analyst` for Hostaway, Smoobu and Lodgify profiles before publishing Outlines A or C.
- Outline B (rent-to-SA tool stack) needs no competitor claims and fills the biggest search gap, so publish it first.
- To verify the facts in section 5, allow `samuelleeds.com`, `en.wikipedia.org` and `trustpilot.com` in the session's network settings, or check them by hand.
