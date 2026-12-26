import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { getIcon } from "../../lib/icon-map";
import {
  categoryMeta,
  getToolPath,
  tools as allTools,
  type ToolCategory,
  type ToolDefinition,
} from "../../lib/tools-registry";

const categories: (ToolCategory | "all")[] = ["all", "video", "audio", "speech"];

function matches(tool: ToolDefinition, query: string) {
  if (!query) return true;
  const haystack = [tool.name, tool.description, ...(tool.keywords ?? [])]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export default function ToolGrid({
  initialCategory = "all",
  tools = allTools,
  showSearch = true,
}: {
  initialCategory?: ToolCategory | "all";
  tools?: ToolDefinition[];
  showSearch?: boolean;
}) {
  const [category, setCategory] = useState<ToolCategory | "all">(initialCategory);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("category");
    if (fromUrl === "video" || fromUrl === "audio" || fromUrl === "speech") {
      setCategory(fromUrl);
    }
  }, []);

  const filtered = useMemo(
    () =>
      tools.filter((t) => (category === "all" || t.category === category) && matches(t, query)),
    [tools, category, query],
  );

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-md border px-3.5 py-1.5 text-body-sm font-medium transition-colors ${
                category === c
                  ? "border-(--color-text) bg-(--color-text) text-(--color-bg)"
                  : "border-(--color-border) text-(--color-text-muted) hover:border-(--color-border-strong) hover:text-(--color-text)"
              }`}
            >
              {c === "all" ? "All tools" : categoryMeta[c].label}
            </button>
          ))}
        </div>

        {showSearch && (
          <label className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--color-text-faint)"
              size={16}
            />
            <span className="sr-only">Search tools</span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools&hellip;"
              className="w-full rounded-md border border-(--color-border) bg-(--color-surface) py-2 pl-9 pr-3 text-body-sm outline-none transition-colors focus:border-primary-400 focus:ring-2 focus:ring-primary-200"
            />
          </label>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="mt-10 text-center text-body-sm text-(--color-text-muted)">
          No tools match &ldquo;{query}&rdquo;. Try another search.
        </p>
      ) : (
        <div className="mt-8 flex flex-col gap-10">
          {(["video", "audio", "speech"] as const).map((c) => {
            const list = filtered.filter((t) => t.category === c);
            if (!list.length) return null;
            return (
              <section key={c} aria-label={categoryMeta[c].label}>
                <h2 className="mb-3 text-body font-semibold">{categoryMeta[c].label}</h2>
                <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-(--color-border) bg-(--color-border) sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((tool) => (
                    <ToolCard key={tool.slug} tool={tool} />
                  ))}
                  {/* Fills the last row so the hairline grid has no dark hole. */}
                  {Array.from({ length: (3 - (list.length % 3)) % 3 }, (_, i) => (
                    <li key={i} aria-hidden="true" className="hidden bg-(--color-surface) lg:block" />
                  ))}
                  {list.length % 2 === 1 && <li aria-hidden="true" className="hidden bg-(--color-surface) sm:max-lg:block" />}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ToolCard({ tool }: { tool: ToolDefinition }) {
  const Icon = getIcon(tool.icon);
  return (
    <li className="bg-(--color-surface)">
      <a href={getToolPath(tool)} className="group flex h-full items-start gap-3.5 p-4 transition-colors hover:bg-(--color-bg-subtle) focus-visible:relative focus-visible:z-10">
        <Icon size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-(--color-text-muted) group-hover:text-primary-500" />
        <span className="min-w-0">
          <span className="block text-body-sm font-semibold">
            {tool.name}
            {tool.status === "soon" && <span className="ml-2 font-normal text-(--color-text-muted)">Coming soon</span>}
          </span>
          <span className="mt-0.5 block text-body-sm text-(--color-text-muted)">{tool.description}</span>
        </span>
      </a>
    </li>
  );
}
