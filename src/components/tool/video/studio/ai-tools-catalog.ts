import type { AIFeatureId } from "../../../../lib/ai/types";

/**
 * THE AI TOOLS, IN THE USER'S WORDS. One entry per job someone wants done — named after the outcome, not the technique —
 * with the steps shown on its page and the words people search for. `panel` tools live in another panel and open there.
 */
export type AiToolId =
  | "remove-bg" | "green-screen" | "add-green" | "change-bg"
  | "remove-object" | "blur-face" | "follow" | "find-objects"
  | "silences" | "fillers" | "clean-voice" | "stems" | "speakers"
  | "reframe" | "highlights" | "shorts" | "scenes" | "broll"
  | "captions" | "edit-text" | "script" | "translate";

export interface AiTool {
  id: AiToolId;
  name: string;
  /** One plain sentence: what you get. */
  text: string;
  /** Shown as numbered steps on the tool's page. */
  steps?: string[];
  /** What the clip needs to have. */
  needs?: "picture" | "video" | "sound";
  /** AI panel features this page runs (the first is the default). */
  features?: AIFeatureId[];
  /** The main button. */
  action?: string;
  panel?: { id: string; label: string };
  credits?: boolean;
  also: string;
}

export const AI_TOOL_GROUPS: { title: string; tools: AiTool[] }[] = [
  {
    title: "Background and green screen",
    tools: [
      { id: "remove-bg", name: "Remove background", text: "Cuts out the person or object. No green screen needed.", needs: "picture", steps: ["Press the button and keep this tab open while it works.", "Put a color, picture or blur behind, or leave it see-through."], also: "cutout transparent bg eraser subject person matte" },
      { id: "green-screen", name: "Remove green screen", text: "Filmed on green or blue? This takes the screen out instantly.", needs: "picture", steps: ["Press the button. The screen color is found for you.", "Drag Strength if some of the screen is left.", "Pick a new background."], also: "chroma key blue screen keying" },
      { id: "add-green", name: "Put on a green screen", text: "Swaps the real background for solid green, ready for other apps.", needs: "picture", steps: ["Press the button. The subject is cut out first, then green goes behind."], also: "apply green screen chroma background add" },
      { id: "change-bg", name: "Change background", text: "Put a color, your own picture or a soft blur behind the subject.", needs: "picture", steps: ["Cut out the subject.", "Pick what goes behind."], also: "replace swap blur portrait bg backdrop" },
    ],
  },
  {
    title: "Remove or hide things",
    tools: [
      { id: "remove-object", name: "Remove an object", text: "Erases a logo, sign or thing you draw a box around.", needs: "video", features: ["object-removal"], action: "Remove it", steps: ["Drag a box around the thing on the picture below.", "Press Remove it. Best when the camera is still."], also: "erase logo watermark inpaint delete object" },
      { id: "blur-face", name: "Blur a face", text: "Finds every face and blurs the ones you choose.", needs: "picture", features: ["face-detection"], action: "Find faces", steps: ["Press Find faces.", "Press Blur it next to each face you want hidden."], also: "face privacy censor pixelate anonymize detect" },
      { id: "find-objects", name: "Find people and objects", text: "Lists people, cars, pets and more, so you can blur, follow or erase one.", needs: "picture", features: ["object-detection"], action: "Find objects", steps: ["Press Find objects.", "Choose what to do with each one."], also: "detect object car person animal number plate" },
      { id: "follow", name: "Follow something", text: "Makes text, a sticker or a blur stick to something that moves.", needs: "video", features: ["object-tracking"], action: "Follow it", steps: ["Go to where the thing first appears and drag a box around it.", "Press Follow it.", "Choose what should move with it."], also: "track motion tracking attach pin" },
    ],
  },
  {
    title: "Fix the sound",
    tools: [
      { id: "silences", name: "Cut out silences", text: "Finds the quiet gaps and removes them in one go.", needs: "sound", features: ["silence-detection"], action: "Find silences", steps: ["Press Find silences.", "Untick any gap you want to keep, then cut."], also: "silence pause gap jump cut auto cut" },
      { id: "fillers", name: "Cut out “um” and “uh”", text: "Finds filler words in your speech and removes them.", needs: "sound", features: ["filler-detection"], action: "Find filler words", steps: ["Press Find filler words.", "Untick any you want to keep, then cut."], also: "filler um uh like speech" },
      { id: "clean-voice", name: "Clean up a voice", text: "Takes away background noise and hum.", panel: { id: "audio", label: "Audio" }, also: "noise denoise enhance speech hiss" },
      { id: "stems", name: "Separate voice and music", text: "Splits a song or clip into vocals and instruments.", panel: { id: "audio", label: "Audio" }, also: "stems vocals karaoke instrumental" },
      { id: "speakers", name: "Label who is speaking", text: "Tells voices apart and adds their names to your captions.", needs: "sound", features: ["speaker-detection"], action: "Tell voices apart", steps: ["Make captions first.", "Press the button, then type each speaker's name.", "Add the names to your captions."], also: "speaker diarization names interview podcast" },
    ],
  },
  {
    title: "Shorts, framing and cuts",
    tools: [
      { id: "shorts", name: "Turn a long video into shorts", text: "Picks the best talking parts and makes vertical clips.", panel: { id: "transcript", label: "Transcript" }, also: "clips reels tiktok viral repurpose" },
      { id: "reframe", name: "Resize and follow the person", text: "Turns a wide video vertical or square and keeps the person in view.", needs: "video", features: ["auto-reframe"], action: "Reframe", steps: ["Choose a shape and press Reframe.", "Press Use this framing. The whole video takes that shape."], also: "auto reframe vertical 9:16 aspect resize crop" },
      { id: "highlights", name: "Find the best moments", text: "Suggests the loudest, liveliest parts of a clip.", needs: "video", features: ["highlight-detection"], action: "Find moments", steps: ["Press Find moments.", "Click a time to watch it. Untick what you don't want.", "Split the clip there."], also: "highlight best exciting" },
      { id: "scenes", name: "Split at every cut", text: "Cuts a finished video back into its separate shots or scenes.", needs: "video", features: ["shot-detection", "scene-detection"], action: "Find the cuts", steps: ["Press Find the cuts.", "Check the list, then split the clip."], also: "scene shot detection split" },
      { id: "broll", name: "Ideas for extra footage", text: "Reads what's said and suggests what to show on screen.", needs: "sound", features: ["broll-suggestions"], action: "Suggest footage", steps: ["Press Suggest footage.", "Search the ideas in Stock, or add empty spots to fill later."], also: "b-roll broll cutaway stock" },
    ],
  },
  {
    title: "Words and captions",
    tools: [
      { id: "captions", name: "Auto captions", text: "Turns speech into styled captions.", panel: { id: "captions", label: "Captions" }, also: "subtitles transcribe caption" },
      { id: "edit-text", name: "Edit video by deleting words", text: "Delete a word from the text and it's cut from the video.", panel: { id: "transcript", label: "Transcript" }, also: "transcript text based" },
      { id: "script", name: "Write a script", text: "Writes a script, hooks, titles or hashtags from your idea.", credits: true, also: "ai script writer hook title description hashtags" },
      { id: "translate", name: "Translate captions", text: "Puts your captions into another language, timing unchanged.", panel: { id: "captions", label: "Captions" }, credits: true, also: "language hindi translation" },
    ],
  },
];

export const AI_TOOLS: AiTool[] = AI_TOOL_GROUPS.flatMap((g) => g.tools);

/** Tools whose name, sentence or search words contain every word typed. */
export function searchAiTools(query: string): AiTool[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return AI_TOOLS.filter((t) => {
    const hay = `${t.name} ${t.text} ${t.also}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
