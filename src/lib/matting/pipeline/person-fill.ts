import { loadSelfieSegmenter, segmentPersonMask } from "../../media/selfie-segmenter";
import { resizeAlphaBilinear } from "./alpha-resize";

/** The two models must agree on this much of the person before one may add to the other: otherwise the subject is something else (a product, a pet) with a person nearby. */
const MIN_AGREEMENT = 0.6;

/**
 * Fills in parts of a person the general model lost. U²-Net looks for what stands out, so a sleeve or shoulder close to the
 * background's tone can drop out for a few frames; the person model has soft edges but doesn't lose body parts. Only areas it
 * is sure of are added, so the general model's hair and edge detail stays as it is.
 */
export function fillPerson(alpha: Float32Array, person: Float32Array): Float32Array {
  let area = 0;
  let agreed = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (person[i] < 0.5) continue;
    area++;
    if (alpha[i] > 0.5) agreed++;
  }
  if (area < alpha.length * 0.01 || agreed < area * MIN_AGREEMENT) return alpha;
  return alpha.map((a, i) => {
    const t = Math.min(1, Math.max(0, (person[i] - 0.5) / 0.4));
    return Math.max(a, t * t * (3 - 2 * t));
  });
}

let unavailable = false;

/** `alpha` with fillPerson applied, or unchanged when the person model can't run here. */
export async function fillPersonFrom(source: CanvasImageSource, alpha: Float32Array, width: number, height: number): Promise<Float32Array> {
  if (unavailable) return alpha;
  const segmenter = await loadSelfieSegmenter().catch((err) => {
    console.warn("The person model isn't available; using the general model alone:", err);
    unavailable = true;
    return null;
  });
  if (!segmenter) return alpha;
  try {
    const mask = segmentPersonMask(segmenter, source as HTMLCanvasElement, performance.now());
    return mask ? fillPerson(alpha, resizeAlphaBilinear(mask.data, mask.width, mask.height, width, height)) : alpha;
  } catch (err) {
    console.warn("The person model failed on this picture:", err);
    return alpha;
  }
}
