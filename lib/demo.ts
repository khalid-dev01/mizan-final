/** Local storage key for the client-side live demo workspace. */
// v2: the demo seed switched from EGP to SDG, so old EGP demo state is ignored.
export const DEMO_STORAGE_KEY = "mizan.demo.v2";
/** Previous demo key; removed on enter/exit so stale EGP state cannot linger. */
export const LEGACY_DEMO_STORAGE_KEY = "mizan.demo.v1";
/** Session storage key that remembers a dismissed demo banner. */
export const DEMO_BANNER_KEY = "mizan.demo.banner.dismissed";
/** Session storage handoff from demo mode to the sign-up form. */
export const AUTH_MODE_KEY = "mizan.auth.mode";
/** Cookie marker so the middleware lets a demo visitor reach /hub without a session. */
export const DEMO_COOKIE = "mizan_demo";
export const DEMO_COOKIE_VALUE = "1";

/**
 * Cloud calls (Supabase auth, writes, realtime) are only allowed when a
 * Supabase project exists AND the active session is not a local demo session.
 */
export function isCloudSessionAllowed(
  cloudMode: boolean,
  sessionMode: "demo" | "cloud",
): boolean {
  return cloudMode && sessionMode !== "demo";
}
