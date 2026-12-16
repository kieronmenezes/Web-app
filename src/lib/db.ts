import postgres from "postgres";
import { ConfigError } from "./errors";

/**
 * Database access. Uses DATABASE_URL (Neon, Supabase or any Postgres).
 * Tables are created automatically on first use, so there is no separate migration step.
 */

declare global {
  // eslint-disable-next-line no-var
  var __thDb: ReturnType<typeof postgres> | undefined;
  // eslint-disable-next-line no-var
  var __thMigrated: Promise<void> | undefined;
}

/**
 * Finds the database address. Vercel's Neon integration may name it DATABASE_URL, POSTGRES_URL,
 * or "<PREFIX>_DATABASE_URL" / "<PREFIX>_POSTGRES_URL" when a custom prefix was chosen; it also sets PG* parts.
 */
export function databaseUrl(): string | undefined {
  const env = process.env;
  const direct = env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || env.NEON_DATABASE_URL;
  if (direct) return direct;
  const keys = Object.keys(env).sort();
  const pick = (re: RegExp) => keys.find((k) => re.test(k) && /^postgres(ql)?:\/\//.test(env[k] || ""));
  const named = pick(/_DATABASE_URL$/) || pick(/_POSTGRES_URL$/) || pick(/(^|_)(DATABASE|POSTGRES)_URL_UNPOOLED$/);
  if (named) return env[named];
  if (env.PGHOST && env.PGUSER && env.PGPASSWORD) {
    const db = env.PGDATABASE || "neondb";
    return `postgresql://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}/${encodeURIComponent(db)}?sslmode=require`;
  }
  return undefined;
}

function connect() {
  const url = databaseUrl();
  if (!url) throw new ConfigError("Setup isn't finished: the database isn't connected to this deployment. In Vercel, open Storage, connect the Neon database to this project for Production and Preview, then redeploy.");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || url.includes("host=/");
  return postgres(url, {
    max: 5,
    prepare: false, // works with connection poolers (Neon, Supabase pooler)
    ssl: local ? false : "require",
    idle_timeout: 20,
    onnotice: () => {},
  });
}

export function sql() {
  if (!globalThis.__thDb) globalThis.__thDb = connect();
  return globalThis.__thDb;
}

const SCHEMA = `
create table if not exists properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  city text not null default '',
  address text not null default '',
  notes text not null default '',
  hostaway_id text unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists technicians (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  phone text not null default '',
  password_hash text not null,
  is_admin boolean not null default false,
  receive_alerts boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists issues (
  id uuid primary key default gen_random_uuid(),
  ref serial,
  property_id uuid not null references properties(id),
  guest_name text not null,
  guest_phone text not null default '',
  guest_lang text not null default 'en',
  guest_token_hash text not null,
  category text not null,
  title text not null,
  description text not null,
  description_en text,
  severity text not null default 'routine',
  status text not null default 'troubleshooting',
  ai_pending boolean not null default false,
  entry_permission text,
  availability text,
  assigned_tech_id uuid references technicians(id),
  fix_note text,
  fix_parts text,
  fix_cost numeric(10,2),
  rating int,
  rating_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  escalated_at timestamptz,
  assigned_at timestamptz,
  closed_at timestamptz
);
create index if not exists issues_status_idx on issues(status);
create index if not exists issues_property_idx on issues(property_id);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  role text not null,            -- guest | ai | staff | system
  tech_id uuid references technicians(id),
  body text not null,            -- as written
  body_en text,                  -- English for the team (null when body is English)
  body_guest text,               -- guest's language (null when body is already in it)
  created_at timestamptz not null default now()
);
create index if not exists messages_issue_idx on messages(issue_id, created_at);

create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  kind text not null default 'report', -- report | fix
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists photos_issue_idx on photos(issue_id);

create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references issues(id) on delete cascade,
  kind text not null default 'report',
  pathname text not null unique,
  url text not null,
  access text not null,
  content_type text not null,
  size bigint not null default 0,
  poster_photo_id uuid references photos(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists videos_issue_idx on videos(issue_id);

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_owner boolean not null default false,       -- the TrustiHost account itself: never billed
  plan_status text not null default 'incomplete', -- incomplete | trialing | active | past_due | canceled | unpaid
  trial_ends_at timestamptz,
  period_ends_at timestamptz,
  cancel_at timestamptz,
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_item_id text,
  billed_quantity int,
  had_trial boolean not null default false,
  synced_at timestamptz,
  alert_calls boolean not null default false,     -- phone-call alerts (owner account only by default)
  hostaway_account_id text,
  hostaway_api_key_enc text,
  created_at timestamptz not null default now()
);
alter table properties add column if not exists account_id uuid references accounts(id);
alter table technicians add column if not exists account_id uuid references accounts(id);
create index if not exists properties_account_idx on properties(account_id);
create index if not exists technicians_account_idx on technicians(account_id);
alter table properties drop constraint if exists properties_hostaway_id_key;
create unique index if not exists properties_account_hostaway_idx on properties(account_id, hostaway_id);

-- Everything created before accounts existed belongs to the TrustiHost owner account.
do $$
declare a uuid;
begin
  if exists (select 1 from technicians where account_id is null) or exists (select 1 from properties where account_id is null) then
    select id into a from accounts where is_owner limit 1;
    if a is null then
      insert into accounts (name, is_owner, plan_status, alert_calls) values ('TrustiHost', true, 'active', true) returning id into a;
    end if;
    update technicians set account_id = a where account_id is null;
    update properties set account_id = a where account_id is null;
  end if;
end $$;

alter table accounts add column if not exists db_name text;
alter table accounts add column if not exists subdomain text;
alter table accounts add column if not exists contact_phone text;
alter table accounts add column if not exists emergency_phone text;
alter table accounts add column if not exists alert_mode text not null default 'all';
create unique index if not exists accounts_subdomain_idx on accounts(subdomain);

-- Directory of reports so a guest's link finds the right account's database.
create table if not exists issue_index (
  issue_id uuid primary key,
  account_id uuid not null references accounts(id) on delete cascade
);
insert into issue_index (issue_id, account_id)
  select i.id, p.account_id from issues i join properties p on p.id = i.property_id
  where p.account_id is not null and not exists (select 1 from issue_index x where x.issue_id = i.id);

-- Hosts who asked to hear when a portal that isn't built yet is ready.
create table if not exists portal_interest (
  account_id uuid not null references accounts(id) on delete cascade,
  portal text not null,
  tech_id uuid,
  created_at timestamptz not null default now(),
  primary key (account_id, portal)
);

-- Packages: which plan a host is on and the per-listing price they signed up at.
alter table accounts add column if not exists plan_tier text;
alter table accounts add column if not exists price_pence int;
update accounts set price_pence = 250 where price_pence is null and stripe_subscription_id is not null; -- signed up before packages existed

-- When each team member last signed in, for the owner's usage figures.
alter table technicians add column if not exists last_login_at timestamptz;

-- Website-wide settings the TrustiHost owner can change (e.g. the Calendly booking link).
create table if not exists site_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

-- People who asked for a demo on the website.
create table if not exists demo_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text not null default '',
  company text not null default '',
  listings int,
  best_time text not null default '',
  message text not null default '',
  created_at timestamptz not null default now()
);

-- People who asked to hear when a package (Starter) opens.
create table if not exists waitlist (
  id uuid primary key default gen_random_uuid(),
  plan text not null,
  name text not null,
  email text not null,
  company text not null default '',
  listings int,
  created_at timestamptz not null default now(),
  unique (plan, email)
);

-- Secret token in each property's Channel Manager export links.
alter table properties add column if not exists feed_token text;
create unique index if not exists properties_feed_token_idx on properties(feed_token);

-- Team members who do turnover cleans (they see the Cleaning Portal first).
alter table technicians add column if not exists is_cleaner boolean not null default false;
alter table technicians add column if not exists cleaning_only boolean not null default false;
-- A handyman or maintenance company: signs in to Maintenance only. own_jobs_only: sees just the jobs given to them.
alter table technicians add column if not exists maintenance_only boolean not null default false;
alter table technicians add column if not exists own_jobs_only boolean not null default false;
alter table technicians add column if not exists password_changed_at timestamptz;
alter table technicians add column if not exists email_verified_at timestamptz;

-- Monthly (no commitment) or annual billing.
alter table accounts add column if not exists billing_interval text not null default 'month';
-- Each host's own Twilio WhatsApp connection (the auth token is stored encrypted).
alter table accounts add column if not exists wa_sid text;
alter table accounts add column if not exists wa_token_enc text;
alter table accounts add column if not exists wa_number text;
alter table accounts add column if not exists wa_last_hook_at timestamptz;  -- last time Twilio contacted TrustiHost
alter table accounts add column if not exists wa_last_hook text;            -- ok | signature | wrong_account
create unique index if not exists accounts_wa_number_idx on accounts(wa_number) where wa_number is not null;
-- Each host's own Repull connection (Airbnb, Booking.com, Vrbo and more). The API key is stored encrypted.
alter table accounts add column if not exists repull_api_key_enc text;
alter table accounts add column if not exists repull_hook_token text;     -- secret part of the host's private update link
alter table accounts add column if not exists repull_webhook_id text;
alter table accounts add column if not exists repull_synced_at timestamptz;
alter table accounts add column if not exists repull_error text;
create unique index if not exists accounts_repull_hook_idx on accounts(repull_hook_token) where repull_hook_token is not null;
alter table accounts add column if not exists repull_workspace_id text;
alter table accounts add column if not exists ai_drafts boolean not null default true;
alter table accounts add column if not exists auto_archive boolean not null default true; -- declined / cancelled / expired conversations go straight to Archived
alter table accounts add column if not exists auto_first_reply boolean not null default false; -- instant reply to a guest's first enquiry
alter table accounts add column if not exists auto_first_text text;
alter table accounts add column if not exists auto_first_since timestamptz;
alter table accounts add column if not exists checkin_msg boolean not null default false; -- check-in message with the repair link
alter table accounts add column if not exists checkin_msg_text text;
alter table accounts add column if not exists checkin_msg_at text;
alter table accounts add column if not exists checkin_msg_since timestamptz; -- AI drafts replies to guests (the host approves each one)
alter table accounts add column if not exists repull_push_calendar boolean not null default true; -- false: TrustiHost never writes to the booking sites' calendars
alter table accounts add column if not exists stripe_room_item_id text;   -- the fixed-price rooms item
alter table accounts add column if not exists billed_rooms int;
alter table accounts add column if not exists listings_checked_at timestamptz;
-- What the host chose to pay for (sign-up or Billing). The bill is the larger of this and the listings actually live.
alter table accounts add column if not exists paid_homes int not null default 0;
alter table accounts add column if not exists paid_rooms int not null default 0;
alter table accounts add column if not exists paid_dups int not null default 0;
alter table properties add column if not exists home_group uuid;
-- Same-home checks for cheaper listings: a Best Bookings home ('home', key = group id) or a building let room by room
-- ('building', key = lower(trim(building))). flag = why the checks think they're separate homes; decision = TrustiHost's ruling.
create table if not exists listing_reviews (
  account_id uuid not null,
  kind text not null,
  key text not null,
  flag text,
  flagged_at timestamptz,
  decision text not null default 'auto', -- auto | approved | rejected
  decided_at timestamptz,
  checked_at timestamptz not null default now(),
  primary key (account_id, kind, key)
);
-- Back-billing: when the cheaper price started, and how much of the gap has already been added to the host's bill.
alter table listing_reviews add column if not exists created_at timestamptz not null default now();
alter table listing_reviews add column if not exists backbilled_until timestamptz;
alter table listing_reviews add column if not exists backbilled_pence int not null default 0;
alter table listing_reviews add column if not exists backbilled_at timestamptz;
alter table accounts add column if not exists stripe_extra_item_id text;   -- the £10 duplicates-and-rooms item on the host's subscription
alter table accounts add column if not exists billed_extra int;   -- the host's own sub-workspace on TrustiHost's platform key
create unique index if not exists accounts_repull_ws_idx on accounts(repull_workspace_id) where repull_workspace_id is not null;
alter table properties add column if not exists repull_id text;
create unique index if not exists properties_account_repull_idx on properties(account_id, repull_id);

-- Short stay code guests can type instead of scanning the QR code (e.g. K7PM).
create or replace function th_code() returns text language sql volatile as $f$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 4)
$f$;
alter table properties add column if not exists code text;
create unique index if not exists properties_code_idx on properties(code);
do $$ declare r record; begin
  for r in select id from properties where code is null loop
    loop
      begin update properties set code = th_code() where id = r.id; exit;
      exception when unique_violation then null; end;
    end loop;
  end loop;
end $$;
alter table properties alter column code set default th_code();

-- Listings are whole homes ('property') or rooms in a hotel, B&B or shared house ('room').
-- Rooms carry the building they're in, so they can be grouped and added in bulk (Room 101-110).
alter table properties add column if not exists kind text not null default 'property';
alter table properties add column if not exists building text not null default '';
-- Tags for grouping listings on the Calendar (e.g. a street or building).
alter table properties add column if not exists tags text[] not null default '{}';
-- One QR code and stay code per building, for hosts who let rooms: guests scan it, then tap their room.
create table if not exists buildings (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null,
  slug text not null unique,
  code text not null unique default th_code(),
  created_at timestamptz not null default now()
);
create unique index if not exists buildings_account_name_idx on buildings(account_id, lower(name));

-- Guests who gave a mobile number: their texts in reply go to their latest report.
create table if not exists guest_threads (
  issue_id uuid primary key,
  account_id uuid not null,
  phone text not null,
  created_at timestamptz not null default now()
);
create index if not exists guest_threads_phone_idx on guest_threads(phone, created_at desc);
alter table issues add column if not exists guest_seen_at timestamptz;

create table if not exists alerts (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid references issues(id) on delete cascade,
  tech_id uuid references technicians(id) on delete set null,
  channel text not null,   -- sms | call
  status text not null,    -- sent | failed | skipped
  detail text,
  created_at timestamptz not null default now()
);

-- A cleaner can work for several hosts: each host has its own cleaning-only login row for them, sharing one email.
-- Hosts' own logins still need an email nobody else uses.
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'technicians_email_key') then
    create unique index if not exists technicians_email_main_idx on technicians (lower(email)) where not cleaning_only;
    create unique index if not exists technicians_email_crew_idx on technicians (account_id, lower(email)) where cleaning_only;
    alter table technicians drop constraint technicians_email_key;
  end if;
exception when others then raise notice 'technicians email index: %', sqlerrm;
end $$;

-- Maintenance companies can work for several hosts too: one maintenance-only login per host, sharing one email.
do $$ begin
  if not exists (select 1 from pg_indexes where indexname = 'technicians_email_host_idx') then
    create unique index technicians_email_host_idx on technicians (lower(email)) where not cleaning_only and not maintenance_only;
    create unique index if not exists technicians_email_maint_idx on technicians (account_id, lower(email)) where maintenance_only;
    drop index if exists technicians_email_main_idx;
  end if;
exception when others then raise notice 'technicians maintenance email index: %', sqlerrm;
end $$;
create index if not exists technicians_email_idx on technicians (lower(email));

-- Owner Portal → Leads: businesses TrustiHost wants to win (found by the lead-gen agents, added by hand, or from demo requests).
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  segment text not null default 'A',            -- A property manager | B individual host
  source text not null default '',              -- e.g. Samuel Leeds community, Web search, Website demo request
  business_name text not null,
  company_number text not null default '',
  legal_form text not null default 'unknown',   -- ltd | llp | plc | sole_trader | partnership | unknown
  website text not null default '',
  domain text not null default '',
  town text not null default '',
  listings int,
  competitor text not null default '',
  competitor_confidence text not null default 'unknown',
  competitor_evidence text not null default '',
  contact_name text not null default '',
  contact_role text not null default '',
  contact_email text not null default '',
  contact_phone text not null default '',
  contact_source text not null default '',
  linkedin text not null default '',
  score int,
  tier text not null default '',
  pains text not null default '',
  status text not null default 'new',
  next_step text not null default '',
  follow_up_on date,
  owner_name text not null default '',
  notes text not null default '',
  last_contacted_at timestamptz,
  demo_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists leads_domain_idx on leads (domain) where domain <> '';
create index if not exists leads_status_idx on leads (status, updated_at desc);
create table if not exists lead_drafts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  kind text not null default 'email',           -- email1 | email2 | email3 | linkedin | call | post
  subject text not null default '',
  body text not null default '',
  compliance text not null default '',          -- PASS | PASS with edits … | BLOCKED: …
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lead_drafts_lead_idx on lead_drafts (lead_id, created_at);
create table if not exists lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  kind text not null default 'note',            -- note | status | sent | import | edit
  text text not null default '',
  by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists lead_events_lead_idx on lead_events (lead_id, created_at desc);
-- "How did you hear about us?" on the website's demo form.
alter table demo_requests add column if not exists heard_from text not null default '';
`;

/** The database address or password is wrong (not a passing hiccup). */
function badSetup(e: unknown) {
  const x = e as { code?: string; message?: string };
  return /ENOTFOUND|EAI_AGAIN|28P01|28000|3D000/.test(String(x?.code ?? "")) || /password authentication failed|does not exist|getaddrinfo|invalid connection string/i.test(String(x?.message ?? ""));
}

export async function db() {
  const s = sql();
  if (!globalThis.__thMigrated) {
    globalThis.__thMigrated = (async () => {
      // A database that's waking up, or another server starting at the same moment, can make the first try fail:
      // try again a few times before giving up.
      for (let attempt = 0; ; attempt++) {
        try {
          await s.unsafe("create extension if not exists pgcrypto").catch(() => {});
          await s.unsafe(SCHEMA);
          return;
        } catch (e) {
          if (attempt >= 3 || badSetup(e)) throw e;
          await new Promise((r) => setTimeout(r, [400, 1200, 2500][attempt]));
        }
      }
    })().catch((e) => {
      globalThis.__thMigrated = undefined;
      console.error("database setup failed", e);
      const why = (e as Error)?.message ?? String(e);
      // Not written to the error log: that needs this same database, and trying would loop while it is down.
      void why;
      // Only a wrong address or password is a setup problem; anything else is a brief hiccup, worded for hosts.
      if (badSetup(e)) throw new ConfigError("The app can't reach its database. Check that DATABASE_URL in Vercel is the Neon connection string, then redeploy.");
      throw new ConfigError("TrustiHost couldn't load just now. Please try again in a moment.");
    });
  }
  await globalThis.__thMigrated;
  return s;
}
