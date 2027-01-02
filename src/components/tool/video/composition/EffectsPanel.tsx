import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import type { Clip } from "../../../../lib/timeline/clip";
import { EFFECT_DEFINITIONS, getEffectDefinition } from "../../../../lib/effects/registry";
import { effectParamPath } from "../../../../lib/effects/model";
import { valueAt } from "../../../../lib/animation/properties";
import { NumberField, type KeyframeControl } from "./TransformPanel";

/**
 * EFFECTS PANEL (EFFECTS_ENGINE_ARCHITECTURE.md §4) for the selected layer.
 * Generic over the effect registry — no per-effect UI code. Each change is one
 * engine op (one undo step); param scrubbing previews live through `onDraft`.
 * Param fields carry ◆ keyframe toggles wired to the Phase 8 engine.
 */
export interface EffectsPanelProps {
  clip: Clip;
  /** Absolute playhead frame (fields show keyframe-evaluated values there). */
  frame: number;
  composition: { width: number; height: number };
  locked: boolean;
  onAdd: (type: string) => void;
  onRemove: (effectId: string) => void;
  onMove: (effectId: string, newIndex: number) => void;
  onToggle: (effectId: string, enabled: boolean) => void;
  onDraft: (effectId: string, params: Record<string, number> | null) => void;
  onCommit: (effectId: string, params: Record<string, number>) => void;
  keyframes: (path: string) => KeyframeControl;
}

const CATEGORY_LABEL = { color: "Color", detail: "Detail", stylize: "Stylize" } as const;

/** A CSS stand-in for each effect, for its tile only. */
const SAMPLE: Record<string, React.CSSProperties> = {
  brightness: { filter: "brightness(1.45)" },
  contrast: { filter: "contrast(1.8)" },
  saturation: { filter: "saturate(2.4)" },
  exposure: { filter: "brightness(1.8) contrast(.85)" },
  temperature: { filter: "sepia(.5) saturate(1.9) hue-rotate(-18deg)" },
  tint: { filter: "hue-rotate(-45deg)" },
  blur: { filter: "blur(3px)" },
  sharpen: { filter: "contrast(1.35) saturate(1.1)" },
  glow: { filter: "brightness(1.3) blur(.8px) saturate(1.4)" },
  opacity: { opacity: 0.4 },
  greenscreen: { filter: "hue-rotate(80deg) saturate(1.6)" },
};

export default function EffectsPanel({ clip, frame, composition, locked, onAdd, onRemove, onMove, onToggle, onDraft, onCommit, keyframes }: EffectsPanelProps) {
  const effects = clip.effects ?? [];
  const local = frame - clip.timelineStart;

  return (
    <section className="rounded-xl border border-(--color-border) bg-(--color-surface) text-caption" data-testid="effects-panel">
      <h2 className="flex items-center justify-between gap-2 border-b border-(--color-border) px-3 py-2 text-body-sm font-semibold">
        Effects
      </h2>
      <div className="flex flex-col gap-3 border-b border-(--color-border) p-3" role="group" aria-label="Add effect">
        {(["color", "detail", "stylize"] as const).map((cat) => (
          <div key={cat}>
            <h3 className="mb-1.5 text-(--color-text-muted)">{CATEGORY_LABEL[cat]}</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {EFFECT_DEFINITIONS.filter((d) => d.category === cat).map((d) => (
                <button key={d.type} type="button" disabled={locked} onClick={() => onAdd(d.type)} data-add-effect={d.type} title={`Add ${d.label.toLowerCase()}`} className="overflow-hidden rounded-md border border-(--color-border) text-left hover:border-primary-400 disabled:opacity-40">
                  <span className="relative block h-9 overflow-hidden" aria-hidden="true">
                    <span className="absolute inset-0 bg-[radial-gradient(circle_at_70%_35%,#fde68a_0_14%,transparent_15%),linear-gradient(to_top,#1e3a5f_0_34%,#c2703d_35%,#f3b27a)]" />
                    {/* The right half shows what the effect does. */}
                    <span className="absolute inset-y-0 right-0 left-1/2 overflow-hidden border-l border-white/70">
                      <span className="absolute inset-y-0 right-0 w-[200%] bg-[radial-gradient(circle_at_70%_35%,#fde68a_0_14%,transparent_15%),linear-gradient(to_top,#1e3a5f_0_34%,#c2703d_35%,#f3b27a)]" style={SAMPLE[d.type]} />
                      {d.type === "vignette" && <span className="absolute inset-0 bg-[radial-gradient(circle_at_0%_50%,transparent_30%,#000)]" />}
                      {d.type === "grain" && <span className="absolute inset-0 bg-[repeating-conic-gradient(#0006_0_25%,#fff4_0_50%)] bg-[length:3px_3px]" />}
                    </span>
                  </span>
                  <span className="block truncate px-1.5 py-1 text-[11px]">{d.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {effects.length === 0 ? (
        <p className="p-3 text-(--color-text-muted)">Click an effect to add it to this layer. You can stack as many as you like.</p>
      ) : (
        <ol className="divide-y divide-(--color-border)">
          {effects.map((fx, index) => {
            const def = getEffectDefinition(fx.type)!;
            return (
              <li key={fx.id} className={`flex flex-col gap-2 p-3 ${fx.enabled ? "" : "opacity-60"}`} data-effect-id={fx.id} data-effect-type={fx.type}>
                <div className="flex items-center gap-1.5">
                  <input type="checkbox" checked={fx.enabled} disabled={locked} onChange={(e) => onToggle(fx.id, e.target.checked)} aria-label={`Enable ${def.label}`} />
                  <span className="flex-1 font-medium">
                    {index + 1}. {fx.metadata?.label ?? def.label}
                  </span>
                  <button type="button" disabled={locked || index === 0} onClick={() => onMove(fx.id, index - 1)} className="rounded p-1 hover:bg-(--color-bg-subtle) disabled:opacity-30" aria-label={`Move ${def.label} up`}>
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={locked || index === effects.length - 1} onClick={() => onMove(fx.id, index + 1)} className="rounded p-1 hover:bg-(--color-bg-subtle) disabled:opacity-30" aria-label={`Move ${def.label} down`}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={locked} onClick={() => onRemove(fx.id)} className="rounded p-1 hover:bg-(--color-bg-subtle) disabled:opacity-30" aria-label={`Remove ${def.label}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {def.params.map((p) => {
                    const path = effectParamPath(fx.id, p.key);
                    const value = valueAt(clip, path, local, composition);
                    const k = p.unit === "%" ? 100 : 1;
                    return (
                      <NumberField
                        key={p.key}
                        label={`${def.label} ${p.label}`.replace(`${def.label} ${def.label}`, def.label)}
                        value={value * k}
                        step={p.step * k}
                        precision={p.unit === "%" ? 0 : 2}
                        min={p.min * k}
                        max={p.max * k}
                        suffix={p.unit === "stops" ? " st" : p.unit}
                        disabled={locked}
                        keyframe={keyframes(path)}
                        onScrub={(n) => onDraft(fx.id, n === null ? null : { [p.key]: n / k })}
                        onCommit={(n) => onCommit(fx.id, { [p.key]: n / k })}
                      />
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
