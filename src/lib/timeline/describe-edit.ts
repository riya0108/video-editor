import type { TimelineModel } from "./model";
import { clipDurationFrames, type Clip } from "./clip";

/**
 * Names an edit by comparing the timeline before and after it — the entries of the History panel. Edits are whole
 * snapshots (history.ts), so the name is derived rather than recorded, and can never be out of step with the change.
 */

const KIND: Record<string, string> = { video: "video", image: "image", audio: "audio", text: "text", graphic: "graphic", overlay: "overlay", caption: "caption" };
const plural = (n: number, what: string) => (n === 1 ? what : `${n} ${what}s`);

function whatOf(clips: Clip[]): string {
  const kinds = new Set(clips.map((c) => KIND[c.content.kind] ?? "clip"));
  return kinds.size === 1 ? (clips.length === 1 ? [...kinds][0] : `${clips.length} ${[...kinds][0]} clips`) : `${clips.length} clips`;
}

export function describeEdit(before: TimelineModel, after: TimelineModel): string {
  const added = Object.values(after.clips).filter((c) => !before.clips[c.id]);
  const removed = Object.values(before.clips).filter((c) => !after.clips[c.id]);
  const changed = Object.values(after.clips).filter((c) => before.clips[c.id] && before.clips[c.id] !== c);

  if (added.length && removed.length) return added.length > removed.length ? "Split" : "Cut";
  if (added.length) {
    const trimmed = changed.some((c) => clipDurationFrames(c) < clipDurationFrames(before.clips[c.id]) && added.some((a) => a.trackId === c.trackId));
    return trimmed ? (added.length === 1 ? "Split clip" : `Split ${added.length} times`) : `Add ${whatOf(added)}`;
  }
  if (removed.length) return changed.some((c) => c.timelineStart !== before.clips[c.id].timelineStart) ? `Ripple delete ${whatOf(removed)}` : `Delete ${whatOf(removed)}`;

  if (changed.length) {
    const b = before.clips[changed[0].id];
    const c = changed[0];
    const what = whatOf(changed);
    const length = clipDurationFrames(c) !== clipDurationFrames(b);
    if (length) return `Trim ${what}`;
    if (c.timelineStart !== b.timelineStart || c.trackId !== b.trackId) return `Move ${what}`;
    if (c.effects !== b.effects) {
      const n = c.effects?.length ?? 0;
      const m = b.effects?.length ?? 0;
      return n > m ? "Add effect" : n < m ? "Remove effect" : "Adjust effect";
    }
    if (c.masks !== b.masks) return (c.masks?.length ?? 0) > (b.masks?.length ?? 0) ? "Add mask" : (c.masks?.length ?? 0) < (b.masks?.length ?? 0) ? "Remove mask" : "Edit mask";
    if (c.animation !== b.animation) return "Keyframes";
    if (c.audio !== b.audio) return "Audio levels";
    if (c.visual !== b.visual) {
      const v = c.visual;
      const w = b.visual;
      if (v?.matte !== w?.matte) return "Cutout";
      if (v && w && v.opacity !== w.opacity) return "Opacity";
      if (v && w && v.blendMode !== w.blendMode) return "Blend mode";
      if (v && w && JSON.stringify(v.crop) !== JSON.stringify(w.crop)) return "Crop";
      return `Transform ${what}`;
    }
    if (c.content !== b.content) {
      const was = b.content as { text?: string };
      const now = c.content as { text?: string };
      return was.text !== now.text ? "Edit text" : c.content.kind === "text" ? "Text style" : `Edit ${what}`;
    }
  }

  const t0 = Object.keys(before.transitions ?? {}).length;
  const t1 = Object.keys(after.transitions ?? {}).length;
  if (t1 !== t0) return t1 > t0 ? `Add ${plural(t1 - t0, "transition")}` : `Remove ${plural(t0 - t1, "transition")}`;
  if (before.transitions !== after.transitions && JSON.stringify(before.transitions) !== JSON.stringify(after.transitions)) return "Edit transition";

  if (after.trackIds.length !== before.trackIds.length) return after.trackIds.length > before.trackIds.length ? "Add track" : "Delete track";
  if (after.trackIds.some((id, i) => id !== before.trackIds[i])) return "Reorder layers";
  for (const id of after.trackIds) {
    const a = after.tracks[id];
    const p = before.tracks[id];
    if (!p || a === p) continue;
    if (a.locked !== p.locked) return a.locked ? "Lock track" : "Unlock track";
    if (a.visible !== p.visible) return a.visible ? "Show track" : "Hide track";
    if (a.muted !== p.muted) return a.muted ? "Mute track" : "Unmute track";
    if (a.solo !== p.solo) return a.solo ? "Solo track" : "Unsolo track";
    if (a.name !== p.name) return "Rename track";
    if (a.caption !== p.caption) return "Caption style";
  }
  if (after.composition !== before.composition) return after.composition.width !== before.composition.width || after.composition.height !== before.composition.height ? "Canvas size" : "Canvas background";
  if (after.guides !== before.guides) return "Guides";
  return "Edit";
}
