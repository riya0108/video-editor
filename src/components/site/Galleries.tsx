import type { ReactNode } from "react";
import ShowClip from "./ShowClip";
import StyleClip from "./StyleClip";
import { CAPTION_PRESETS } from "../../lib/captions/caption-model";
import { AI_TOOLS } from "../tool/video/studio/ai-tools-catalog";
import { AI_TOOL_SHOW, FEATURED_STYLES, FEATURED_TOOLS, editorStyleLink, editorToolLink } from "../../lib/site/showcase";

/** Rows of showcase tiles for the public pages. Each opens the editor on that tool or style. */
function Tile({ href, name, text, children }: { href: string; name: string; text?: string; children: ReactNode }) {
  return (
    <a href={href} className="show-tile group block">
      <span className="block overflow-hidden rounded-xl">{children}</span>
      <span className="mt-3 block text-body-sm font-semibold group-hover:underline">{name}</span>
      {text && <span className="mt-0.5 block text-body-sm text-(--color-text-muted)">{text}</span>}
    </a>
  );
}

export function ToolGallery() {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-6 lg:gap-x-5">
      {FEATURED_TOOLS.map((id) => {
        const t = AI_TOOLS.find((x) => x.id === id)!;
        return (
          <li key={id}>
            <Tile href={editorToolLink(id)} name={t.name} text={t.text}>
              <ShowClip show={AI_TOOL_SHOW[id]} />
            </Tile>
          </li>
        );
      })}
    </ul>
  );
}

export function StyleGallery() {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5 lg:gap-x-5">
      {FEATURED_STYLES.map((id) => {
        const p = CAPTION_PRESETS.find((x) => x.id === id)!;
        return (
          <li key={id}>
            <Tile href={editorStyleLink(id)} name={p.label}>
              <StyleClip preset={p} />
            </Tile>
          </li>
        );
      })}
    </ul>
  );
}
