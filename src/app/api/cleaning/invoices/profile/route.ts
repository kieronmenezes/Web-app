import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { profileOf, saveProfile } from "@/lib/invoices";

export const dynamic = "force-dynamic";

/** A cleaner's business details for their invoices: logo, colour, address, bank details and so on. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true });
  if (!me.cleaning_only) bad("Only cleaners have invoice details.", 403);
  return json({ profile: await profileOf(me) });
});

export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  if (!me.cleaning_only) bad("Only cleaners have invoice details.", 403);
  const b = await req.json().catch(() => ({}));
  return json({ profile: await saveProfile(me, b ?? {}) });
});
