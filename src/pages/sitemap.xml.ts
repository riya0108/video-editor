// The sitemap search engines read (linked from public/robots.txt). Built once, with the site.
import type { APIRoute } from "astro";
import { PUBLIC_PAGES, SITE } from "../lib/site/public-pages";

export const GET: APIRoute = () =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PUBLIC_PAGES.map((p) => `  <url><loc>${SITE}${p}</loc></url>`).join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
