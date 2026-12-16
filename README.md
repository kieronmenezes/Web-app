# TrustiHost Maintenance Portal

A web app where guests staying at TrustiHost properties report maintenance problems, get help from an AI assistant, and reach the maintenance team if the assistant can't fix it.

## What it does

**Guests** (no account or app needed)
- Find the property: scan the QR code, type its 4-character **stay code** at `/report` (printed on the sign and shown next to each property in the Maintenance portal), search by a few letters of the name, street, town or postcode, or pick their town. On a host's own web address every property is shown as a card. The last property used on that phone is offered first ("Still staying here?").
- Pick what's wrong from picture tiles (Wi-Fi, TV, heating & hot water, kitchen, bathroom, leaks, power, doors & keys, safety, furniture, cleaning, outdoors, something else), or type a word. Each tile lists the usual problems (e.g. Bathroom → toilet seat loose, won't flush, blocked, shower cold…). The list lives in `src/lib/guest-issues.ts` and each problem files under one of the team's categories.
- Get quick fixes to try first; "That fixed it" ends without a report. Emergencies (gas, burst pipes, sparks, alarms) show safety steps and call buttons for 999, the gas emergency line and the host straight away.
- Add photos and videos (up to 4 photos and 2 videos of up to 3 minutes each), then name, optional notes, phone and language, and send.
- Guests who give a mobile number get a text with a private link to their report, so they can close the page. While they're away, the team's replies and progress updates are texted to them, and they can reply by text: it lands in the same chat (and goes straight to the team if the assistant was still helping). Past reports are never listed for other people: `/report` only offers the latest report made on that phone in the last 14 days, with a button to remove it. "Speak to a person" calls the host's urgent number.
- Chat with the AI assistant, which uses the photos and your notes about the property to suggest safe fixes.
- If it's still broken, say whether a technician can come in while they're out and when suits them, then send it to the team.
- Follow progress (In queue → Assigned → On the way → Fixed), chat with the technician, see the "after" photos, rate the fix, or reopen it.
- Write in any of 27 languages. The assistant replies in that language, and messages between guest and team are translated both ways.

