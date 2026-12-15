import { NextResponse } from "next/server";
import { HttpError } from "./auth";

/** Wraps a route handler so thrown HttpErrors become JSON error responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      // Unexpected server errors go to the owner's error log with the real message (hosts only see a short reference).
      try {
        const req = args.find((x): x is Request => x instanceof Request);
        const { logError } = await import("./errlog");
        const { currentStaff } = await import("./auth");
        const me = await currentStaff().catch(() => null);
        const err = e as Error & { code?: unknown };
        await logError({ accountId: me?.account_id ?? null, accountName: me?.account_name ?? null, person: me?.name ?? null, source: "server", status: 500,
          page: req ? `${req.method} ${new URL(req.url).pathname}` : "", message: `${err?.name ?? "Error"}: ${err?.message ?? String(e)}${typeof err?.code === "string" ? ` (${err.code})` : ""}` });
      } catch { /* never let logging break the answer */ }
      // Stripe's own messages say exactly what's wrong (account not activated, invalid key, setting missing); show them.
      const se = e as { type?: string; message?: string; code?: string };
      if (typeof se?.type === "string" && se.type.startsWith("Stripe") && se.message) {
        const msg = se.message.replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9*]+/g, "$1_$2_…");
        return NextResponse.json({ error: `Stripe: ${msg}${se.code ? ` (${se.code})` : ""}` }, { status: 502 });
      }
      // A short, safe reference (an error type or database code, never the message) so a screenshot says where it broke.
      const x = e as { name?: string; code?: unknown; stage?: string };
      const code = typeof x?.code === "string" && /^[A-Za-z0-9_]{1,24}$/.test(x.code) ? x.code : "";
      const ref = [x?.stage, x?.name && /^[A-Za-z]{1,40}$/.test(x.name) ? x.name : "", code].filter(Boolean).join("-");
      return NextResponse.json({ error: `Something went wrong on our side. Please try again.${ref ? ` (ref: ${ref})` : ""}` }, { status: 500 });
    }
  };
}

export function bad(message: string, status = 400): never {
  throw new HttpError(status, message);
}

export function str(v: unknown, max: number, field: string, required = true): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) bad(`${field} is required.`);
  if (s.length > max) bad(`${field} must be ${max} characters or fewer.`);
  return s;
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export function slugify(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "property";
}

const MAX_PHOTO = 3 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];
export async function readPhotos(form: FormData, field: string, max: number) {
  const files = form.getAll(field).filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length > max) bad(`You can add up to ${max} photos.`);
  const out: { mime: string; data: Buffer }[] = [];
  for (const f of files) {
    if (!OK_TYPES.includes(f.type)) bad("Photos must be JPEG, PNG or WebP images.");
    if (f.size > MAX_PHOTO) bad("Each photo must be under 3 MB.");
    out.push({ mime: f.type, data: Buffer.from(await f.arrayBuffer()) });
  }
  return out;
}
