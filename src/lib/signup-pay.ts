import { SignJWT, jwtVerify } from "jose";
import { HttpError } from "./errors";

/**
 * A short-lived pass that lets a brand-new host add their card straight after the sign-up form,
 * before they have confirmed their email and signed in. It only allows starting the card step for that one account.
 */
const key = () => new TextEncoder().encode(`${process.env.SESSION_SECRET ?? ""}:signup-pay`);

export const payToken = (accountId: string) =>
  new SignJWT({ sub: accountId }).setProtectedHeader({ alg: "HS256" }).setAudience("signup-pay").setIssuedAt().setExpirationTime("2h").sign(key());

export async function accountFromPayToken(token: unknown) {
  if (typeof token !== "string" || !token) throw new HttpError(401, "This sign-up link has expired. Sign in to add your card.");
  try {
    const { payload } = await jwtVerify(token, key(), { audience: "signup-pay" });
    if (typeof payload.sub !== "string") throw new Error("no account");
    return payload.sub;
  } catch {
    throw new HttpError(401, "This sign-up link has expired. Sign in to add your card.");
  }
}
