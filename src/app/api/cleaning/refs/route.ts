import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str, readPhotos } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { cleaningDb, requireCleaningPlan, roomRefs } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

async function forProperty(accountId: string, propertyId: string) {
  const props = await accountProperties(accountId);
  if (!props.some((p) => p.id === propertyId)) bad("Choose one of your properties.", 404);
  return cleaningDb(accountId);
}

/** The picture-perfect photo for each room at a property (Ghost Frames). */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const propertyId = new URL(req.url).searchParams.get("propertyId") || "";
  const t = await forProperty(me.account_id, propertyId);
  return json({ refs: await roomRefs(t, me.account_id, propertyId) });
});

/** Admin sets (or replaces) a room's picture-perfect photo. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const form = await req.formData().catch(() => bad("Send the photo as a form."));
  const propertyId = str(form.get("propertyId"), 40, "Property");
  const section = str(form.get("section"), 60, "Room");
  const [p] = await readPhotos(form, "photo", 1);
  if (!p) bad("Add a photo.");
  const t = await forProperty(me.account_id, propertyId);
  await t`insert into room_refs (property_id, section, mime, data) values (${propertyId}, ${section}, ${p.mime}, ${p.data})
    on conflict (property_id, section) do update set mime = excluded.mime, data = excluded.data, updated_at = now()`;
  return json({ refs: await roomRefs(t, me.account_id, propertyId) }, 201);
});

/** Admin removes a room's picture-perfect photo (cleaners then don't need a Ghost Frame photo for that room). */
export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const q = new URL(req.url).searchParams;
  const propertyId = q.get("propertyId") || "", section = q.get("section") || "";
  const t = await forProperty(me.account_id, propertyId);
  await t`delete from room_refs where property_id = ${propertyId} and section = ${section}`;
  return json({ refs: await roomRefs(t, me.account_id, propertyId) });
});
