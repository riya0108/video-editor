import type { AiToolId } from "../../components/tool/video/studio/ai-tools-catalog";

/**
 * THE SHOWCASE: a short looping clip for every tool and caption style, each with its own person and place. The clips were
 * made with Google Flow (so the people in them aren't real); "x-" clips show what Clipbench's own tools did to them.
 * Files: public/videos/show/<clip>.mp4 and .webp (the still, taken at STILL_AT).
 */
export type DemoId =
  | "captions" | "blur" | "boxes" | "follow" | "silences" | "fillers" | "clean" | "stems" | "speakers" | "shorts" | "scenes"
  | "highlights" | "edit-text" | "script" | "translate" | "trim" | "crop" | "rotate" | "flip" | "loop" | "bars" | "speed"
  | "music" | "sticker" | "title" | "logo" | "sharpen" | "shake" | "rec" | "broll" | "transcript";

export interface Show {
  clip: string;
  /** What is drawn over the clip to explain the tool. */
  demo?: DemoId;
}

/** Every clip lasts this long. */
export const CLIP_SEC = 4;
/** The second each still shows: before-and-after clips stop halfway through the change. */
export const stillAt = (clip: string) => (clip.startsWith("x-") && !["x-reframe", "x-shorts", "x-scenes", "x-broll"].includes(clip) ? 1.1 : 1.9);

export const AI_TOOL_SHOW: Record<AiToolId, Show> = {
  "remove-bg": { clip: "x-remove-bg" },
  "green-screen": { clip: "x-green-screen" },
  "add-green": { clip: "x-add-green" },
  "change-bg": { clip: "x-change-bg" },
  "remove-object": { clip: "x-remove-object" },
  "blur-face": { clip: "night", demo: "blur" },
  "find-objects": { clip: "street", demo: "boxes" },
  follow: { clip: "dog", demo: "follow" },
  silences: { clip: "barista", demo: "silences" },
  fillers: { clip: "tech", demo: "fillers" },
  "clean-voice": { clip: "travel", demo: "clean" },
  stems: { clip: "singer", demo: "stems" },
  speakers: { clip: "podcast", demo: "speakers" },
  shorts: { clip: "x-shorts", demo: "shorts" },
  reframe: { clip: "x-reframe" },
  highlights: { clip: "concert", demo: "highlights" },
  scenes: { clip: "x-scenes", demo: "scenes" },
  broll: { clip: "x-broll", demo: "broll" },
  captions: { clip: "coach", demo: "captions" },
  "edit-text": { clip: "teacher", demo: "edit-text" },
  script: { clip: "writer", demo: "script" },
  translate: { clip: "granny", demo: "translate" },
};

/** The single-job tools on /tools, by slug. */
export const QUICK_TOOL_SHOW: Record<string, Show> = {
  "video-editor": { clip: "x-broll" },
  "quick-editor": { clip: "coach", demo: "captions" },
  "trim-video": { clip: "potter", demo: "trim" },
  "merge-videos": { clip: "x-scenes", demo: "scenes" },
  "crop-video": { clip: "teacher", demo: "crop" },
  "rotate-video": { clip: "concert", demo: "rotate" },
  "flip-video": { clip: "dancer", demo: "flip" },
  "resize-video": { clip: "x-reframe" },
  "loop-video": { clip: "ramen", demo: "loop" },
  "video-volume": { clip: "singer", demo: "bars" },
  "video-speed": { clip: "dog", demo: "speed" },
  "add-audio": { clip: "barista", demo: "music" },
  "add-image": { clip: "podcast", demo: "sticker" },
  "add-text": { clip: "travel", demo: "title" },
  "remove-logo": { clip: "office", demo: "logo" },
  "remove-background": { clip: "x-remove-bg" },
  "remove-passerby": { clip: "x-remove-object" },
  "remove-filler-words": { clip: "tech", demo: "fillers" },
  "upscale-media": { clip: "beauty", demo: "sharpen" },
  "stabilize-video": { clip: "street", demo: "shake" },
  "screen-recorder": { clip: "writer", demo: "rec" },
  "video-recorder": { clip: "granny", demo: "rec" },
  "trim-audio": { clip: "singer", demo: "trim" },
  "audio-volume": { clip: "concert", demo: "bars" },
  "audio-speed": { clip: "dancer", demo: "speed" },
  "audio-pitch": { clip: "granny", demo: "bars" },
  equalizer: { clip: "night", demo: "bars" },
  "reverse-audio": { clip: "potter", demo: "loop" },
  "voice-recorder": { clip: "stage", demo: "rec" },
  "audio-joiner": { clip: "podcast", demo: "stems" },
  "text-to-speech": { clip: "teacher", demo: "script" },
  transcribe: { clip: "podcast", demo: "transcript" },
};

/** The tools shown first: on the home page and the editor's start screen. */
export const FEATURED_TOOLS: AiToolId[] = ["captions", "remove-bg", "shorts", "green-screen", "edit-text", "remove-object", "reframe", "translate", "stems", "blur-face", "follow", "script"];

/** Caption styles shown first, each on its own clip. Ids from CAPTION_PRESETS. */
export const FEATURED_STYLES = ["price-tags", "behind-you", "comic", "word-stack", "headline-box", "marker", "focus-pull", "neon", "punchy", "elegant"] as const;

const SPEAKERS = ["chef", "coach", "granny", "tech", "beauty", "stage", "barista", "travel", "night", "potter", "teacher", "singer", "dancer", "podcast", "writer"];
const STYLE_CLIP: Record<string, string> = {
  "headline-box": "barista", "price-tags": "tech", "word-stack": "stage", "behind-you": "cut-office", countdown: "cut-granny", "focus-pull": "potter",
  punchy: "dancer", "word-pop": "coach", bubble: "beauty", comic: "travel", neon: "night", typewriter: "writer", elegant: "podcast",
  "violet-box": "teacher", "minimal-rise": "singer", marker: "chef",
  classic: "teacher", outline: "singer", cinema: "travel", boxed: "granny", creator: "coach", news: "stage", top: "writer", "karaoke-ready": "beauty",
};
/** Every style has its own clip, so neighbours never look alike. */
export const styleClip = (presetId: string, index: number) => STYLE_CLIP[presetId] ?? SPEAKERS[(index * 4 + 1) % SPEAKERS.length];

/** What the person in each clip "says", for the style tiles. */
const WORDS: Record<string, string> = {
  chef: "Now the secret ingredient", coach: "No more excuses today", granny: "Let me tell you", tech: "This changes everything now",
  beauty: "My morning skin routine", stage: "Say it louder now", barista: "Coffee first, then talk", travel: "Wake up somewhere new",
  night: "Street food at midnight", potter: "Made slowly by hand", teacher: "The Earth is round", singer: "Sing it with me",
  dancer: "Wait for the drop", podcast: "How did it start?", writer: "Write one page daily",
};
export const clipWords = (clip: string) => (WORDS[clip] ?? "Make every word count").split(" ");

/** Opens the editor straight on a tool or a caption style. */
export const editorToolLink = (id: AiToolId) => `/tools/video/video-editor?tool=${id}`;
export const editorStyleLink = (id: string) => `/tools/video/video-editor?style=${id}`;
