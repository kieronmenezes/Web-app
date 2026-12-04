import { handle, json } from "@/lib/http";
import { requireLandlord } from "@/lib/landlords";
import { landlordMaintenance } from "@/lib/landlord-views";

export const dynamic = "force-dynamic";

/** Maintenance at the signed-in landlord's homes, if their property manager has shared it with them. */
export const GET = handle(async () => json(await landlordMaintenance(await requireLandlord())));
