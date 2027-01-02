import library from "./footage-library.json";
import { PER_PAGE, type StockItem } from "./providers";

type Clip = Omit<StockItem, "provider" | "type"> & { topics: string };

const stem = (w: string) => (w.length > 3 ? w.replace(/(?:ies|y)$/, "i").replace(/s$/, "") : w);
const wordsOf = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(stem);

const INDEX = (library as Clip[]).map((clip) => ({ clip, topics: new Set(wordsOf(clip.topics)), title: new Set(wordsOf(clip.title)) }));

/** Searches the clips shipped with the site (scripts/build-footage-library.mjs). Every word has to match. */
export function searchFootage(query: string, page = 1, index = INDEX): { items: StockItem[]; total: number } {
  const words = wordsOf(query);
  // A word in the title says more about the clip than the topic it was found under.
  const hits = index
    .map((e, at) => ({ e, at, score: words.reduce((n, w) => (n < 0 ? n : e.title.has(w) ? n + 2 : e.topics.has(w) ? n + 1 : -1), 0) }))
    .filter((h) => h.score >= 0)
    // Nothing typed: one clip from here and there, not forty seascapes in a row.
    .sort((a, b) => (words.length ? b.score - a.score || a.at - b.at : ((a.at * 7919) % index.length) - ((b.at * 7919) % index.length)));
  const items = hits.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(({ e: { clip: { topics: _, ...item } } }) => ({ ...item, provider: "commons" as const, type: "video" as const }));
  return { items, total: hits.length };
}
