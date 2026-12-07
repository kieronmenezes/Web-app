/**
 * After TrustiHost is updated, a page left open still asks for the old version's files, which no longer exist.
 * Reloading once fetches the new version. The flag stops a reload loop if something else is wrong.
 */
const STALE = /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

export const isStaleBuild = (e: unknown) => STALE.test(`${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? e ?? ""}`);

export function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem("th_reloaded") || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem("th_reloaded", String(Date.now()));
  } catch { /* private mode: still reload once */ }
  window.location.reload();
  return true;
}
