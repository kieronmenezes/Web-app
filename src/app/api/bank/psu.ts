/** Tells the bank the host is here in person (their IP and browser), which lets us read their account straight away. */
export function psuOf(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "").split(",")[0].trim();
  return { ip: ip || undefined, agent: req.headers.get("user-agent") || undefined };
}
