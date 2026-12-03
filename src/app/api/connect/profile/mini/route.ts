import { currentStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { cdb, publicProfiles } from "@/lib/connect";
import { levelFor } from "@/lib/connect-shared";
import { photoUrl } from "@/lib/connect";

export const dynamic = "force-dynamic";

/** For the sidebar: your photo, name and points. */
export const GET = handle(async () => {
  const me = await currentStaff();
  if (!me || me.cleaning_only) return json({ profile: null });
  const s = await cdb();
  const p = (await publicProfiles(s, [me.account_id])).get(me.account_id);
  if (!p) return json({ profile: null });
  return json({ profile: { name: p.display_name, photo: photoUrl(p.photo_key), points: p.points, level: levelFor(p.points).name } });
});
