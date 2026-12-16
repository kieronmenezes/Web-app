# TrustiHost lead generation playbook

The single source of truth for the lead-gen agent team (`.claude/agents/`, run with `/lead-gen`). Every agent reads this first. Change the rules here, not in the agents.

Prices and package contents always come from `src/lib/plans.ts`. Never quote a price from memory or from this file.

## Who we go after

### The Samuel Leeds community (most of our audience)

Most of TrustiHost's audience comes from the Samuel Leeds property training community: people running serviced accommodation (SA), often rent-to-SA, who have done his courses or go to his events. What that means for us:

- They are usually new operators growing from 1 to 20 units, and often trade through a new limited company. That makes many of them segment A (cold email allowed once the Ltd is confirmed on Companies House), even with few listings.
- They care about margins per unit, deposit-free guests, cleaners and maintenance, and getting direct bookings. Our pitch: one price per listing with no setup fee, a direct booking site, and cleaning and maintenance in one tool.
- **Tag them.** Set `source` to `Samuel Leeds community` or `Samuel Leeds event` for every lead from there. The demo form's "How did you hear about us?" question does this automatically, and the Owner Portal shows how many leads and wins come from the community.
- **Ways in, best first:**
  1. A partnership with Samuel Leeds' team: recommended-supplier listing, a student discount code, or a stand or talk at his events. This needs a person to approach them, and the agents only draft the pitch.
  2. Being genuinely helpful in the community's groups and comment sections: answer SA operations questions, say you work at TrustiHost, and follow each group's rules on promotion.
  3. Content made for SA operators: "running rent-to-SA with 5 units: the tool stack", switching guides from Hostaway, Smoobu and Lodgify.
  4. Referrals from current customers who came from the community.
- **Never:** copy members' details out of groups or event lists, add people from a group to email lists, or say or suggest that Samuel Leeds or his company endorses TrustiHost unless there is a written agreement. Mention a shared community in outreach only when the business itself says so publicly (for example "trained with Samuel Leeds" on its own website).

### Segment A: UK property managers (primary)

- Run 10 to 200 short-let listings for owners (holiday lets, serviced apartments, city short-lets).
- Usually a limited company or LLP, so we may email them cold (see Compliance).
- Strongest fit: they manage cleaning teams and maintenance and send landlord statements. Pro and Complete cover all of that in one price, with no base fee and no setup fee.

### Segment B: UK individual hosts (secondary)

- 1 to 9 listings, often a sole trader or private individual.
- **No cold email, SMS or WhatsApp to them.** We reach them through inbound channels only: comparison pages, blog posts, host communities, partnerships and referrals (see Channels).

## Competitors we take customers from

Hostaway, Guesty, Lodgify, Smoobu, Hospitable, Uplisting, Beds24, SuperControl, Hostfully, Hostify, OwnerRez, Tokeet. Profiles live in `docs/sales/competitors/<name>.md` and are kept by the `competitor-analyst` agent. Each claim in a profile has a source URL and the date it was checked.

### How to tell which tool a business uses

Record the evidence (URL and what was seen), never a guess. Signals to check on the operator's own website and booking pages:

- The booking engine's domain or iframe (for example a subdomain of the vendor, or a widget script loaded from the vendor).
- "Powered by …" footers on booking pages.
- Job adverts that name the software ("experience with Guesty").
- The vendor's own public case studies, testimonials and partner directories.
- The operator's public reviews or posts that name the tool.

Confidence: `confirmed` (seen in page source or a booking URL), `likely` (named in a job advert or post), `unknown`.

## Qualifying score (0 to 100)

| Factor | Points |
|---|---|
| Listings: 10–49 = 25, 50–200 = 30, 5–9 = 15, 1–4 = 5, over 200 = 10 (needs a quote) | up to 30 |
| Uses a competitor we have a profile for (confirmed 20, likely 10) | up to 20 |
| Runs its own cleaning and maintenance teams (we replace extra tools) | 15 |
| Manages for owners (landlord statements matter) | 10 |
| Visible pain: public complaints about their tool, a price rise, a contract renewal, a job ad for a channel manager specialist | up to 15 |
| UK based with a reachable company email or contact form | 10 |

Tiers: **A** 70 and over (personal outreach this week), **B** 45–69 (sequence), **C** under 45 (nurture through content only).

## Where leads are stored

The home for leads is the **Owner Portal → Leads** tab on trustihost.com (pipeline board, follow-ups, drafts and timeline). The agents work in `sales/leads/leads.csv` (ignored by git, because it holds personal data) and hand over to the portal at the end of each run:

