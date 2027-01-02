import { describe, expect, it } from "vitest";
import { searchFootage } from "./footage-library";
import { buildRequest, normalizeResponse } from "./providers";
import { signedProxyPath, verifySigned } from "./signing";

describe("stock providers", () => {
  it("builds requests only for configured providers and carried types", () => {
    expect(buildRequest("pexels", "image", "cats", 1, {})).toBeNull();
    expect(buildRequest("pexels", "audio", "cats", 1, { pexels: "k" })).toBeNull();
    expect(buildRequest("pexels", "video", "", 1, { pexels: "k" })?.url).toContain("/videos/popular");
    expect(buildRequest("pexels", "image", "red car", 2, { pexels: "k" })).toEqual({ url: "https://api.pexels.com/v1/search?query=red%20car&per_page=24&page=2", headers: { Authorization: "k" } });
    expect(buildRequest("openverse", "audio", "rain", 1, {})?.url).toContain("license_type=commercial,modification");
    expect(buildRequest("pixabay", "video", "sea", 99, { pixabay: "p" })?.url).toContain("page=50");
  });

  it("normalizes Pexels videos to the best HD mp4", () => {
    const { items, hasMore } = normalizeResponse("pexels", "video", {
      next_page: "x",
      videos: [{ id: 7, url: "https://www.pexels.com/video/7/", image: "https://images.pexels.com/t.jpg", duration: 12, user: { name: "Ann", url: "https://www.pexels.com/@ann" }, video_files: [
        { file_type: "video/mp4", link: "https://videos.pexels.com/4k.mp4", width: 3840, height: 2160 },
        { file_type: "video/mp4", link: "https://videos.pexels.com/hd.mp4", width: 1920, height: 1080 },
        { file_type: "video/mp4", link: "https://videos.pexels.com/sd.mp4", width: 960, height: 540 },
      ] }, { id: 8, video_files: [] }],
    });
    expect(hasMore).toBe(true);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: "pexels-v7", url: "https://videos.pexels.com/hd.mp4", width: 1920, durationSec: 12, author: "Ann", license: "Pexels License" });
  });

  it("normalizes Openverse with its license and credit line", () => {
    const { items, hasMore } = normalizeResponse("openverse", "audio", { page: 1, page_count: 3, results: [{ id: "a1", title: "Rain", url: "https://cdn.example/rain.mp3", creator: "Bo", license: "by", license_version: "4.0", duration: 61500, foreign_landing_url: "https://example/rain", attribution: '"Rain" by Bo is licensed under CC BY 4.0.' }] });
    expect(hasMore).toBe(true);
    expect(items[0]).toMatchObject({ license: "CC BY 4.0", durationSec: 61.5, attribution: '"Rain" by Bo is licensed under CC BY 4.0.' });
  });

  it("asks Commons only for free footage, and never passes search operators on", () => {
    const u = new URL(buildRequest("commons", "video", 'sea" incategory:Films -cat', 2, {})!.url);
    expect(u.searchParams.get("gsrsearch")).toBe("sea incategory Films cat filetype:video filew:>1200 haslicense:unrestricted|attribution");
    expect(u.searchParams.get("gsroffset")).toBe("50");
  });

  it("keeps only short, playable, share-alike-free Commons clips", () => {
    const clip = (index: number, license: string, over = {}) => ({ index, pageid: index, title: `File:Clip ${index}.webm`, videoinfo: [{ duration: 12, width: 3840, height: 2160, mime: "video/webm", url: "https://upload.wikimedia.org/4k.webm", thumburl: "https://thumb.wikimedia.org/a.jpg", derivatives: [{ type: "video/quicktime", src: "https://x/a.mov", width: 1920 }, { type: 'video/webm; codecs="vp9"', src: "https://upload.wikimedia.org/hd.webm", width: 1920, height: 1080 }], extmetadata: { LicenseShortName: { value: license }, Artist: { value: '<a href="x">Ann &amp; Bo</a>' } }, ...over }] });
    const { items } = normalizeResponse("commons", "video", { query: { pages: [clip(3, "CC BY 4.0"), clip(1, "CC0", { duration: 60 }), clip(2, "CC BY-SA 4.0"), clip(4, "CC0", { duration: 900 }), clip(5, "CC0", { mime: "application/ogg", derivatives: [] })] } });
    expect(items.map((i) => i.id)).toEqual(["commons-3", "commons-1"]);
    expect(items[0]).toMatchObject({ url: "https://upload.wikimedia.org/hd.webm", author: "Ann & Bo", attribution: '"Clip 3" by Ann & Bo, CC BY 4.0, via Wikimedia Commons.' });
    expect(items[1].attribution).toBeUndefined();
  });

  it("leaves out Commons clips that don't belong in a stock library", () => {
    const page = (title: string, categories = "") => ({ index: 1, title: `File:${title}.webm`, videoinfo: [{ duration: 9, width: 1920, height: 1080, mime: "video/webm", url: "https://upload.wikimedia.org/a.webm", derivatives: [], extmetadata: { LicenseShortName: { value: "CC0" }, Categories: { value: categories } } }] });
    const { items } = normalizeResponse("commons", "video", { query: { pages: [page("Drone attack on the city"), page("Beach", "Nude beaches|Videos"), page("Warm light in the forest")] } });
    expect(items.map((i) => i.title)).toEqual(["Warm light in the forest"]);
  });

  it("searches the shipped footage by title and topic, plural or not", () => {
    const e = (id: string, title: string, topics: string) => ({ clip: { id, title, topics } as never, title: new Set(title.toLowerCase().split(" ")), topics: new Set(topics.split(" ")) });
    const index = [e("a", "Harbour", "boat sea"), e("b", "Red boat", "sea"), e("c", "Forest", "tree")];
    expect(searchFootage("Boats", 1, index).items.map((i) => i.id)).toEqual(["b", "a"]);
    expect(searchFootage("boat forest", 1, index).total).toBe(0);
    expect(searchFootage("", 1, index).total).toBe(3);
  });

  it("reads Coverr, without its watermarked premium clips", () => {
    expect(buildRequest("coverr", "video", "sea", 1, {})).toBeNull();
    const { items, hasMore } = normalizeResponse("coverr", "video", { pages: 3, hits: [{ id: "a", title: "Sea", duration: 9, urls: { mp4_download: "https://storage.coverr.co/a" } }, { id: "b", is_premium: true, urls: { mp4: "https://storage.coverr.co/b" } }] });
    expect(items.map((i) => i.id)).toEqual(["coverr-a"]);
    expect(hasMore).toBe(true);
  });

  it("ignores malformed upstream data instead of throwing", () => {
    expect(normalizeResponse("pixabay", "image", null).items).toEqual([]);
    expect(normalizeResponse("pexels", "image", { photos: [{ id: 1, src: {} }, "junk"] }).items).toEqual([]);
  });
});

describe("signed proxy links", () => {
  it("accepts only the exact URL it signed, until it expires", () => {
    const path = signedProxyPath("https://images.pexels.com/a.jpg", 1_000);
    const q = new URLSearchParams(path.split("?")[1]);
    expect(verifySigned(q.get("u"), q.get("e"), q.get("s"), 2_000)).toBe("https://images.pexels.com/a.jpg");
    expect(verifySigned("http://169.254.169.254/", q.get("e"), q.get("s"), 2_000)).toBeNull();
    expect(verifySigned(q.get("u"), String(Number(q.get("e")) + 1), q.get("s"), 2_000)).toBeNull();
    expect(verifySigned(q.get("u"), q.get("e"), q.get("s"), Number(q.get("e")) + 1)).toBeNull();
    expect(verifySigned(null, null, null)).toBeNull();
  });
});
