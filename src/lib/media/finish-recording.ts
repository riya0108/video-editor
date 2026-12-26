/**
 * Browsers write recordings as a live stream: no length and no index, so players show no duration and can't skip. This
 * repacks the same sound and picture (nothing is re-encoded) into a normal file. If that fails, the recording is returned
 * as it was: never lose a take.
 */
export async function finishRecording(recording: Blob): Promise<Blob> {
  try {
    const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat } = await import("mediabunny");
    const mp4 = recording.type.includes("mp4");
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input: new Input({ formats: ALL_FORMATS, source: new BlobSource(recording) }),
      output: new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target }),
      showWarnings: false,
    });
    if (!conversion.isValid || conversion.discardedTracks.length > 0) return recording;
    await conversion.execute();
    return target.buffer ? new Blob([target.buffer], { type: recording.type }) : recording;
  } catch (err) {
    console.warn("Couldn't add a length to the recording; keeping it as recorded:", err);
    return recording;
  }
}
