import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { cdb, requireProfile, publicProfiles, stripProfile, reviewsAbout } from "@/lib/connect";

export const dynamic = "force-dynamic";

/** Another host's profile and the reviews other hosts have left them. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ handle: string }> }) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const { handle: h } = await ctx.params;
  if (!/^[0-9a-f]{12}$/.test(h)) bad("Not found.", 404);
  const s = await cdb();
  const [p] = await s<{ account_id: string }[]>`select account_id from connect_profiles where handle = ${h} and agreed_at is not null`;
  if (!p) bad("Not found.", 404);
  const host = stripProfile((await publicProfiles(s, [p.account_id])).get(p.account_id));
  return json({ host, reviews: await reviewsAbout(s, p.account_id), me: p.account_id === me.account_id });
});
