import { afterEach, describe, expect, it } from "vitest";
import { clientKey } from "./rate-limit";

const req = (h: Record<string, string>) => new Request("https://x.test/", { headers: h });

describe("clientKey behind a proxy", () => {
  afterEach(() => {
    delete process.env.TRUST_PROXY;
  });

  it("uses the socket address unless a proxy is trusted", () => {
    expect(clientKey(req({ "x-forwarded-for": "1.1.1.1" }), "9.9.9.9")).toBe("9.9.9.9");
  });

  it("behind Cloudflare, trusts CF-Connecting-IP over a client-sent X-Forwarded-For", () => {
    process.env.TRUST_PROXY = "cloudflare";
    expect(clientKey(req({ "cf-connecting-ip": "2.2.2.2", "x-forwarded-for": "6.6.6.6" }), "10.0.0.1")).toBe("2.2.2.2");
  });

  it("behind one proxy, takes the entry it appended (a client-sent X-Forwarded-For can't spoof it)", () => {
    process.env.TRUST_PROXY = "true";
    expect(clientKey(req({ "x-forwarded-for": "6.6.6.6, 3.3.3.3" }), "10.0.0.1")).toBe("3.3.3.3");
  });
});
