import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { finishConnect, readState, syncConnection } from "@/lib/banking";
import { siteOrigin } from "@/lib/domains";
import { HttpError } from "@/lib/errors";
import { psuOf } from "../psu";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The bank sends the host back here after they say yes (or no). The signed `state` says whose account it is. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const st = readState(u.searchParams.get("state"));
  let origin = "";
  let result = "connected", message = "";
  if (!st) { result = "error"; message = "That bank link wasn't recognised. Please try connecting again."; }
  else {
    const s = await db();
    const [a] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${st.accountId}`;
    if (!a) { result = "error"; message = "Account not found."; }
    else {
      origin = siteOrigin(a.subdomain);
      const code = u.searchParams.get("code");
      if (!code) {
        result = "error";
        const why = u.searchParams.get("error_description") || u.searchParams.get("error") || "";
        message = /cancel|denied|reject/i.test(why) || !why ? "The bank connection was cancelled." : `The bank said: ${why.slice(0, 200)}`;
      } else {
        try {
          const id = await finishConnect(st.accountId, st.nonce, code);
          await syncConnection(st.accountId, id, psuOf(req)).catch((e) => console.error("first bank read failed", e));
        } catch (e) {
          result = "error";
          message = e instanceof HttpError || (e as { status?: number }).status ? (e as Error).message : "Something went wrong linking the bank. Please try again.";
          if (!(e instanceof HttpError)) console.error("bank connect failed", e);
        }
      }
    }
  }
  const to = new URL(`${origin || new URL(req.url).origin}/bills`);
  to.searchParams.set("bank", result);
  if (message) to.searchParams.set("bank_msg", message);
  return NextResponse.redirect(to, 303);
}
