import { describe, expect, it } from "vitest";
import { initialOf, readSessionHint } from "./session-hint";

const storage = (o: Record<string, string>) => ({ length: Object.keys(o).length, key: (i: number) => Object.keys(o)[i] ?? null, getItem: (k: string) => o[k] ?? null });
const session = (user: unknown) => JSON.stringify({ access_token: "x", user });

describe("session hint for the header's account button", () => {
  it("reads the email and name from Supabase's stored session", () => {
    expect(readSessionHint(storage({ theme: "dark", "sb-abc-auth-token": session({ email: "a@example.com", user_metadata: { full_name: " Asha " } }) }))).toEqual({ email: "a@example.com", name: "Asha" });
    expect(readSessionHint(storage({ "sb-abc-auth-token": session({ email: "a@example.com" }) }))).toEqual({ email: "a@example.com", name: null });
  });
  it("is signed out without a session, mid sign-in, or with damaged data", () => {
    expect(readSessionHint(storage({ theme: "dark" }))).toBeNull();
    expect(readSessionHint(storage({ "sb-abc-auth-token-code-verifier": '"abc"' }))).toBeNull();
    expect(readSessionHint(storage({ "sb-abc-auth-token": "{oops" }))).toBeNull();
  });
  it("picks the initial from the name, then the email", () => {
    expect(initialOf({ name: "élan", email: "z@example.com" })).toBe("É");
    expect(initialOf({ name: null, email: "z@example.com" })).toBe("Z");
    expect(initialOf(null)).toBe("?");
  });
});
