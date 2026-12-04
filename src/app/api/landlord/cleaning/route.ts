import { handle, json } from "@/lib/http";
import { requireLandlord } from "@/lib/landlords";
import { landlordCleaning } from "@/lib/landlord-views";

export const dynamic = "force-dynamic";

/** Cleaning at the signed-in landlord's homes, if their property manager has shared it with them. */
export const GET = handle(async () => json(await landlordCleaning(await requireLandlord())));
