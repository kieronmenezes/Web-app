import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { cdb, myProfile, publicProfiles, stripProfile } from "@/lib/connect";
import { redact } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const me = await requireStaff(true);
  const p = await myProfile(me.account_id);
  const s = await cdb();
  const pub = p ? stripProfile((await publicProfiles(s, [me.account_id])).get(me.account_id)) : null;
  const [{ hosts }] = await s<{ hosts: number }[]>`select count(*)::int as hosts from connect_profiles where not suspended`;
  const [{ open }] = await s<{ open: number }[]>`select count(*)::int as open from connect_listings where status = 'open' and check_in >= current_date`;
  return json({ profile: p, public: pub, network: { hosts, open }, suggested: me.account_name });
});

/** Join (or update your profile). Joining means agreeing to the Host Connect rules. */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const name = str(b.displayName, 60, "Trading name");
  if (redact(name).hidden) bad("Your trading name can't include contact details or links.");
  const bio = redact(str(b.bio, 500, "About you", false)).text;
  const cities = (Array.isArray(b.cities) ? b.cities : String(b.cities ?? "").split(","))
    .map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 12).map((c: string) => c.slice(0, 40));
  if (!cities.length) bad("Add at least one town or city you host in.");
  const existing = await myProfile(me.account_id);
  if (!existing && b.agree !== true) bad("Agree to the Host Connect rules to join.");
  const s = await cdb();
  await s`insert into connect_profiles (account_id, display_name, bio, cities) values (${me.account_id}, ${name}, ${bio}, ${cities})
    on conflict (account_id) do update set display_name = excluded.display_name, bio = excluded.bio, cities = excluded.cities`;
  return json({ ok: true });
});
