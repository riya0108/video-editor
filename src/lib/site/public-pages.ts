import { tools } from "../tools-registry";

/** The site's address, used for canonical links, the sitemap and share previews. */
export const SITE = "https://clipbench.bullorbear.in";

/** Every page meant for visitors and search engines: the sitemap lists these, and visit counts accept only these. */
export const PUBLIC_PAGES: readonly string[] = [
  "/",
  "/start",
  "/pricing",
  "/tools",
  ...tools.filter((t) => t.status === "available").map((t) => `/tools/${t.category}/${t.slug}`),
  "/about",
  "/contact",
  "/refunds",
  "/privacy",
  "/terms",
  "/licenses",
];

/** "/pricing/" and "/pricing" are the same page. */
export const cleanPath = (path: string) => path.replace(/\/+$/, "") || "/";