**Maintenance team** (signs in at `/staff`). The Maintenance portal has three sections along the top: **Team queue** (an inbox like Messages: filters for Needs reply, Waiting, In progress, Mine and With AI; search; a chat with the guest that's translated both ways; one-tap quick replies from `src/lib/quick-replies.ts`; the next step as one button (Take this job → I'm on the way → Mark fixed); guest details, photos, entry permission and Call / Text buttons beside it; J / K to move between jobs), **Guest maintenance view** (a live phone preview of the guest page, each property's QR code, sign and link, and the search address for guests) and **Properties & QR codes**.
- Queue with emergencies and urgent jobs first. The AI rates each report as Emergency, Urgent or Routine.
- Every new report sends each team member with alerts switched on a **text message and an automated phone call** telling them to check the portal. Escalations send a text, and assigning a job texts and calls that person.
- Assign jobs to a specific technician, or take one yourself. Mark "On the way", chat with the guest, then close the job with proof of fix: what was done, parts, cost and "after" photos.
- **Properties** page: add a property by typing its name and pressing **+ Add** (or **Add several at once**, one per line), delete one with its **Delete** button, or tick several to show, hide or delete them together. A switch on each row shows or hides it from guests. Import listings from Hostaway, write notes for the assistant (where the fuse box, stopcock and router are), download each property's QR code or print a ready-made sign. Recurring problems are flagged.
- **Team** page: add technicians, set who gets alerts, reset passwords.
- Every page uses the light TrustiHost colours.

## The website and packages

The home page (`/`) presents TrustiHost as a channel manager, shows the four tools, and has three packages with a listings calculator. Prices and contents live in `src/lib/plans.ts`:

| Package | Per listing / month (monthly billing) | Includes | On sale |
|---|---|---|---|
| Starter | £15 | Channel Manager, direct booking website, CRM, Property Onboarding | Yes |
| Pro | £30 | Everything in Starter, plus Cleaning, Maintenance, Dynamic Pricing, Bills and VA Desk | Yes |
| Complete | £55 | Everything in Pro, plus Host Connect, Best Bookings, AI tools, Finance and landlord statements (Unified Inbox coming soon) | Yes |

Payment is taken at sign-up: there is no free trial (`TRIAL_DAYS` in `plans.ts` isn't used by billing). Duplicate listings of one home cost £5 each. A house let room by room pays per room and nothing for the building: the package price on Starter and Pro, £35 a room on Complete (hosts on the older room prices before 15 Dec 2026 keep them). Over 50 rooms or 200 homes is by quote.

Hosts can pay monthly with no commitment, or yearly for the price of 10 months (save 17%). Change `ANNUAL_MONTHS_PAID` in `src/lib/plans.ts` to adjust the annual discount. The home page has a listings slider and a Monthly/Annually switch.

Visitors can **book a demo** from the header, the hero and the form near the bottom of the home page (`#demo`). The form asks "How did you hear about us?" (the choices, including the Samuel Leeds community, are in `src/lib/heard-from.ts`). Requests appear under **Demo requests** on the Owner Portal and as a lead at the Demo stage on its **Leads** tab, and the TrustiHost account's admins with alerts on get a text (when Twilio is set up). To let visitors pick a free time instead, paste a Calendly link under **Demo booking calendar** in the Owner Portal (Demos tab): the demo section then shows Calendly's booking calendar (connected to your Outlook calendar in Calendly), with the request form as "Ask us to call you".

The header has **Platform** and **Solutions** menus. Platform lists every tool by group, and each has a page at `/platform/<tool>`. Solutions lists who TrustiHost is for (by business size, need and property type), each with a page at `/solutions/<name>`. Edit the menu wording in `src/lib/site-menu.tsx`.

Tools not built yet are marked "Coming soon" and are included when released. Each host keeps the price they signed up at; admins can switch between Pro and Complete on the Billing page. Guests who want to report a problem use their property's QR code or `/report`.

## Channel Manager

The **Channels** portal keeps each listing's calendar in sync across booking platforms and shows every booking on one timeline.

- **How it connects:** Airbnb, Booking.com, Vrbo, Expedia (where offered), Google Calendar and any other site with an iCal link. For each listing, the host pastes the platform's calendar link into TrustiHost, and pastes TrustiHost's link for that platform into the platform. A booking on one platform then blocks the dates on the others. Each TrustiHost link leaves out the platform's own bookings.
- **Hostaway:** hosts who connected Hostaway can import reservations with guest names, guest counts, prices and channels.
- **Calendar:** a month timeline per listing with bookings coloured by platform, blocked dates striped, and **double bookings outlined in red**. Hosts can add direct bookings or block dates, and these are sent to every platform.
- **Keeping in sync:** a Vercel Cron job (`vercel.json`) re-reads every calendar link every 30 minutes and needs `CRON_SECRET` set (every-30-minutes schedules need a paid Vercel plan). Opening the calendar also refreshes stale links, and there's a **Sync now** button.
- **Echo protection:** TrustiHost remembers which dates it sent to each platform, so when a platform sends those dates back they're recognised and not re-shared. This prevents loops that would keep dates closed after a cancellation.
- **Limits of calendar links:** they carry dates only (no prices, and usually no guest names), and platforms re-read them on their own schedule (often every 1 to 3 hours). Full two-way connections (prices, availability rules, messages) need each platform's partner programme: Airbnb Software Partner, Booking.com Connectivity Partner and Expedia Group / Vrbo connectivity.

## Cleaning Portal

Included in Pro and Complete.

- **Cleans from bookings:** every check-out in the Channel Manager creates a clean, due before the next guests arrive. Same-day turnovers are highlighted, and cancelled bookings cancel their clean. Admins can also add cleans, assign a cleaner and leave notes.
- **Live board (hosts):** today's turnovers in three lanes (To start, Cleaning now, Guest ready) with progress, time taken, Ghost Frame scores and restock flags. Reassign any clean from the board, change dates and notes, cancel or reopen. It refreshes itself.
- **Cleaning companies and cleaners:** under **Cleaning team**, add a company (e.g. Shine & Gloss) with its own email and a generated password. These logins are **Cleaning Portal only**: they see only the cleans assigned to them, and every other page and API (maintenance, channels, properties, settings, team, billing) is blocked on the server. Hosts can reset the password or switch the login off at any time. Team members can also be ticked as "Cleaner" on the Team page.
- **Guided clean (cleaners):** a "Today" screen with a progress ring per job, then room-by-room steps (tasks, Ghost Frame, report a problem), supplies, and "Mark guest ready". The host is texted when a property is guest ready (admins with alerts on).
- **Ghost Frames:** under **Rooms & checklists**, add a "picture-perfect" photo of each room. The cleaner's camera shows it see-through over the live view so they take the same shot; the AI (when `ANTHROPIC_API_KEY` is set) compares the two and tells the cleaner what to fix. A room with a Ghost Frame needs a matching photo before the clean can finish, and the host gets the side-by-side proof.
- **Checklist:** set per property under **Checklists & supplies** (with a ready-made starting list, and an option to apply one list to every property). Tasks are grouped by room and can be a tick, a photo or a **video**. "Required" tasks, including the before and after video walkthroughs, must be done before the clean can be finished. Each clean keeps the checklist it was done with.
- **Focus on:** each clean shows the host's notes, the stay (last guest, guests and nights), anything reported in the Maintenance queue during the stay, and what ran low last time.
- **Inventory check:** each property has supplies with a level to keep. The cleaner counts them, and anything below that level goes on the host's restock list.
- **Damage:** a button sends damage, with photos, straight into the Maintenance queue and alerts the team.
- Videos upload from the phone to Vercel Blob (as for guest videos). If Blob isn't connected, video steps take photos instead.

## Selling it to other hosts

Other hosts sign up at `/hosts` → `/signup`, and pay by card on Stripe's checkout page; the first payment is taken straight away. Stripe then charges the package price per listing each month (or year), where listings means properties shown to guests (minimum 1).

- Each host has a separate account: their own properties, team, jobs and Hostaway connection. They never see each other's data.
- Other hosts' teams get **text alerts only**. Phone calls stay on for the TrustiHost account.
- If a host's payment fails, or they cancel, their QR codes pause ("Reporting is paused for this property") and their portal shows only the Billing page. Nothing is deleted, and restarting switches everything back on.
- Hosts manage their card, invoices and cancellation through Stripe's billing page (the **Billing** tab).
- **Leads** (Owner Portal → Leads): TrustiHost's sales pipeline. A board from New to Won (drag a card to move it), a table, and a Follow-ups list of what's due, plus figures: open pipeline value at the Pro price, reply rate, wins, and how many leads come from the Samuel Leeds community. Each lead opens a panel with its details, the agents' draft emails (with their compliance check, Copy, Open in email and Mark sent, which moves it to Contacted and sets a follow-up in 5 days), a timeline of notes and changes, and "They asked not to be contacted", which deletes their contact details and stops them being added again. Leads come from the lead-gen agents in Claude Code (`/lead-gen`, rules in `docs/sales/playbook.md`), which import through **Import** or post to `/api/owner/leads/import` with `LEADS_API_TOKEN`, from website demo requests, or from **+ Add lead**. **Export** downloads the filtered list as CSV.
- The TrustiHost account (the first one created) is never billed. Its admins land in the **Owner Portal** (`/owner`) after signing in, and have an **Owner** button in the portal switcher. It shows:
  - **Overview:** monthly recurring revenue (yearly plans counted as a twelfth), the yearly rate, revenue waiting on trials, money actually collected in Stripe by month, paying customers, listings paid for, average per customer, trial-to-paid rate, sign-ups by month, revenue by package, and how many hosts use each tool (guest reports, AI-solved issues, cleans, connected calendars, bookings) over the last 30 days.
  - **Customers:** every host with status, package, billing, listings, revenue, per-tool usage and last activity, with filters, search and a CSV download.
  - **Demos:** Calendly bookings (with `CALENDLY_API_TOKEN` set), call-back requests and the Calendly link setting.
  - **Waitlist:** people waiting for Starter.

**Every host is its own tenant:**
- **Own database.** At sign-up the app creates a database just for that host (`t_<account id>`) on your Postgres server. All their guest data (reports, chats, photos, the alert log) lives only there. The main database keeps the shared directory: accounts, sign-ins, properties, billing and an index that sends each guest link to the right database. Hosts who signed up before this, and the TrustiHost account, stay in the main database, still kept apart by account. If the server refuses to create a database, the host falls back to the main database, and the owner dashboard shows "shared database".
- **Own web address.** Each host gets `<name>.<ROOT_DOMAIN>` (suggested from their business name, changeable on **Settings**). Their team signs in there, their QR codes open it, and alert links point to it. Other accounts can't sign in on it, and it only shows that host's properties. Switch it on by setting `ROOT_DOMAIN` and adding both `yourdomain` and `*.yourdomain` in Vercel → Settings → Domains (wildcards need Vercel's nameservers).
- **Settings page.** Business name, web address, a contact number and an urgent-maintenance number shown to guests (the AI gives the urgent number when something can't wait), and whether the team is texted for every report or only when the assistant can't fix it.

Hosts pay with **Apple Pay, Google Pay or a debit/credit card**, in Stripe's secure payment form shown right on the sign-up page (step 2) and the Billing page. Card details go straight to Stripe. If a browser blocks Stripe's form, a button opens Stripe's own payment page instead.

Stripe setup: add `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`; in Stripe go to **Settings → Payment methods** and make sure Apple Pay and Google Pay are on, and under **Payment method domains** add your site address (and your own domain later) so Apple Pay can appear; then in Stripe go to **Settings → Billing → Customer portal** and click **Save** once, so the "Manage billing" page works. No webhook or product setup is needed.

## Setting it up (about 30 minutes)

You need accounts with: **GitHub** (this code), **Vercel** (hosting, free tier is fine), **Anthropic** (the AI), and **Twilio** (texts and calls). Neon (the database) is created from inside Vercel.

1. **Deploy to Vercel.** Sign in to vercel.com with GitHub → *Add New → Project* → import this repository → *Deploy*. The first deploy will show errors until step 3 is done. That's expected.
2. **Add video storage.** In the Vercel project: *Storage → Create Database → Blob*, choose **Private**, and connect it to the project. This sets `BLOB_READ_WRITE_TOKEN` for you. Without it, guests can still send photos but not videos.
3. **Add a database.** In the Vercel project: *Storage → Create Database → Neon (Postgres)* → connect it to the project. This sets `DATABASE_URL` for you. Tables are created automatically on first use.
4. **Add settings.** Vercel project → *Settings → Environment Variables*. Add the values listed in `.env.example`:
   - `SESSION_SECRET`: any long random string (40+ characters).
   - `APP_URL`: your site address, e.g. `https://trustihost-portal.vercel.app`.
   - `SETUP_CODE`: a code you'll type once to create the first admin.
   - `ANTHROPIC_API_KEY`: from console.anthropic.com → API Keys.
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`: from your Twilio console. Buy a number that supports SMS and voice in your country.
     So guests can **reply by text**, open the number in the Twilio console (Phone Numbers → Manage → Active numbers), and under Messaging set "A message comes in" to Webhook, `https://<your domain>/api/sms/inbound`, HTTP POST. Use the exact address guests use (e.g. `https://www.trustihost.com/api/sms/inbound`): Twilio signs each text and the app checks the signature against that address.
   - `HOSTAWAY_ACCOUNT_ID`, `HOSTAWAY_API_KEY`: from Hostaway → Settings → Hostaway API → Create.
5. **Redeploy** (Deployments → ⋯ → Redeploy) so the settings take effect.
6. Open `https://your-site/staff`, enter the setup code and create your admin account.
7. Go to **Properties → Sync from Hostaway** (or add properties by hand), add notes for each property, and print the QR signs.
8. Go to **Team** and add your technicians with their mobile numbers in international format (`+447700900123`).

## Costs to expect

- Vercel and Neon: free tiers cover a small portfolio.
- Anthropic: you pay per use. Each report uses a few AI calls (rating, troubleshooting replies, and translations for non-English guests).
- Twilio: you pay per text and per call minute, for every team member with alerts on. Trial accounts can only send to verified numbers.

## For developers

- Next.js 15 (App Router) with TypeScript, using `postgres` for the database. Photos are stored in Postgres (resized to about 1400 px before upload). Videos upload straight from the guest's phone to Vercel Blob (`@vercel/blob` client uploads); a still frame from each goes to the AI, and private videos are streamed through a signed link.
- AI calls use the Anthropic TypeScript SDK (`src/lib/ai.ts`).
- Guests get a random access token per report, which is stored only as a hash. Staff sign in with email and password (bcrypt) and get a signed session cookie. Photo links are HMAC-signed.
- `npm install`, then put your settings in `.env.local` and run `npm run dev`. `npm run build` and `npm run typecheck` must pass before you deploy.
