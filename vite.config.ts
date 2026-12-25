import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { devApi } from "./scripts/dev-api.js";
import { SPRITE_PACK_HASH } from "./src/lib/spritePack.generated.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

/**
 * Starts the sprite pack (src/lib/spritePack.ts) with the code, like the world model and the logo index.html
 * preloads. It is added here because its URL carries the pack's hash.
 */
const preloadSprites: Plugin = {
  name: "preload-sprites",
  transformIndexHtml: (_html, { path }) => {
    if (path !== "/index.html") return;
    const href = `/game/sprites/pack.bin?v=${SPRITE_PACK_HASH}`;
    return [{ tag: "link", attrs: { rel: "preload", href, as: "fetch", crossorigin: true, fetchpriority: "low" }, injectTo: "head" }];
  },
};

export default defineConfig(({ command, mode }) => {
  // The shell first, then .env files, exactly as the dev API reads them (scripts/dev-api.ts), so the page
  // and the local API always agree on the database.
  const env = { ...loadEnv(mode, ROOT, ""), ...process.env };
  return {
    // devApi serves api/*.ts from the dev server only (apply: "serve"); production uses the Vercel functions.
    // It stays off (503) unless FIREBASE_DATABASE_EMULATOR_HOST or RAMPRIDGE_DEV_LIVE_DB=1 is set.
    plugins: [react(), devApi(), preloadSprites],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
      },
    },
    define: {
      global: "globalThis",
      // Dev server only: the page reads the database emulator the local API writes to (src/config.ts), so a
      // local browser never watches the live database while its writes go to the emulator.
      ...(command === "serve"
        ? {
            "import.meta.env.VITE_RTDB_EMULATOR_HOST": JSON.stringify(
              env.VITE_RTDB_EMULATOR_HOST?.trim() || env.FIREBASE_DATABASE_EMULATOR_HOST?.trim() || "",
            ),
          }
        : {}),
    },
    build: {
      target: "es2022",
      sourcemap: true,
      chunkSizeWarningLimit: 4096,
    },
    server: {
      port: 5173,
      strictPort: true,
    },
  };
});
