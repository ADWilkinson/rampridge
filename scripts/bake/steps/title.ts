/**
 * public/game/ui/title.webp and title-tall.webp: the title scene's first
 * frame, which the title shows until the world has downloaded and the engine
 * has drawn it live (src/app/boot.ts). The engine draws it here too, from the
 * baked world and actors, in headless Chrome on a throwaway dev server.
 * Without Chrome or the repository's own packages the step is skipped: the
 * game then keeps its loading bar until the world is in.
 */
import fs from "node:fs";
import { createServer as createPortProbe } from "node:net";
import path from "node:path";

import { CHROME_PATH, openChrome } from "../lib/chrome";
import { REPO_DIR, UI_DIR, rel, writeIfChanged } from "../lib/paths";

/**
 * The title's camera (src/game/render/camera.ts) keeps its height of view in
 * wide windows and has its own angle in upright ones. There it keeps its width
 * of view down to an aspect of 0.688 and its height below that, so a tall
 * picture of exactly that shape, cropped to the window, always matches.
 */
const PICTURES = [
  { file: "title.webp", width: 1980, height: 900 },
  { file: "title-tall.webp", width: 826, height: 1200 },
];
const QUALITY = 80;

/** vite.config.ts insists on its port, which a running dev server holds. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createPortProbe();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

export async function bakeTitle(): Promise<void> {
  if (!fs.existsSync(CHROME_PATH)) {
    console.log(`  title: no Chrome at ${CHROME_PATH} (set CHROME_PATH), the title pictures are left as they are`);
    return;
  }
  if (!fs.existsSync(path.join(REPO_DIR, "node_modules/vite"))) {
    console.log("  title: the repository's own packages aren't installed (bun install in its root), the title pictures are left as they are");
    return;
  }
  // Loaded here, so that every other step works with the bake's packages alone.
  const { createServer } = await import("vite");
  const port = await freePort();
  const server = await createServer({ root: REPO_DIR, logLevel: "error", server: { host: "127.0.0.1", port, hmr: false } });
  try {
    await server.listen();
    const chrome = await openChrome();
    try {
      for (const { file, width, height } of PICTURES) {
        const { image } = await chrome.capture(`http://127.0.0.1:${port}/scripts/bake/render/title.html`, { width, height, webp: QUALITY });
        writeIfChanged(path.join(UI_DIR, file), image);
        console.log(`  title: ${rel(path.join(UI_DIR, file))} (${width}x${height}, ${image.length} bytes)`);
      }
    } finally {
      chrome.close();
    }
  } finally {
    await server.close();
  }
}
