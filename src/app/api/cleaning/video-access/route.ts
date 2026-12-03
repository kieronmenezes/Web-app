import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { blobAccess, videosConfigured } from "@/lib/videos";

export const dynamic = "force-dynamic";

/** Whether walkthrough videos can be uploaded, and how they're stored. */
export const GET = handle(async () => {
  await requireStaff(false, { cleaning: true });
  return json({ videos: videosConfigured() ? { access: blobAccess() } : null });
});
