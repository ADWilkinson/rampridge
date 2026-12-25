import { createStore } from "zustand/vanilla";
import type { Engine } from "@/game";
import type { OsrsCharacterFactory, renderCharacterPreview } from "@/game/osrs";
import { ensureSprites } from "@/ui/kit/sprites";
import { installMobileGuards } from "./mobile";

/**
 * Loads the game: the engine and three.js (a separate chunk, imported here so
 * the loading screen paints first), the world and character data, the
 * interface sprites and the RuneScape fonts. The title needs only the last
 * two and a still picture of its scene, so it shows while the world is on
 * its way. One engine exists for the whole session.
 */

/**
 * The title scene's first frame (scripts/bake/steps/title.ts), and the same
 * for upright windows, which the title's camera frames differently
 * (PORTRAIT_ASPECT in game/render/camera.ts). index.html preloads them.
 */
export const TITLE_PICTURE = { wide: "/game/ui/title.webp", tall: "/game/ui/title-tall.webp", tallWhen: "(max-aspect-ratio: 4/5)" };

export interface GameRuntime {
  engine: Engine;
  /** The character runtime the engine uses; also drives the design preview. */
  factory: OsrsCharacterFactory;
  renderPreview: typeof renderCharacterPreview;
  /** The element the engine renders into. It moves between screens without remounting. */
  host: HTMLDivElement;
  /** Mounts the engine into `host` once. */
  ensureMounted(): void;
}

export interface BootState {
  /** 0..1 across code, world, characters, sprites and fonts. */
  fraction: number;
  label: string;
  error: string | null;
  /** The title can show, over its picture until the world is in. */
  title: boolean;
  runtime: GameRuntime | null;
}

export const bootStore = createStore<BootState>(() => ({ fraction: 0, label: "Loading", error: null, title: false, runtime: null }));

const FONT_FACES = ['16px "RS Plain 11"', '16px "RS Plain 12"', '16px "RS Bold 12"', '16px "RS Quill 8"', '32px "RS Quill"'];
const FONT_TIMEOUT_MS = 8_000;

function withTimeout(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    task.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/** Fonts are never fatal: a missing face falls back after the timeout. */
function loadFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return Promise.resolve();
  return withTimeout(Promise.all(FONT_FACES.map((face) => document.fonts.load(face))), FONT_TIMEOUT_MS);
}

/** Resolves when the title's picture can be drawn. Without one the loading bar stays until the world is in. */
async function loadPicture(): Promise<void> {
  const img = new Image();
  img.src = matchMedia(TITLE_PICTURE.tallWhen).matches ? TITLE_PICTURE.tall : TITLE_PICTURE.wide;
  await img.decode();
}

let running: Promise<GameRuntime> | null = null;
let failedEngine: Engine | null = null;

/** One try at loading. Once it has failed, what it still had loading no longer reports: its error stays up, and a retry has the bar to itself. */
interface Attempt {
  failed: boolean;
}

async function boot(attempt: Attempt): Promise<GameRuntime> {
  const parts = { code: 0, engine: 0, sprites: 0, fonts: 0 };
  let engineLabel = "Loading world";
  const publish = () => {
    if (attempt.failed) return;
    const fraction = parts.code * 0.06 + parts.engine * 0.74 + parts.sprites * 0.14 + parts.fonts * 0.06;
    const label =
      parts.code < 1 ? "Loading game" : parts.engine < 1 ? engineLabel : parts.sprites < 1 ? "Loading interfaces" : "Loading fonts";
    bootStore.setState({ fraction: Math.min(0.99, fraction), label, error: null });
  };
  publish();

  const fonts = loadFonts().then(() => {
    parts.fonts = 1;
    publish();
  });
  const sprites = ensureSprites().then(() => {
    parts.sprites = 1;
    publish();
  });
  Promise.all([sprites, fonts, loadPicture()]).then(
    () => bootStore.setState({ title: true }),
    () => undefined,
  );

  const [game, osrs] = await Promise.all([import("@/game"), import("@/game/osrs")]);
  parts.code = 1;
  publish();

  failedEngine?.destroy();
  failedEngine = null;
  const factory = osrs.createCharacterFactory();
  const engine = game.createEngine({ characters: factory });
  const off = engine.on("progress", ({ fraction, label }) => {
    parts.engine = Math.max(parts.engine, Math.min(1, fraction));
    if (label && label !== "Ready") engineLabel = label;
    publish();
  });
  try {
    await engine.load();
  } catch (err) {
    failedEngine = engine;
    throw err;
  } finally {
    off();
  }
  parts.engine = 1;
  publish();
  await Promise.all([sprites, fonts]);

  engine.setTitleMode(true);
  const host = document.createElement("div");
  host.className = "rr-engine-host";
  Object.assign(host.style, { position: "absolute", inset: "0" });
  let mounted = false;
  return {
    engine,
    factory,
    renderPreview: osrs.renderCharacterPreview,
    host,
    ensureMounted() {
      if (mounted) return;
      mounted = true;
      engine.mount(host);
      // Mounting asked for the engine's first frame before this, so by now it has been drawn: fade it in (app.css).
      requestAnimationFrame(() => host.classList.add("is-drawn"));
    },
  };
}

/** The game once it is in, however many tries that takes. */
export function whenLoaded(): Promise<GameRuntime> {
  return new Promise((resolve) => {
    const check = ({ runtime }: BootState) => {
      if (!runtime) return;
      unsubscribe();
      resolve(runtime);
    };
    const unsubscribe = bootStore.subscribe(check);
    check(bootStore.getState());
  });
}

/** Starts loading (once); safe to call again after a failure to retry. */
export function startBoot(): Promise<GameRuntime> {
  installMobileGuards();
  if (!running) {
    const attempt: Attempt = { failed: false };
    running = boot(attempt).then(
      (runtime) => {
        bootStore.setState({ fraction: 1, label: "Ready", error: null, runtime });
        return runtime;
      },
      (err: unknown) => {
        console.error("[boot] failed to load the game", err);
        running = null;
        attempt.failed = true;
        bootStore.setState({
          error: "The bank could not be loaded. Check your connection and try again.",
        });
        throw err;
      },
    );
    // The error is shown on the loading screen; nothing else awaits this.
    running.catch(() => undefined);
  }
  return running;
}