- If `LEADS_API_URL` (for example `https://trustihost.com/api/owner/leads/import`) and `LEADS_API_TOKEN` are set in the session, the agents POST `{ "leads": [...] }` there, each lead with its `drafts` (see below).
- Otherwise they write `sales/leads/import.json`, and a person uploads it (or `leads.csv`) with **Import** on the Leads tab.

The portal merges leads by website domain, and never re-adds a business marked do-not-contact.

CSV columns, in this order:

`id,found_on,segment,source,business_name,company_number,legal_form,website,town,listings_estimate,competitor,competitor_confidence,competitor_evidence,contact_name,contact_role,contact_email,contact_phone,contact_source,linkedin,score,tier,pains,status,next_step,follow_up_on,notes`

A lead in `import.json` is the same fields as a JSON object, plus `drafts: [{ "kind": "email1" | "email2" | "email3" | "linkedin" | "call" | "post", "subject", "body", "compliance" }]`.

- `source`: `Samuel Leeds community`, `Samuel Leeds event`, `Web search`, `Competitor directory`, `Companies House`, `LinkedIn`, `Referral`, `Partner` or `Other`.
- `legal_form`: `ltd`, `llp`, `plc`, `sole_trader`, `partnership`, `unknown`. Check it on Companies House.
- `status`: `new`, `qualified`, `drafted`, `approved`, `contacted`, `replied`, `demo`, `trial`, `won`, `lost`, `do_not_contact`.
- Remove duplicates by website domain before adding a row. Never re-add a `do_not_contact` business.

Cloud sessions are deleted after a while, so always finish a run by handing over to the portal.

## Compliance (UK)

This is not legal advice. Check unclear cases with a solicitor or the ICO's guidance.

1. **PECR, email and texts.** Unsolicited marketing email is allowed to *corporate subscribers* (ltd, LLP, PLC and similar) if we say who we are and give a working opt-out. Sole traders, non-limited partnerships and individuals count as *individual subscribers*: no unsolicited marketing email or text without their prior consent. If the legal form is unknown, treat them as an individual.
2. **PECR, calls.** Screen every number against TPS and CTPS before a sales call. Never make automated marketing calls.
3. **UK GDPR.** A named person at a company is personal data. Our basis is legitimate interest. Use only work contact details the business has published. The first message must say where we found the details, link the privacy notice (`/privacy`) and offer an easy opt-out. Honour an objection at once (set `do_not_contact`). Never buy email lists, and never guess email patterns for named people.
4. **Platforms.** Never scrape Airbnb, Booking.com or Vrbo, and never contact hosts through their messaging. Never automate posts or DMs in Facebook groups, Reddit or LinkedIn. The agents draft, and a person posts.
5. **Comparative claims** (CAP Code and the Business Protection from Misleading Marketing Regulations 2008): compare like with like, use claims we can prove with a dated source, and never mock or run down a competitor. Prices must name the date checked and the plan compared.
6. **Nothing is sent by an agent.** Every message is a draft for a person to approve and send.

## Channels

| Channel | Segment A | Segment B |
|---|---|---|
| Personal cold email (max 3 touches, 4–7 days apart) | Yes (ltd and LLP only) | No |
| LinkedIn connection and message, sent by a person | Yes | Rarely |
| Comparison and switching pages ("TrustiHost vs Hostaway") | Yes | Yes |
| Host communities and forums, helpful answers posted by a person | Some | Yes |
| Partnerships: cleaning firms, letting agents, accountants, STR trainers | Yes | Yes |
| Referral offer for current customers | Yes | Yes |
| Events (for example short-let association meetups) | Yes | Some |
| Samuel Leeds community: partnership, events, helpful posts (see above) | Yes | Yes |

## Our main pitch when someone switches

- One per-listing price that covers the channel manager, cleaning, maintenance, dynamic pricing and (on Complete) AI, landlord statements and Host Connect. No base fee and no setup fee.
- Monthly billing with no commitment: cancel any time. **There is no free trial** (payment is taken at sign-up, `src/lib/billing.ts`), even though `plans.ts` still has a `TRIAL_DAYS` setting, so never offer one unless the product team turns it on. Airbnb, Booking.com, Vrbo and Plum Guide connect directly and bring their bookings with them; other sites connect by iCal. There is **no direct import from Hostaway, Guesty, Smoobu or Lodgify**, so never promise one.
- Never present a tool that isn't live yet (in `src/lib/portals.ts`, `live: false`, for example the Unified Inbox and the Contractor Portal) as available, even where a package lists it. Say "coming soon".
- Guests report problems by QR code in 27 languages, and the team gets text alerts.
- Name the exact tools the prospect would stop paying for only when we know them.
