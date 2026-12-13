import { lookup } from "dns/promises";
import { isIP } from "net";
import { requireStaff } from "@/lib/auth";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * A company's or council's logo, straight from its own website, for when the usual logo service only has a tiny icon
 * (common for council sites). Looks at the home page's icon links and the standard icon files, and keeps the largest
 * image that's at least 32px. Signed-in TrustiHost users only; results are cached.
 */
const cache = new Map<string, { at: number; img: { type: string; body: Uint8Array } | null }>();
const DAY = 86400_000;

export const GET = handle(async (req: Request) => {
  await requireStaff();
  const d = (new URL(req.url).searchParams.get("d") || "").toLowerCase().trim();
  if (!/^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d) || isIP(d)) return new Response(null, { status: 404 });
  let hit = cache.get(d);
  if (!hit || Date.now() - hit.at > (hit.img ? 7 : 1) * DAY) {
    hit = { at: Date.now(), img: await findLogo(d).catch(() => null) };
    cache.set(d, hit);
    if (cache.size > 2000) cache.delete(cache.keys().next().value as string);
  }
  if (!hit.img) return new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=86400" } });
  return new Response(hit.img.body as BodyInit, { headers: { "Content-Type": hit.img.type, "Cache-Control": "private, max-age=604800" } });
});

/** Only public internet addresses: never this server's own network. */
async function publicHost(host: string) {
  const addrs = await lookup(host, { all: true });
  return addrs.length > 0 && addrs.every(({ address: a }) => !/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|f[cd]|fe80|::ffff:(10|127|192\.168|169\.254)\.)/i.test(a));
}

async function get(url: string, max: number): Promise<Response | null> {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    if (u.protocol !== "https:" || !(await publicHost(u.hostname).catch(() => false))) return null;
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(4000), headers: { "User-Agent": "Mozilla/5.0 (compatible; TrustiHost logo fetcher)", Accept: "text/html,image/*" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = new URL(r.headers.get("location")!, u); continue; }
    if (!r.ok || Number(r.headers.get("content-length") || 0) > max) return null;
    return r;
  }
  return null;
}

/** Width of a PNG, the largest size in an ICO, or a guess for other formats (SVG scales; JPEG/WebP assumed fine if not tiny). */
function sizeOf(b: Uint8Array, type: string): number {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length > 24) return (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19];
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 && b.length > 6) {
    let best = 0; const n = b[4] | (b[5] << 8);
    for (let i = 0; i < n && 6 + i * 16 < b.length; i++) best = Math.max(best, b[6 + i * 16] || 256);
    return best;
  }
  if (/svg/.test(type)) return 512;
  return b.length > 1500 ? 64 : 0;
}

async function findLogo(domain: string) {
  const tried = new Set<string>();
  const urls: string[] = [];
  for (const host of [domain, `www.${domain}`]) {
    const page = await get(`https://${host}/`, 3_000_000).catch(() => null);
    if (!page || !/html/i.test(page.headers.get("content-type") || "")) continue;
    const html = (await page.text()).slice(0, 400_000);
    const base = page.url || `https://${host}/`;
    const links: { href: string; size: number; apple: boolean }[] = [];
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0];
      const rel = /rel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? "";
      if (!/\bicon\b|apple-touch-icon/.test(rel)) continue;
      const href = /href\s*=\s*["']?([^"' >]+)/i.exec(tag)?.[1];
      if (!href || href.startsWith("data:")) continue;
      const size = Number(/sizes\s*=\s*["']?(\d+)/i.exec(tag)?.[1] || (/svg/i.test(tag) ? 512 : 0));
      try { links.push({ href: new URL(href, base).toString(), size, apple: /apple-touch/.test(rel) }); } catch { /* bad link */ }
    }
    links.sort((a, b) => (b.size || (b.apple ? 180 : 0)) - (a.size || (a.apple ? 180 : 0)));
    urls.push(...links.map((l) => l.href), `https://${host}/apple-touch-icon.png`, `https://${host}/favicon.ico`);
    break;
  }
  if (!urls.length) urls.push(`https://${domain}/apple-touch-icon.png`, `https://www.${domain}/apple-touch-icon.png`, `https://${domain}/favicon.ico`);
  let best: { type: string; body: Uint8Array; size: number } | null = null;
  for (const url of urls.slice(0, 6)) {
    if (tried.has(url)) continue;
    tried.add(url);
    const r = await get(url, 400_000).catch(() => null);
    if (!r) continue;
    const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const body = new Uint8Array(await r.arrayBuffer());
    if (body.length > 400_000 || !(/^image\//.test(type) || /\.ico$/i.test(url))) continue;
    const size = sizeOf(body, type);
    if (size >= 32 && (!best || size > best.size)) best = { type: /^image\//.test(type) ? type : "image/x-icon", body, size };
    if (best && best.size >= 120) break;
  }
  return best ? { type: best.type, body: best.body } : null;
}
