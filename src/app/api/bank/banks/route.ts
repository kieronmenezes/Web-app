import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { ukBanks } from "@/lib/banking";

export const dynamic = "force-dynamic";

/** UK banks you can connect. */
export const GET = handle(async () => {
  await requireStaff(true);
  return json({ banks: (await ukBanks()).map((b) => ({ name: b.name, logo: b.logo ?? null, business: (b.psu_types ?? ["personal", "business"]).includes("business"), personal: (b.psu_types ?? ["personal"]).includes("personal"), beta: !!b.beta })) });
});
