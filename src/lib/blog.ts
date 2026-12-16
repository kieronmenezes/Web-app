import { DUPLICATE_PENCE, ROOM_QUOTE_OVER, PLANS } from "./plans";

/** Prices quoted in posts come from plans.ts, so a price change never leaves a post out of date. */
const P = Object.fromEntries(PLANS.map((p) => [p.key, p.pence / 100])) as Record<"starter" | "pro" | "complete", number>;
const ROOM = Object.fromEntries(PLANS.map((p) => [p.key, p.roomPence / 100])) as Record<"starter" | "pro" | "complete", number>;

/**
 * TrustiHost blog: practical guides for UK short-let and holiday-let hosts, written to answer what hosts search for.
 * Each post is plain data, rendered by app/blog. Paragraphs and list items can hold links written as [text](/path).
 * To add a post, add an entry to POSTS (newest first); the blog index, sitemap and article pages pick it up.
 */

export type Block =
  | { h2: string }
  | { h3: string }
  | { p: string }
  | { ul: string[] }
  | { ol: string[] }
  | { tip: string }
  | { table: { head: string[]; rows: string[][]; note?: string } };

export type Post = {
  slug: string;
  title: string;
  /** Shown in search results (about 150 characters). */
  description: string;
  /** The one-line summary on the blog index. */
  excerpt: string;
  category: "Guides" | "Operations" | "Comparisons" | "Growth" | "Our story";
  published: string; // YYYY-MM-DD
  updated?: string;
  minutes: number;
  /** A TrustiHost page this post leads to. */
  cta: { text: string; href: string };
  body: Block[];
};

