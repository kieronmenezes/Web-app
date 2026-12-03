import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { cleaningDb, ensureTemplates, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

async function forProperty(me: { account_id: string }, propertyId: string) {
  const props = await accountProperties(me.account_id);
  if (!props.some((p) => p.id === propertyId)) bad("Choose one of your properties.", 404);
  const t = await cleaningDb(me.account_id);
  await ensureTemplates(t, propertyId);
  return t;
}

/** A property's cleaning checklist and supplies list. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const propertyId = new URL(req.url).searchParams.get("propertyId") || "";
  const t = await forProperty(me, propertyId);
  const checklist = await t`select section, label, kind, required from checklist_items where property_id = ${propertyId} order by position`;
  const inventory = await t`select id, name, par, unit from inventory_items where property_id = ${propertyId} order by position`;
  return json({ checklist, inventory });
});

/** Admin saves a property's checklist and supplies list (applies to cleans started from now on). */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const body = await req.json().catch(() => ({}));
  const propertyIds: string[] = Array.isArray(body.propertyIds) ? body.propertyIds : [str(body.propertyId, 40, "Property")];
  const checklist = Array.isArray(body.checklist) ? body.checklist.slice(0, 200) : bad("Send the checklist.");
  const inventory = Array.isArray(body.inventory) ? body.inventory.slice(0, 200) : bad("Send the supplies list.");
  const cl = checklist.map((c: Record<string, unknown>) => ({
    section: str(c.section, 60, "Room / section"), label: str(c.label, 200, "Task"),
    kind: ["check", "photo", "video"].includes(String(c.kind)) ? String(c.kind) : "check", required: c.required === true,
  }));
  const inv = inventory.map((i: Record<string, unknown>) => {
    const par = Number(i.par);
    if (!Number.isInteger(par) || par < 0 || par > 10000) bad(`Target level for "${String(i.name)}" must be a whole number.`);
    return { id: typeof i.id === "string" ? i.id : null, name: str(i.name, 80, "Item name"), par, unit: str(i.unit, 20, "Unit", false) };
  });
  for (const propertyId of propertyIds.slice(0, 500)) {
    const t = await forProperty(me, String(propertyId));
    await t.begin(async (tx) => {
      await tx`delete from checklist_items where property_id = ${propertyId}`;
      for (const [n, c] of cl.entries()) await tx`insert into checklist_items (property_id, section, label, kind, required, position) values (${propertyId}, ${c.section}, ${c.label}, ${c.kind}, ${c.required}, ${n})`;
      const keepIds = inv.map((i: { id: string | null }) => i.id).filter(Boolean);
      await tx`delete from inventory_items where property_id = ${propertyId} and not (id = any(${keepIds}))`;
      for (const [n, i] of inv.entries()) {
        const updated = i.id ? await tx`update inventory_items set name = ${i.name}, par = ${i.par}, unit = ${i.unit}, position = ${n} where id = ${i.id} and property_id = ${propertyId} returning id` : [];
        if (!updated.length) await tx`insert into inventory_items (property_id, name, par, unit, position) values (${propertyId}, ${i.name}, ${i.par}, ${i.unit}, ${n})`;
      }
    });
  }
  return json({ ok: true });
});
