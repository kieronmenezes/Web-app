import { db } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { aiConfigured } from "@/lib/ai";
import { hostawayConfigured, hostawayDiagnosis } from "@/lib/hostaway";
import { videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

/** Who is signed in, and whether first-run setup is still needed. */
export const GET = handle(async () => {
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from technicians`;
  const me = await currentStaff();
  return json({
    me,
    needsSetup: n === 0,
    setupNeedsCode: !!process.env.SETUP_CODE,
    services: me ? {
      ai: aiConfigured(),
      alerts: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
      hostaway: hostawayConfigured(),
      videos: videosConfigured(),
    } : undefined,
    hostawayCheck: me?.is_admin && !hostawayConfigured() ? hostawayDiagnosis() : undefined,
  });
});
