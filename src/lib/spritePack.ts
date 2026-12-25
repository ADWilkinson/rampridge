/**
 * The sprite pack: every sprite the interface and the engine draw, as the PNGs
 * the bake exported laid end to end in one file, so the title makes one request
 * for them. spritePack.generated.ts says where each PNG lies.
 *
 * A failed download is never remembered: the game starts without its sprites,
 * and the next caller tries again.
 */
import { SPRITE_PACK, SPRITE_PACK_BYTES, SPRITE_PACK_HASH, type PackedSpriteName } from "./spritePack.generated";

/** A sprite's PNG and its place inside the cache sprite's canvas. */
export interface PackedSprite {
  /** Object URL of the PNG, good for the life of the page. */
  url: string;
  w: number;
  h: number;
  offsetX: number;
  offsetY: number;
  canvasW: number;
  canvasH: number;
}

export type SpritePack = ReadonlyMap<PackedSpriteName, PackedSprite>;

/** vite.config.ts preloads the same URL. */
const SPRITE_PACK_URL = `${import.meta.env.BASE_URL}game/sprites/pack.bin?v=${SPRITE_PACK_HASH}`;

let loading: Promise<SpritePack> | null = null;
let arrive: (pack: SpritePack) => void;

/** Resolves once the pack is in, however many calls to loadSpritePack that takes. Never rejects. */
export const spritePackArrived = new Promise<SpritePack>((resolve) => {
  arrive = resolve;
});

/** The pack, downloaded once per page. A failure is tried once more, then rejects; a later call starts over. */
export function loadSpritePack(): Promise<SpritePack> {
  loading ??= download()
    // Past the HTTP cache, in case that is where the bad copy came from.
    .catch(() => download("reload"))
    .then(
      (bytes) => {
        const pack = unpack(bytes);
        arrive(pack);
        return pack;
      },
      (err: unknown) => {
        loading = null;
        console.error("[sprites] failed to load the sprite pack", err);
        throw err;
      },
    );
  return loading;
}

async function download(cache?: RequestCache): Promise<ArrayBuffer> {
  const res = await fetch(SPRITE_PACK_URL, { cache });
  if (!res.ok) throw new Error(`pack.bin: HTTP ${res.status}`);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength !== SPRITE_PACK_BYTES) throw new Error(`pack.bin: ${bytes.byteLength} bytes, expected ${SPRITE_PACK_BYTES}`);
  return bytes;
}

function unpack(bytes: ArrayBuffer): SpritePack {
  const pack = new Map<PackedSpriteName, PackedSprite>();
  for (const name of Object.keys(SPRITE_PACK) as PackedSpriteName[]) {
    const [start, length, w, h, offsetX, offsetY, canvasW, canvasH] = SPRITE_PACK[name];
    const png = new Blob([new Uint8Array(bytes, start, length)], { type: "image/png" });
    pack.set(name, { url: URL.createObjectURL(png), w, h, offsetX, offsetY, canvasW, canvasH });
  }
  return pack;
}
