# TrustiHost lead generation playbook

The single source of truth for the lead-gen agent team (`.claude/agents/`, run with `/lead-gen`). Every agent reads this first. Change the rules here, not in the agents.

Prices and package contents always come from `src/lib/plans.ts`. Never quote a price from memory or from this file.

## Who we go after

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

`sales/leads/leads.csv` (ignored by git, because it holds personal data). Columns, in this order:

`id,found_on,segment,business_name,company_number,legal_form,website,town,listings_estimate,competitor,competitor_confidence,competitor_evidence,contact_name,contact_role,contact_email,contact_source,score,tier,pains,status,next_step,notes`

- `legal_form`: `ltd`, `llp`, `plc`, `sole_trader`, `partnership`, `unknown`. Check it on Companies House.
- `status`: `new`, `qualified`, `drafted`, `approved`, `contacted`, `replied`, `demo`, `won`, `lost`, `do_not_contact`.
- Remove duplicates by website domain before adding a row. Never re-add a `do_not_contact` business.

Cloud sessions are deleted after a while. Download `sales/leads/leads.csv` or copy it into your CRM after each run.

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

## Our main pitch when someone switches

- One per-listing price that covers the channel manager, cleaning, maintenance, dynamic pricing and (on Complete) AI, landlord statements and Host Connect. No base fee and no setup fee.
- 30-day free trial. Hostaway users can import listings and reservations directly.
- Guests report problems by QR code in 27 languages, and the team gets text alerts.
- Name the exact tools the prospect would stop paying for only when we know them.
