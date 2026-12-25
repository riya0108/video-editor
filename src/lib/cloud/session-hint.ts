/**
 * Who is signed in, read straight from the session Supabase keeps in localStorage. Only for showing the header's
 * account button without loading the Supabase library on every page. Never used to decide access: the server verifies
 * the token on each request.
 */
export interface SessionHint {
  email: string | null;
  name: string | null;
}

/** supabase-js's default storage key: "sb-<project ref>-auth-token". Layout.astro's head script matches the same shape. */
const KEY = /^sb-.+-auth-token$/;

export function readSessionHint(storage: Pick<Storage, "length" | "key" | "getItem">): SessionHint | null {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !KEY.test(key)) continue;
      const user = (JSON.parse(storage.getItem(key) ?? "null") as { user?: { email?: string; user_metadata?: { full_name?: unknown } } } | null)?.user;
      if (!user) continue;
      const name = user.user_metadata?.full_name;
      return { email: user.email ?? null, name: typeof name === "string" && name.trim() ? name.trim() : null };
    }
  } catch {
    /* blocked or damaged storage: treat as signed out */
  }
  return null;
}

/** The letter in the account circle. */
export const initialOf = (h: SessionHint | null): string => (Array.from(h?.name || h?.email || "?")[0] ?? "?").toUpperCase();
