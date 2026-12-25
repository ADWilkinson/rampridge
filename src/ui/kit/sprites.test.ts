import { beforeEach, describe, expect, it, vi } from "vitest";
import { SPRITE_PACK, SPRITE_PACK_BYTES } from "@/lib/spritePack.generated";
import { SPRITES, coinsSpriteFor, type SpriteDef } from "./spriteIds";

/** Called when a component that reads the sprites would draw again. */
const redraw = vi.fn();
vi.mock("react", () => ({
  useEffect: () => undefined,
  useSyncExternalStore: (subscribe: (fn: () => void) => void, snapshot: () => number) => {
    subscribe(redraw);
    return snapshot();
  },
}));

describe("ensureSprites", () => {
  /** URLs whose image doesn't decode. */
  let broken: Set<string>;
  let online: boolean;
  let properties: Map<string, string>;
  let kit: typeof import("./sprites");

  beforeEach(async () => {
    vi.resetModules();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    broken = new Set();
    online = true;
    properties = new Map();
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {
      documentElement: { style: { setProperty: (k: string, v: string) => properties.set(k, v), removeProperty: (k: string) => properties.delete(k) } },
    });
    vi.stubGlobal("fetch", async () => {
      if (!online) throw new TypeError("Failed to fetch");
      return new Response(new Uint8Array(SPRITE_PACK_BYTES));
    });
    vi.stubGlobal(
      "Image",
      class {
        onload?: () => void;
        onerror?: () => void;
        set src(url: string) {
          queueMicrotask(() => (broken.has(url) ? this.onerror?.() : this.onload?.()));
        }
      },
    );
    kit = await import("./sprites");
  });

  const statuses = () => new Set((Object.keys(SPRITES) as (keyof typeof SPRITES)[]).map((name) => kit.spriteState(name).status));

  it("loads every sprite and publishes it as a CSS property", async () => {
    expect(statuses()).toEqual(new Set(["pending"]));
    await kit.ensureSprites();
    expect(statuses()).toEqual(new Set(["ok"]));
    expect(properties.size).toBe(Object.keys(SPRITES).length);
    expect(properties.get("--spr-compass")).toBe(`url("${kit.spriteState("compass").url}")`);
  });

  it("marks the sprites missing when the pack can't be loaded, and fills them in on a later call", async () => {
    online = false;
    expect(kit.useSpritesReady()).toBe(false);
    await kit.ensureSprites();
    expect(statuses()).toEqual(new Set(["missing"]));
    expect(properties.size).toBe(0);
    expect(kit.useSpritesReady()).toBe(true);

    online = true;
    redraw.mockClear();
    await kit.ensureSprites();
    expect(redraw).toHaveBeenCalled();
    expect(statuses()).toEqual(new Set(["ok"]));
    expect(properties.size).toBe(Object.keys(SPRITES).length);
  });

  it("tries a sprite whose image failed again, and only that one", async () => {
    const { loadSpritePack } = await import("@/lib/spritePack");
    const url = (await loadSpritePack()).get("compass")!.url;
    broken.add(url);
    await kit.ensureSprites();
    expect(kit.spriteState("compass").status).toBe("missing");
    const minimap = kit.spriteState("minimapFrame");
    expect(minimap.status).toBe("ok");

    broken.clear();
    await kit.ensureSprites();
    expect(kit.spriteState("compass")).toMatchObject({ status: "ok", url });
    expect(kit.spriteState("minimapFrame")).toBe(minimap);
  });
});

describe("SPRITES", () => {
  it("has the geometry of the baked images", () => {
    for (const { bake, w, h, ox, oy, mw, mh } of Object.values(SPRITES) as SpriteDef[]) {
      expect([w, h, ox, oy, mw, mh], bake).toEqual(SPRITE_PACK[bake].slice(2));
    }
  });
});

describe("coinsSpriteFor", () => {
  it("picks the coins pile the client draws for a stack", () => {
    expect(coinsSpriteFor(1)).toBe("itemCoins1");
    expect(coinsSpriteFor(4)).toBe("itemCoins4");
    expect(coinsSpriteFor(24)).toBe("itemCoins5");
    expect(coinsSpriteFor(25)).toBe("itemCoins25");
    expect(coinsSpriteFor(999)).toBe("itemCoins250");
    expect(coinsSpriteFor(9_999)).toBe("itemCoins1000");
    expect(coinsSpriteFor(1_000_000)).toBe("itemCoins10000");
    expect(coinsSpriteFor(0)).toBe("itemCoins1");
  });
});
