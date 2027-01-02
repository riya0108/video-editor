/**
 * Reports to the site's own anonymous daily totals (lib/site/visits.ts). Sends no id and stores nothing in the browser.
 * People who ask sites not to track them (Global Privacy Control, Do Not Track) aren't counted at all.
 */
function send(body: Record<string, unknown>): void {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.globalPrivacyControl || nav.doNotTrack === "1" || nav.webdriver || import.meta.env.DEV) return;
  void fetch("/api/count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

export const countTool = (name: string) => send({ event: "tool", name });
export const countExport = () => send({ event: "export" });

/** One page opened. It starts a visit when the visitor came from somewhere else; refreshing counts nothing. */
export function countPage(): void {
  const how = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
  if (how === "reload") return;
  let from = "";
  try {
    from = document.referrer ? new URL(document.referrer).hostname : "";
  } catch {
    /* an unusual referrer counts as direct */
  }
  send({ event: "page", path: location.pathname, visit: how !== "back_forward" && from !== location.hostname, from, phone: matchMedia("(pointer: coarse) and (max-width: 900px)").matches });
}
