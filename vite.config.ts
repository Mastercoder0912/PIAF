import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { normalizeApiBase } from "./src/weather/apiBase.ts";

/**
 * Two builds from one codebase:
 *   npm run build          the website (Vercel). Requests to /api/... stay relative.
 *   npm run build:native   the bundle that goes inside the iOS and Android apps (output: dist-native).
 *                          Needs API_BASE_URL=https://<your deployed website>, baked in as the one constant __API_BASE__.
 * Nothing else is injected: no keys, no other environment variables (tests/secrets.test.ts enforces this).
 */
export default defineConfig(({ mode }) => {
  const native = mode === "native";
  return {
    plugins: [react()],
    // Relative asset paths so the built app works from any folder or sub-path.
    base: "./",
    define: {
      __API_BASE__: JSON.stringify(native ? normalizeApiBase(process.env.API_BASE_URL) : ""),
    },
    build: { outDir: native ? "dist-native" : "dist" },
    test: {
      include: ["tests/**/*.test.{ts,tsx}"],
      css: false,
    },
  };
});
