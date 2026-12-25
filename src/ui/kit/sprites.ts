/**
 * Runtime sprite registry. Resolves the kit's named sprites (spriteIds.ts) to
 * files under the baked sprites directory and degrades gracefully: a missing
 * sprite resolves to `missing` and components fall back to a flat fill in the
 * sprite's average colour (or a text label).
 *
 * Resolved URLs are also published as CSS custom properties on <html>
 * (`--spr-<name>: url(...)`), so stylesheets can use real sprites and fall
 * back to a gradient while the property is unset.
 */

import { useEffect, useSyncExternalStore } from "react";
import { SPRITES, type SpriteDef, type SpriteName } from "./spriteIds";

export { SPRITES, coinsSpriteFor, type SpriteDef, type SpriteName } from "./spriteIds";

export type SpriteStatus = "pending" | "ok" | "missing";

export interface SpriteState {
  status: SpriteStatus;
  /** URL to draw. */
  url: string | null;
  /** Natural size once decoded. */
  width: number;
  height: number;
}

/** Directory holding the sprites and `manifest.json`. Ends with "/". */
export const SPRITE_BASE = "/game/sprites/";

const PENDING: SpriteState = { status: "pending", url: null, width: 0, height: 0 };
const MISSING: SpriteState = { status: "missing", url: null, width: 0, height: 0 };

const named = new Map<SpriteName, SpriteState>();
const listeners = new Set<() => void>();
let version = 0;
let manifestPromise: Promise<SpriteManifest | null> | null = null;
let registryPromise: Promise<void> | null = null;
let registrySettled = false;

function emit(): void {
  version++;
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function getVersion(): number {
  return version;
}

/** The bake's manifest: an entry per sprite, by bake name. */
type SpriteManifest = Partial<Record<string, { file: string }>>;

/** The manifest, or null when it can't be read. */
function loadManifest(): Promise<SpriteManifest | null> {
  manifestPromise ??= fetch(`${SPRITE_BASE}manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<SpriteManifest>) : null))
    .catch(() => null);
  return manifestPromise;
}

function loadImage(url: string): Promise<SpriteState> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img.naturalWidth > 0 ? { status: "ok", url, width: img.naturalWidth, height: img.naturalHeight } : MISSING);
    img.onerror = () => resolve(MISSING);
    img.src = url;
  });
}

const browser = typeof window !== "undefined" && typeof Image !== "undefined";

/** Loads one named sprite. */
async function loadNamed(name: SpriteName): Promise<void> {
  if (!browser) return;
  const def: SpriteDef = SPRITES[name];
  const file = def.bake && (await loadManifest())?.[def.bake]?.file;
  const state = file ? await loadImage(SPRITE_BASE + file) : MISSING;
  named.set(name, state);
  publishCssVar(name, state);
  emit();
}

function publishCssVar(name: SpriteName, state: SpriteState): void {
  if (typeof document === "undefined") return;
  const style = document.documentElement.style;
  if (state.status === "ok" && state.url) style.setProperty(`--spr-${name}`, `url("${state.url}")`);
  else style.removeProperty(`--spr-${name}`);
}

/**
 * Loads every registered sprite once and publishes their CSS variables.
 * Safe to call repeatedly; call it at boot so sprites are ready by the time
 * the loading screen ends. Resolves when every sprite has loaded or been
 * found missing.
 */
export function ensureSprites(): Promise<void> {
  registryPromise ??= Promise.all((Object.keys(SPRITES) as SpriteName[]).map(loadNamed)).then(() => {
    registrySettled = true;
    emit();
  });
  return registryPromise;
}

/** Current state of a named sprite without triggering a load. */
export function spriteState(name: SpriteName): SpriteState {
  return named.get(name) ?? PENDING;
}

/** Subscribes a component to sprite resolution and starts the registry load. */
export function useSpriteRegistry(): number {
  const v = useSyncExternalStore(subscribe, getVersion, getVersion);
  useEffect(() => {
    void ensureSprites();
  }, []);
  return v;
}

export interface UseSpriteResult extends SpriteState {
  def: SpriteDef;
}

/** Resolution state for one named sprite. */
export function useSprite(name: SpriteName): UseSpriteResult {
  useSpriteRegistry();
  return { ...spriteState(name), def: SPRITES[name] };
}

/** True when the registry has settled (hold first paint of sprite-heavy screens on it). */
export function useSpritesReady(): boolean {
  useSpriteRegistry();
  return registrySettled;
}
