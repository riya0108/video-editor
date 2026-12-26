import { describe, expect, it } from "vitest";
import { clientKey, rateLimit, resetRateLimits } from "./rate-limit";

describe("rate limit", () => {
  it("allows up to max per window per client, then reports the wait", () => {
    resetRateLimits();
    const lim = { max: 3, windowMs: 10_000 };
    expect(rateLimit("r", "a", lim, 0)).toBeNull();
    expect(rateLimit("r", "a", lim, 1000)).toBeNull();
    expect(rateLimit("r", "a", lim, 2000)).toBeNull();
    expect(rateLimit("r", "a", lim, 3000)).toBe(7);
    expect(rateLimit("r", "b", lim, 3000)).toBeNull(); // other clients unaffected
    expect(rateLimit("other", "a", lim, 3000)).toBeNull(); // per route
    expect(rateLimit("r", "a", lim, 10_001)).toBeNull(); // the first hit left the window
  });
});

describe("clientKey with IPv6", () => {
  const key = (ip: string) => clientKey(new Request("http://x"), ip);
  it("counts one connection's whole /64 together, and different ones apart", () => {
    expect(key("2001:db8:1:2:aaaa::1")).toBe(key("2001:0db8:1:2:bbbb:cccc:dddd:eeee"));
    expect(key("2001:db8:1:2::1")).not.toBe(key("2001:db8:1:3::1"));
    expect(key("2001:db8::1")).toBe("2001:db8:0:0::");
    expect(key("203.0.113.7")).toBe("203.0.113.7");
    expect(key("::ffff:203.0.113.7")).toBe("::ffff:203.0.113.7");
  });
});
