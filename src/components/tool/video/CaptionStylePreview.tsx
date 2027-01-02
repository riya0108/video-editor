import { CAPTION_STYLE_PRESETS, type CaptionStylePreset } from "../../../lib/captions/caption-styles";
import type { CaptionCue } from "../../../lib/captions/types";
import { styleClip } from "../../../lib/site/showcase";
import CaptionOverlay from "./editor/CaptionOverlay";

const SAMPLE_CUE: CaptionCue = {
  id: "sample",
  start: 0,
  end: 3,
  text: "Just like this",
  words: [
    { text: "Just", start: 0, end: 1 },
    { text: "like", start: 1, end: 2 },
    { text: "this", start: 2, end: 3 },
  ],
};

/** A small mock preview card for a caption style — a still from a showcase clip with sample text rendered in the real style (via the same CaptionOverlay used in the live editors), so users can see the look before applying it. */
export default function CaptionStylePreview({
  preset,
  active,
  onClick,
}: {
  preset: CaptionStylePreset;
  active: boolean;
  onClick: () => void;
}) {
  const { style } = preset;
  const clip = styleClip(preset.id, CAPTION_STYLE_PRESETS.indexOf(preset));

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group flex w-full flex-col overflow-hidden rounded-lg border-2 text-left transition-colors ${
        active ? "border-primary-500" : "border-(--color-border) hover:border-(--color-border-strong)"
      }`}
    >
      <div
        className="relative aspect-video w-full overflow-hidden bg-cover bg-[50%_22%]"
        style={{ backgroundImage: `linear-gradient(rgb(0 0 0/.15),rgb(0 0 0/.35)), url(/videos/show/${clip}.webp)` }}
      >
        <div
          className={`absolute inset-[7%_4%] flex justify-center text-center ${style.y > 66 ? "items-end" : style.y < 34 ? "items-start" : "items-center"}`}
        >
          {/* Late enough that every word of the sample has been said. */}
          <CaptionOverlay style={style} cue={SAMPLE_CUE} currentTime={2.4} scale={0.36} maxWidthPx={140} />
        </div>
      </div>
      <span className="truncate border-t border-(--color-border) bg-(--color-surface) px-2 py-1.5 text-caption font-medium">
        {preset.label}
      </span>
    </button>
  );
}
