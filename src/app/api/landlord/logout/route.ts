import { handle, json } from "@/lib/http";
import { endLandlordSession } from "@/lib/landlords";

export const POST = handle(async (req: Request) => { await endLandlordSession(req); return json({ ok: true }); });