export const POSTS: Post[] = [
  {
    slug: "why-we-started-trustihost",
    title: "Why We Started TrustiHost",
    description: "Six channel managers, two unused contracts and £600+ a month for nothing. How a team of hosts with 30 Airbnbs built the channel manager they wanted.",
    excerpt: "Six channel managers. Two contracts. £600+ a month for nothing. How a team running 30 Airbnbs built their own.",
    category: "Our story",
    published: "2026-12-16",
    minutes: 4,
    cta: { text: "Book a free 30-minute demo", href: "/#demo" },
    body: [
      { p: "This is the story of how our founders, running Airbnbs on the side, got so frustrated with the software built for them that they built their own." },
      { h2: "By day, big tech. By night, 30 Airbnbs." },
      { p: "Our CEO and his partners worked at one of the biggest tech companies in the world. They spent every working day surrounded by software that simply worked." },
      { p: "Then they went home to their side hustle: a short-let portfolio of 30 Airbnbs." },
      { p: "If you host, you already know the truth. Thirty properties is not a side hustle. It's thirty calendars to keep right, thirty sets of cleans to organise and a constant stream of guests to look after, across every site you list on." },
      { p: "**The properties worked. The software didn't.** So they went looking for the right channel manager." },
      { p: "They tried one. Then another. Then another. Six in total. Each one did part of the job. Not one of them did all of it. Every switch meant setting everything up again, and hoping this would be the one. It never was." },
      { h2: "The trap" },
      { p: "The search ended somewhere worse than it began. They ended up in contracts with two of the biggest names in the industry, at over £300 a month each." },
      { p: "That's more than **£600 every single month**, and over £7,200 a year at that rate." },
      { p: "And here's the part that still stings: they weren't even using them. The platforms looked powerful on paper, but they never saw the true value in practice. The contracts kept running, the invoices kept arriving, and the real work still got done the hard way." },
      { tip: "Ever paid for software you don't use? So had we." },
      { h2: "The question nobody could answer" },
      { p: "So they asked around: other hosts, property managers, people who had worked in the industry for years. Every conversation came back to the same question." },
      { p: "**Which channel manager has everything you need to run a short-let business?**" },
      { p: "Nobody had an answer. Everyone knew a good tool for one piece of the puzzle. Nobody knew of a single platform that brought it all together." },
      { h2: "They worked in tech. So why not build it?" },
      { p: "If the right channel manager didn't exist, they had the skills to build it. So they did." },
      { p: "At first it was just for themselves, for their own 30 properties: one platform that did everything they needed, with no lock-in contracts and no paying for features they would never touch." },
      { p: "It worked. And that channel manager became TrustiHost." },
      { h2: "One booking in. Everything else handled." },
      { p: "A guest books on Airbnb. Within seconds it's on your TrustiHost calendar, and the same dates close on Booking.com, Vrbo and Expedia." },
      { p: "The clean books itself for check-out day, with that home's checklist and a video walkthrough at the end. If something breaks, the guest scans a QR code and your team has the details straight away." },
      { ul: [
        "**One calendar.** Airbnb, Booking.com, Vrbo, Expedia, Plum Guide and direct bookings, all in [one place](/platform/channels).",
        "**Cleans that book themselves.** A job from every check-out, with checklists and video walkthroughs. See [cleaning](/platform/cleaning).",
        "**Guest support by QR code.** Step-by-step fixes in 27 languages, with alerts to your team. See [maintenance](/platform/maintenance).",
        "**No lock-in.** Priced per listing in pounds, with no setup fee and no contract on monthly plans. See the [packages](/#pricing).",
      ] },
      { h2: "We're building a household name" },
      { p: "We built TrustiHost for ourselves. Now we're building it for every host in the UK, from a single holiday cottage to hundreds of serviced apartments." },
      { p: "Our ambition is big. We want TrustiHost to be the first platform every host thinks of, and the biggest in the industry. We're still hosts at heart, and if you're paying for software you don't use, we built this for you." },
    ],
  },
  {
    slug: "what-is-a-channel-manager",
    title: "What Is a Channel Manager? A Plain-English Guide for UK Short-Let Hosts",
    description: "What a channel manager does, how it stops double bookings across Airbnb, Booking.com and Vrbo, and when a UK host actually needs one.",
    excerpt: "How a channel manager keeps Airbnb, Booking.com and Vrbo in step, and the signs you've outgrown doing it by hand.",
    category: "Guides",
    published: "2026-12-11",
    minutes: 6,
    cta: { text: "See the TrustiHost Channel Manager", href: "/platform/channels" },
    body: [
      { p: "If you list a property on more than one booking site, you've probably had the moment: a booking lands on Booking.com for dates that were already taken on Airbnb. A channel manager exists to make that moment never happen. This guide explains what one does, how it works behind the scenes, and how to tell whether you need one yet." },
      { h2: "What a channel manager does" },
      { p: "A channel manager is software that sits between your properties and the booking sites (the \"channels\") you list them on. When a booking, cancellation or blocked date happens on one channel, the channel manager updates every other channel so the same nights can't be sold twice." },
      { p: "Most channel managers also bring everything into one place: one calendar for all your listings, one list of upcoming arrivals, and often one inbox for guest messages, so you aren't logging in and out of four websites each morning." },
      { h2: "How the syncing actually works" },
      { p: "There are two common ways a channel manager talks to booking sites:" },
      { ul: [
        "**iCal calendar links.** Every major booking site can publish a calendar link for a listing and read one from elsewhere. It's free and works everywhere, but sites only check these links every so often, so there's a short window where a double booking can slip through.",
        "**Direct API connections.** The channel manager connects to the booking site's own systems. Bookings, prices and availability move in near real time, and you usually get more detail, such as guest names, guest counts and what the guest paid.",
      ] },
      { p: "A good channel manager uses direct connections where it can and falls back to calendar links where it can't, and it flags any overlap it spots so you can act before a guest turns up." },
      { h2: "Signs you need a channel manager" },
      { ul: [
        "You list on two or more booking sites, or you take direct bookings as well as Airbnb.",
        "You've had a double booking, or you block dates by hand on several sites \"just in case\".",
        "You manage more than one property, or you share the work with a co-host, cleaner or team.",
        "You spend time every day copying bookings into a spreadsheet or a cleaning rota.",
      ] },
      { tip: "If you only list one home on one site and never take direct bookings, you may not need a channel manager yet. The moment you add a second channel, the risk of a double booking, and the cancellation penalties that come with it, makes one worth having." },
      { h2: "What to look for when choosing one" },
      { ol: [
        "**The channels you use.** Airbnb, Booking.com and Vrbo are the essentials for most UK hosts; check direct bookings are supported too.",
        "**Clear pricing.** Most charge per listing or per property each month. Watch for setup fees, base fees and add-ons that aren't in the headline price.",
        "**What comes with it.** Cleaning schedules, maintenance, guest messaging and owner statements can save you paying for several separate tools.",
        "**Duplicate listings and rooms.** If you list one home more than once, or let a house room by room, check how those are priced and handled.",
        "**Support and set-up.** Moving calendars over should take hours, not weeks, and you shouldn't lose any bookings along the way.",
      ] },
      { h2: "How TrustiHost handles it" },
      { p: "TrustiHost's [Channel Manager](/platform/channels) keeps Airbnb, Booking.com, Vrbo and your direct bookings in one calendar, flags any overlap, and feeds every booking straight into [cleaning](/platform/cleaning) and [maintenance](/platform/maintenance). Pricing is per listing with no setup fee; see the [packages](/#pricing)." },
    ],
  },
  {
    slug: "avoid-double-bookings-airbnb-booking-com",
    title: "How to Avoid Double Bookings on Airbnb and Booking.com",
    description: "Why double bookings happen when you list on Airbnb and Booking.com, and the practical steps UK hosts can take to stop them for good.",
    excerpt: "Why they happen, what they cost you, and a step-by-step routine to stop them.",
    category: "Operations",
    published: "2026-12-11",
    minutes: 5,
    cta: { text: "Stop double bookings with TrustiHost", href: "/platform/channels" },
    body: [
      { p: "A double booking is one of the most stressful things that can happen to a host. Someone has to be moved or cancelled, the booking site may charge you a penalty or lower your ranking, and you risk a bad review. The good news: almost every double booking has the same few causes, and all of them can be fixed." },
      { h2: "Why double bookings happen" },
      { ul: [
        "**Calendar delays.** Booking sites refresh shared calendar links every so often, not instantly. Two bookings for the same nights can arrive in that gap.",
        "**A calendar that isn't connected.** A new listing, a direct booking taken over the phone, or an owner's own stay that was never added to the other sites.",
        "**Blocked dates that don't travel.** Blocking nights on one site doesn't block them anywhere else unless something carries that change across.",
        "**Duplicate listings of the same home.** Listing one property more than once on the same site can win more bookings, but only one guest can stay at a time.",
      ] },
      { h2: "A routine that prevents them" },
      { ol: [
        "**Keep one source of truth.** Every booking, block and owner stay goes into one calendar, which feeds every site.",
        "**Connect every channel, including direct bookings.** If a booking can arrive from somewhere, that somewhere must be connected.",
        "**Use direct connections where you can.** They update far faster than calendar links, which shrinks the window for clashes.",
        "**Check for overlaps daily.** A good tool flags clashes the moment they appear, so you can act before the guest arrives.",
        "**Group duplicate listings as one home.** So a booking on one copy blocks the others, and you can choose which overlapping booking to keep.",
      ] },
      { tip: "If you do get a double booking, act fast: contact the guest whose booking you'll move, offer a comparable alternative, and handle the cancellation through the booking site so it's on record. Speed and honesty protect your reviews." },
      { h2: "Duplicate listings: keep the booking that earns the most" },
      { p: "Some hosts list the same home more than once to appear in more searches. When bookings on two copies overlap, you have to cancel one. Rather than keeping whichever came first, it's worth comparing them: a longer stay can beat two short ones once cleaning costs are counted. TrustiHost's Best Bookings tool does this for you, picking the set of stays that earns the most and helping you pass the rest to other hosts." },
      { h2: "The short version" },
      { p: "Connect every channel to one calendar, prefer direct connections over calendar links, and check for clashes every day. A [channel manager](/blog/what-is-a-channel-manager) does all three automatically." },
    ],
  },
  {
    slug: "holiday-let-cleaning-checklist",
    title: "Holiday Let Cleaning Checklist: A Room-by-Room Turnover Guide",
    description: "A practical, room-by-room cleaning checklist for holiday lets and short-lets, plus how to schedule cleaners and check every turnover.",
    excerpt: "A room-by-room checklist your cleaners can follow, and how to make every turnover consistent.",
    category: "Operations",
    published: "2026-12-11",
    minutes: 7,
    cta: { text: "Run your cleans with TrustiHost", href: "/platform/cleaning" },
    body: [
      { p: "Cleanliness is one of the things guests mention most in reviews, good and bad. A consistent turnover, done the same way every time whoever is cleaning, is the simplest way to protect your ratings. Use this checklist as a starting point and adapt it to each property." },
      { h2: "Before you start" },
      { ul: [
        "Check the time of the next check-in, so you know how long you have.",
        "Look for anything left behind, damage or missing items, and photograph it before cleaning.",
        "Open windows to air the property, and strip all beds first so linen can go straight into the wash.",
      ] },
      { h2: "Kitchen" },
      { ul: [
        "Empty and wipe the fridge, freezer and microwave; throw away anything left by guests.",
        "Run and empty the dishwasher; check every cupboard for dirty crockery.",
        "Clean the hob, oven front, splashback, sink and taps; descale the kettle when needed.",
        "Wipe every worktop, handle and switch; empty and clean the bins and put in new liners.",
        "Restock the basics: dishwasher tablets, washing-up liquid, sponges, bin bags, tea, coffee, sugar, salt and pepper.",
      ] },
      { h2: "Bathrooms" },
      { ul: [
        "Clean and disinfect the toilet, including behind the seat and around the base.",
        "Clean the shower, bath, screen and tiles; clear the drain of hair.",
        "Polish mirrors, taps and chrome; wipe light switches and door handles.",
        "Fresh towels, bath mat, toilet roll (plus a spare), hand soap and any toiletries you provide.",
      ] },
      { h2: "Bedrooms" },
      { ul: [
        "Make beds with fresh, ironed linen; check mattress protectors and replace if marked.",
        "Check under beds and in drawers and wardrobes for anything left behind.",
        "Dust surfaces, bedside lamps and headboards; make sure hangers are in every wardrobe.",
      ] },
      { h2: "Living areas and the rest of the home" },
      { ul: [
        "Vacuum and mop every floor, including under sofas and rugs.",
        "Plump cushions, fold throws, and check the TV remote works.",
        "Dust skirting boards, shelves and windowsills; clean glass on doors.",
        "Check heating, hot water, Wi-Fi and smoke alarms are working.",
        "Put the welcome information, Wi-Fi details and house rules back where guests will find them.",
      ] },
      { h2: "Before you leave" },
      { ol: [
        "Walk through every room one last time, as if you were the guest arriving.",
        "Record a short before-and-after video or photos, so any problem is easy to prove later.",
        "Report anything broken or running low straight away, so it can be fixed before the guest arrives.",
        "Lock up and confirm the clean is finished, so the host knows the property is ready.",
      ] },
      { tip: "Give each property its own version of this checklist. A cottage with a log burner and a city flat with a balcony need different steps, and cleaners work faster when the list matches the home in front of them." },
      { h2: "Scheduling cleans without the spreadsheet" },
      { p: "The hard part of cleaning is often not the cleaning but the scheduling: knowing who is cleaning where, and making sure late bookings and cancellations reach the rota. TrustiHost's [Cleaner Manager](/platform/cleaning) creates a clean from every check-out automatically, sends cleaners their jobs and checklists, and records [video inspections](/platform/inspections) of each turnover." },
    ],
  },
  {
    slug: "hospitable-vs-hostaway-pricing-uk",
    title: "Hospitable vs Hostaway vs TrustiHost: Pricing Compared for UK Hosts (2026)",
    description: "How Hospitable, Hostaway and TrustiHost charge for short-let software in 2026: per property, per listing, base fees and setup fees, with worked examples.",
    excerpt: "Per property, per listing, base fees and setup fees: what you'd really pay, with worked examples.",
    category: "Comparisons",
    published: "2026-12-11",
    minutes: 6,
    cta: { text: "See TrustiHost packages", href: "/#pricing" },
    body: [
      { p: "Short-let software is priced in very different ways, which makes comparing it harder than it should be. Some tools charge a base fee plus a price for each property; others quote per listing; some add a one-off setup fee. This guide lays the models side by side so you can work out what you'd really pay." },
      { tip: "Prices change often and some providers don't publish theirs. Figures for other providers below are based on their public pricing and independent reviews as of December 2026, converted roughly to pounds. Always check the provider's own site before deciding." },
      { h2: "How each one charges" },
      { table: {
        head: ["", "How it's priced", "Base fee", "Setup fee"],
        rows: [
          ["Hospitable", "Monthly plan plus a fee per extra property (varies by plan)", "Yes: plans start around $29–$99 a month", "No"],
          ["Hostaway", "Quoted per listing per month; reviews report roughly $25–$50 per listing", "Quote-based", "Often reported, roughly $100–$1,000"],
          ["TrustiHost", `Per home per month: £${P.starter} Starter, £${P.pro} Pro, £${P.complete} Complete`, "No", "No"],
        ],
        note: "Hospitable and Hostaway figures in US dollars as published or reported; TrustiHost prices in pounds, VAT may apply.",
      } },
      { h2: "Duplicate listings and rooms" },
      { p: "This is where pricing models differ most for UK hosts. If you list the same home more than once, or let a house room by room, some tools charge every listing as if it were a separate property." },
      { ul: [
        "**Hospitable** bills per property and lets you merge listings of the same unit from different sites into one property. Separate units in the same building are separate properties.",
        `**TrustiHost** charges duplicate listings of one home a fixed £${DUPLICATE_PENCE / 100} each. A house let room by room pays for each room and nothing for the building: £${ROOM.starter} a room on Starter, £${ROOM.pro} on Pro, and a lower £${ROOM.complete} a room on Complete. Duplicate listings are checked automatically, so the lower price only applies to genuine duplicates.`,
      ] },
      { h2: "Worked example: 5 homes" },
      { p: `A host with five separate homes on monthly billing would pay £${5 * P.pro} a month on TrustiHost Pro (5 × £${P.pro}), with no base or setup fee. On a plan with a base fee, the total depends on how many properties the base fee covers and the price for each extra one, so it's worth working out your own number from the provider's current price list.` },
      { h2: "Worked example: a six-bedroom house let room by room" },
      { p: `On TrustiHost Pro, each room is charged like a listing: 6 × £${ROOM.pro} = £${6 * ROOM.pro} a month. On Complete, rooms cost £${ROOM.complete} instead of £${P.complete}: 6 × £${ROOM.complete} = £${6 * ROOM.complete} a month, AI tools included. There's no extra charge for the house itself.` },
      { h2: "What's included matters as much as the price" },
      { p: "A cheaper channel manager can cost more overall if you then pay separately for cleaning schedules, maintenance tracking, guest messaging or owner statements. Make a list of the tools you use today and what each costs, and compare the total." },
      { p: "TrustiHost includes the [Channel Manager](/platform/channels) on every package, adds [cleaning](/platform/cleaning) and [maintenance](/platform/maintenance) on Pro, and adds Host Connect with AI-drafted guest replies on Complete. Try your own numbers in the [price calculator](/#pricing)." },
    ],
  },
  {
    slug: "letting-a-house-room-by-room",
    title: "Letting a House Room by Room on Airbnb: How to Manage It and Price It",
    description: "How UK hosts manage a house let room by room on Airbnb and Booking.com: calendars, cleaning shared spaces, house rules, pricing and software costs.",
    excerpt: "Calendars, shared spaces, house rules and pricing for houses let one room at a time.",
    category: "Guides",
    published: "2026-12-11",
    minutes: 6,
    cta: { text: "Room-by-room pricing on TrustiHost", href: "/#pricing" },
    body: [
      { p: "Letting a house room by room can earn more than letting it as a whole, especially in cities and near universities, hospitals and business parks. It also brings more guests, more turnovers and more ways for things to go wrong. Here's how hosts keep it running smoothly." },
      { tip: "Before you start, check the rules that apply to your property: your mortgage or lease, your local council's licensing and planning rules, fire safety requirements, and your insurance. Rules differ between councils and between room lets and whole-home lets, so get advice for your area." },
      { h2: "One listing per room, one calendar per room" },
      { p: "Each room needs its own listing and its own calendar, because each one can be booked separately. Keep them grouped under the house, so you can see at a glance which rooms are full tonight and plan cleaning around them." },
      { h2: "Cleaning shared spaces" },
      { ul: [
        "Clean each room on its own check-out, like any other turnover.",
        "Schedule kitchens, bathrooms and hallways on a fixed rhythm (for example every two or three days) as well as whenever a room turns over.",
        "Keep a running list of shared supplies (toilet roll, bin bags, cleaning products) and check it on every visit.",
      ] },
      { h2: "House rules guests actually read" },
      { ul: [
        "Quiet hours, and whether guests may have visitors.",
        "How the kitchen works: labelled shelves, washing up straight after use.",
        "Bins and recycling days.",
        "How to report a problem, ideally by scanning a QR code in the room so it reaches you, with photos, straight away.",
      ] },
      { h2: "Pricing your rooms" },
      { p: "Price each room on its own merits: size, private or shared bathroom, natural light and noise. Compare with similar rooms nearby on the same sites, and adjust for weekdays and weekends if you see business travellers during the week." },
      { h2: "What software costs for room lets" },
      { p: `Software pricing can quietly eat into room-let profits. On TrustiHost, a house let room by room pays for each room and nothing for the building: £${ROOM.starter} a room on Starter, £${ROOM.pro} on Pro, or £${ROOM.complete} on Complete (where a whole home is £${P.complete}). A six-bedroom house is £${6 * ROOM.pro} a month on Pro or £${6 * ROOM.complete} on Complete. Over ${ROOM_QUOTE_OVER} rooms, [get in touch](mailto:hello@trustihost.com) for a quote.` },
    ],
  },
  {
    slug: "landlord-statements-guide",
    title: "Monthly Landlord Statements for Short-Let Managers: What to Include",
    description: "What a clear monthly landlord statement includes for short-let and serviced-accommodation managers, and how to produce them without spreadsheets.",
    excerpt: "The figures owners want to see each month, and how to send statements without spreadsheets.",
    category: "Growth",
    published: "2026-12-11",
    minutes: 5,
    cta: { text: "See TrustiHost for property managers", href: "/solutions/property-managers" },
    body: [
      { p: "If you manage short-lets on behalf of property owners, the monthly statement is often the only part of your work they see in detail. A clear, consistent statement builds trust and cuts down the questions. A confusing one does the opposite." },
      { h2: "What to include" },
      { ol: [
        "**Every stay in the month:** guest name or reference, dates, number of nights and the booking site.",
        "**What each stay paid:** the amount received from the booking site for that stay.",
        "**Your management fee:** the percentage and the amount, so the owner can check the maths.",
        "**Costs passed on:** cleaning, laundry, repairs or supplies, with a short description of each.",
        "**The owner's share:** what they receive for the month, and when it will be paid.",
        "**A short summary:** nights booked out of nights available, and how the month compares with last year.",
      ] },
      { h2: "Stays that cross into the next month" },
      { p: "Agree how you'll treat a stay from 28 March to 4 April and stick to it. Common approaches are to count it in the month the guest checks in, or to split it by nights. Splitting by nights gives the fairest picture of each month, but whatever you choose, use it every time and say so on the statement." },
      { h2: "Give owners a portal, not just a PDF" },
      { p: "Owners increasingly expect to see who's staying and what each stay paid whenever they like, not just once a month. A private owner portal answers most of the questions you'd otherwise get by phone or email." },
      { tip: "Send statements on the same day every month. Owners notice consistency, and it gives you a fixed deadline for chasing any missing booking amounts." },
      { h2: "How TrustiHost helps" },
      { p: "TrustiHost's landlord portal shows each owner their stays, what each paid, cleaning and maintenance, and monthly statements, which are produced automatically when the month ends. See how it fits [property managers](/solutions/property-managers) and [compare packages](/#pricing)." },
    ],
  },
];

export const postBySlug = (slug: string) => POSTS.find((p) => p.slug === slug);

/** Turns "**bold**" and "[text](/link)" in a line into pieces for rendering. */
export type Piece = { t: string; b?: boolean; href?: string };
export function pieces(line: string): Piece[] {
  const out: Piece[] = [];
  const re = /\*\*(.+?)\*\*|\[(.+?)\]\((.+?)\)/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push({ t: line.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: m[1], b: true } : { t: m[2], href: m[3] });
    last = re.lastIndex;
  }
  if (last < line.length) out.push({ t: line.slice(last) });
  return out;
}

export const dateLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
