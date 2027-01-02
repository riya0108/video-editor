import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { campaignIn, campaignName, rememberCampaign, rememberedCampaign } from "./campaign";
import { isFirstSignIn } from "./count";
import { laptopLink } from "./handoff";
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
    expect(countsFor({ event: "page", path: "/pricing/", visit: true, from: "www.Google.com", phone: true })).toEqual([["page", "/pricing"], ["visit", "all"], ["source", "google.com"], ["device", "phone"], ["campaign", "phone/none"]]);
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

describe("campaign links", () => {
  it("reads and tidies the name", () => {
    expect(campaignIn("?c=Reel%201!")).toBe("reel-1");
    expect(campaignIn("?utm_source=google&utm_campaign=no_watermark")).toBe("no-watermark");
    expect(campaignIn("?q=x")).toBeNull();
    for (const bad of ["", "--", "none", "other", 3, null]) expect(campaignName(bad)).toBeNull();
    expect(campaignName("a".repeat(99))).toHaveLength(40);
  });
  it("is remembered for 30 days", () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    rememberCampaign("reel-1", store, 0);
    expect(rememberedCampaign(store, 29 * 86_400_000)).toBe("reel-1");
    expect(rememberedCampaign(store, 31 * 86_400_000)).toBeNull();
    expect(m.size).toBe(0);
    m.set("clipbench.campaign", "{broken");
    expect(rememberedCampaign(store)).toBeNull();
  });
  it("counts visits, sign-ups and payments by device and campaign", () => {
    expect(countsFor({ event: "page", path: "/start", visit: true, campaign: "reel-1" })).toContainEqual(["campaign", "computer/reel-1"]);
    expect(countsFor({ event: "signup", phone: true, campaign: "reel-1" })).toEqual([["signup", "phone/reel-1"]]);
    expect(countsFor({ event: "paid", campaign: "a@b.com/x" })).toEqual([["paid", "computer/a-b-com-x"]]);
    expect(countsFor({ event: "paid" })).toEqual([["paid", "computer/none"]]);
  });
  it("knows a new account from a returning one", () => {
    const now = Date.parse("2027-01-11T10:00:00Z");
    expect(isFirstSignIn({ email_confirmed_at: "2027-01-11T09:59:58Z", last_sign_in_at: "2027-01-11T09:59:58.4Z" }, now)).toBe(true);
    expect(isFirstSignIn({ email_confirmed_at: "2027-01-01T09:00:00Z", last_sign_in_at: "2027-01-11T09:59:58Z" }, now)).toBe(false);
    expect(isFirstSignIn({ email_confirmed_at: "2027-01-01T09:00:00Z", last_sign_in_at: "2027-01-01T09:00:00Z" }, now)).toBe(false);
    expect(isFirstSignIn({}, now)).toBe(false);
  });
  it("follows the visitor from phone to computer", () => {
    expect(campaignIn(new URL(laptopLink("reel-1")).search)).toBe("reel-1");
    expect(campaignIn(new URL(laptopLink(null)).search)).toBe("sent-from-phone");
  });
});
