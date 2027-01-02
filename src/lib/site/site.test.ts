import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { reportAlive } from "./heartbeat";
import { cleanPath, PUBLIC_PAGES, SITE } from "./public-pages";
import { countsFor, isBot, VisitBuffer, type VisitCount } from "./visits";

const pagesDir = join(process.cwd(), "src/pages");

describe("public pages (sitemap)", () => {
  it("are exactly the site's indexable pages", () => {
    const files = (readdirSync(pagesDir, { recursive: true }) as string[])
      .filter((f) => f.endsWith(".astro") && !/(^|\/)\._/.test(f) && !f.includes("["))
      .filter((f) => !/<Layout[^>]*\snoindex\b/.test(readFileSync(join(pagesDir, f), "utf8")))
      .map((f) => cleanPath(`/${f.replace(/\.astro$/, "").replace(/(^|\/)index$/, "")}`));
    expect([...PUBLIC_PAGES].sort()).toEqual(files.sort());
  });
  it("is linked from robots.txt", () => {
    expect(readFileSync(join(process.cwd(), "public/robots.txt"), "utf8")).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    expect(existsSync(join(pagesDir, "sitemap.xml.ts"))).toBe(true);
  });
});

describe("visit counts", () => {
  it("counts a visit, its source and device", () => {
    expect(countsFor({ event: "page", path: "/pricing/", visit: true, from: "www.Google.com", phone: true })).toEqual([["page", "/pricing"], ["visit", "all"], ["source", "google.com"], ["device", "phone"]]);
  });
  it("counts only the page when moving around the site", () => {
    expect(countsFor({ event: "page", path: "/" })).toEqual([["page", "/"]]);
  });
  it("never stores text a stranger makes up", () => {
    expect(countsFor({ event: "page", path: "/a@b.com", visit: true })).toEqual([]);
    expect(countsFor({ event: "tool", name: "nope" })).toEqual([]);
    expect(countsFor({ event: "page", path: "/", visit: true, from: "evil.com/?email=a@b.com" })).toContainEqual(["source", "other"]);
    for (const junk of [null, 1, "x", [], {}, { event: "page", path: 3 }]) expect(countsFor(junk)).toEqual([]);
  });
  it("counts tools and exports", () => {
    expect(countsFor({ event: "tool", name: "green-screen" })).toEqual([["tool", "green-screen"]]);
    expect(countsFor({ event: "export" })).toEqual([["export", "video"]]);
  });
  it("recognises robots", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBot(null)).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile Safari/604.1")).toBe(false);
  });
  it("adds up, saves together, and keeps the numbers when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const saved: VisitCount[][] = [];
    let broken = true;
    const b = new VisitBuffer(async (c) => {
      if (broken) throw new Error("offline");
      saved.push(c);
    }, 60_000);
    b.add("page", "/");
    b.add("page", "/");
    await b.flush();
    b.add("page", "/");
    broken = false;
    await b.flush();
    await b.flush();
    expect(saved).toEqual([[{ kind: "page", name: "/", n: 3 }]]);
    vi.restoreAllMocks();
  });
});

describe("outage heartbeat", () => {
  it("reports only while the tunnel is connected, and never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const save = vi.fn(async () => {});
    const answers = (status: number) => (async () => new Response("", { status })) as unknown as typeof fetch;
    expect(await reportAlive("http://t/ready", save, answers(200))).toBe(true);
    expect(await reportAlive("http://t/ready", save, answers(503))).toBe(false);
    expect(await reportAlive("http://t/ready", save, (async () => { throw new Error("no answer"); }) as unknown as typeof fetch)).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(await reportAlive("http://t/ready", async () => { throw new Error("database paused"); }, answers(200))).toBe(false);
    vi.restoreAllMocks();
  });
});
