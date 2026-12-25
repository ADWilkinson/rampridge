/**
 * Runtime sprite registry. Resolves the kit's named sprites (spriteIds.ts) to
 * images in the sprite pack and degrades gracefully: a sprite that can't be
 * loaded is `missing` until a later try brings it, and components fall back to
 * a flat fill in the sprite's average colour (or a text label).
 *
 * Resolved URLs are also published as CSS custom properties on <html>
 * (`--spr-<name>: url(...)`), so stylesheets can use real sprites and fall
 * back to a gradient while the property is unset.
 */

import { useEffect, useSyncExternalStore } from "react";
import { loadSpritePack } from "@/lib/spritePack";
import { SPRITES, type SpriteDef, type SpriteName } from "./spriteIds";

export { SPRITES, coinsSpriteFor, type SpriteDef, type SpriteName } from "./spriteIds";

export type SpriteStatus = "pending" | "ok" | "missing";

export interface SpriteState {
  status: SpriteStatus;
  /** URL to draw. */
  url: string | null;
}

const PENDING: SpriteState = { status: "pending", url: null };
const MISSING: SpriteState = { status: "missing", url: null };

const named = new Map<SpriteName, SpriteState>();
const listeners = new Set<() => void>();
let version = 0;
let loading: Promise<void> | null = null;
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

function loadImage(url: string): Promise<SpriteState> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve({ status: "ok", url });
    img.onerror = () => resolve(MISSING);
    img.src = url;
  });
}

const browser = typeof window !== "undefined" && typeof Image !== "undefined";

/** Loads the registered sprites that aren't in yet. Resolves whether every one now is. */
async function loadMissing(): Promise<boolean> {
  if (!browser) return true;
  const pack = await loadSpritePack().catch(() => null);
  const wanted = (Object.keys(SPRITES) as SpriteName[]).filter((name) => spriteState(name).status !== "ok");
  const states = await Promise.all(
    wanted.map((name) => {
      const packed = pack?.get(SPRITES[name].bake);
      return packed ? loadImage(packed.url) : MISSING;
    }),
  );
  states.forEach((state, i) => {
    named.set(wanted[i]!, state);
    publishCssVar(wanted[i]!, state);
  });
  return !states.includes(MISSING);
}

function publishCssVar(name: SpriteName, state: SpriteState): void {
  if (typeof document === "undefined") return;
  const style = document.documentElement.style;
  if (state.status === "ok" && state.url) style.setProperty(`--spr-${name}`, `url("${state.url}")`);
  else style.removeProperty(`--spr-${name}`);
}

/**
 * Loads every registered sprite and publishes their CSS variables. Safe to
 * call repeatedly; call it at boot so sprites are ready by the time the
 * loading screen ends. Resolves when every sprite has loaded or been found
 * missing; a call after that tries the missing ones again.
 */
export function ensureSprites(): Promise<void> {
  loading ??= loadMissing().then((complete) => {
    if (!complete) loading = null;
    registrySettled = true;
    emit();
  });
  return loading;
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
