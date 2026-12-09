/**
 * Where the weather/forecast endpoints live.
 *
 * On the website the app and the endpoints share one address, so the base is "" and requests stay relative ("/api/weather").
 * Inside the iOS and Android apps the page is served from the phone itself (capacitor://localhost or https://localhost),
 * so a relative request would go nowhere. The native build therefore bakes in the absolute address of the deployed website
 * (see docs/mobile-app.md). It is a plain web address, not a secret: anyone can see it in the app.
 */

declare const __API_BASE__: string | undefined;

/**
 * Checks the address given for a native build and returns it without a trailing slash.
 * Throws a message that says what to fix, so a bad build stops loudly instead of shipping an app that cannot load weather.
 */
export function normalizeApiBase(raw: string | undefined): string {
  const text = (raw ?? "").trim();
  if (!text) {
    throw new Error("API_BASE_URL is required for a native build, e.g. API_BASE_URL=https://your-project.vercel.app");
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`API_BASE_URL is not a valid web address: "${text}"`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`API_BASE_URL must start with https:// (got "${url.protocol}//"). Phones block plain http.`);
  }
  if (url.username || url.password) throw new Error("API_BASE_URL must not contain a username or password.");
  if (url.search || url.hash) throw new Error("API_BASE_URL must be just the site address, with no ? or # part.");
  if (url.pathname !== "/") throw new Error("API_BASE_URL must be just the site address, with no path (no /something).");
  if (url.hostname === "localhost" || url.hostname.endsWith(".local")) {
    throw new Error("API_BASE_URL cannot be localhost: on a phone, localhost is the phone itself.");
  }
  return url.origin;
}

/** The base baked in at build time: "" for the website. */
export const API_BASE: string = typeof __API_BASE__ === "string" ? __API_BASE__ : "";

/** True only inside the iOS/Android apps (the native build has an API base; the website never does). */
export const IS_NATIVE_BUILD: boolean = API_BASE !== "";

/** Turns "/api/weather" into the address to call, for the current build. */
export function apiUrl(path: string, base: string = API_BASE): string {
  return `${base}${path}`;
}
