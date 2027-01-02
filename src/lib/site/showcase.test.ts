import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AI_TOOLS } from "../../components/tool/video/studio/ai-tools-catalog";
import { CAPTION_PRESETS } from "../captions/caption-model";
import { tools } from "../tools-registry";
import { AI_TOOL_SHOW, FEATURED_STYLES, FEATURED_TOOLS, QUICK_TOOL_SHOW, styleClip } from "./showcase";

const has = (clip: string) => existsSync(`public/videos/show/${clip}.mp4`) && existsSync(`public/videos/show/${clip}.webp`);

describe("showcase", () => {
  it("has a clip and a still for every tool and caption style", () => {
    for (const t of AI_TOOLS) expect(has(AI_TOOL_SHOW[t.id].clip), t.id).toBe(true);
    for (const t of tools) expect(QUICK_TOOL_SHOW[t.slug] && has(QUICK_TOOL_SHOW[t.slug].clip), t.slug).toBe(true);
    CAPTION_PRESETS.forEach((p, i) => expect(has(styleClip(p.id, i)), p.id).toBe(true));
  });
  it("gives every AI tool and featured style its own clip", () => {
    const clips = Object.values(AI_TOOL_SHOW).map((s) => s.clip);
    expect(new Set(clips).size).toBe(clips.length);
    const styles = FEATURED_STYLES.map((id) => styleClip(id, CAPTION_PRESETS.findIndex((p) => p.id === id)));
    expect(new Set(styles).size).toBe(styles.length);
    expect(FEATURED_TOOLS.every((id) => AI_TOOLS.some((t) => t.id === id))).toBe(true);
  });
  it("only puts a word behind the person on clips with a cutout", () => {
    for (const p of CAPTION_PRESETS) expect(styleClip(p.id, 0).startsWith("cut-"), p.id).toBe(p.style.design === "behind" || p.style.design === "list");
  });
});
