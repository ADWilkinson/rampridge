import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tile } from "@shared/protocol";
import { DEFAULT_APPEARANCE } from "@shared/world";
import { loadSpritePack } from "@/lib/spritePack";
import { SPRITE_PACK_BYTES } from "@/lib/spritePack.generated";
import { GameEngine } from "./engine";
import type { CharacterFactory, CharacterHandle } from "./osrs/types";
import type { EngineEvents, InteractVerb, MerchantSpec, TargetRef } from "./types";
import { bundledWorldMeta } from "./world/worldMeta";

// The files an engine downloads; the world's collision and layout are the bundled ones.
vi.mock("./assets", async (original) => ({
  ...(await original<typeof import("./assets")>()),
  fetchJsonOptional: async () => null,
  loadEngineFonts: async () => undefined,
  loadImage: async () => ({ width: 172, height: 196 }),
  loadSpriteFrame: async (sprite: object) => sprite,
}));
vi.mock("./render/worldScene", () => ({ loadWorld: async () => ({ root: new Group(), dispose: () => undefined }) }));

// The sprite pack can't be reached until a test says otherwise.
let online = false;
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async () => {
    if (!online) throw new TypeError("Failed to fetch");
    return new Response(new Uint8Array(SPRITE_PACK_BYTES));
  });
});

const handle = (): CharacterHandle => ({
  object: new Group(),
  height: 2,
  setLocomotion: () => undefined,
  playEmote: () => undefined,
  playSequence: () => undefined,
  update: () => undefined,
  setAppearance: () => undefined,
  dispose: () => undefined,
});

const characters: CharacterFactory = {
  load: async () => undefined,
  createPlayer: handle,
  createNpc: handle,
  randomAppearance: () => DEFAULT_APPEARANCE,
  designer: () => ({ kits: { 0: [], 1: [] }, colors: [] }),
  isValidAppearance: () => true,
};

/** Booth 2's customer tile, with a merchant to its west and one to its north: all three are used from here. */
const PLAYER: Tile = { x: 3185, y: 3440 };
const BOOTH = 2;
const MERCHANT_TILES: Tile[] = [
  { x: 3184, y: 3440 },
  { x: 3185, y: 3441 },
];

const merchant = (id: string): MerchantSpec => ({ id, name: `${id} trader`, platform: id, currency: "USD", shout: "Selling USDC!", seed: id });

describe("a merchant trading with the player", () => {
  let engine: GameEngine;
  let interactions: EngineEvents["interact"][];
  let moves: number;

  const frame = (ms: number) => {
    vi.advanceTimersByTime(ms);
    engine["tick"](0.02, performance.now());
  };
  const interact = (verb: InteractVerb, target: TargetRef) => {
    engine.choose({ verb, targetName: "", kind: "npc", interact: verb, target });
    frame(20);
  };
  const trade = (merchantId: string) => interact("trade", { kind: "merchant", merchantId });
  /** The tile the merchant has turned to for the player, or null when it is free to carry on. */
  const facing = (id: string) => engine["merchants"].get(id)!.actor.faceTile;

  beforeEach(async () => {
    vi.useFakeTimers();
    engine = new GameEngine(characters, { worldMeta: { ...bundledWorldMeta, merchantArea: MERCHANT_TILES } });
    await engine.load();
    engine.setMerchants([merchant("wise"), merchant("revolut")]);
    engine.setLocalPlayer({ pid: "me", name: "Me", appearance: DEFAULT_APPEARANCE, tile: PLAYER });
    interactions = [];
    moves = 0;
    engine.on("interact", (event) => interactions.push(event));
    engine.on("move", () => moves++);
    trade("wise");
    expect(facing("wise")).toEqual(PLAYER);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays with the player for the trade, and when they ask it again", () => {
    frame(30_000);
    expect(facing("wise")).toEqual(PLAYER);
    trade("wise");
    frame(40_000);
    expect(facing("wise")).toEqual(PLAYER);
    frame(21_000);
    expect(facing("wise")).toBeNull();
  });

  it("goes back to its walk when the player turns to the next merchant without a step", () => {
    trade("revolut");
    expect(interactions.map((i) => i.target)).toEqual([
      { kind: "merchant", merchantId: "wise" },
      { kind: "merchant", merchantId: "revolut" },
    ]);
    expect(moves).toBe(0);
    expect(facing("revolut")).toEqual(PLAYER);
    expect(facing("wise")).toBeNull();
  });

  it("goes back to its walk when the player turns to the bank booth without a step", () => {
    interact("bank", { kind: "booth", boothIndex: BOOTH });
    expect(interactions.at(-1)!.target).toEqual({ kind: "booth", boothIndex: BOOTH });
    expect(moves).toBe(0);
    expect(facing("wise")).toBeNull();
  });

  it("goes back to its walk when the server puts the player somewhere else", () => {
    engine.setLocalPlayer({ pid: "me", name: "Me", appearance: DEFAULT_APPEARANCE, tile: { x: 3182, y: 3434 } });
    frame(20);
    expect(facing("wise")).toBeNull();
  });

  it("goes back to its walk when the player leaves for the title", () => {
    engine.setTitleMode(true);
    frame(20);
    expect(facing("wise")).toBeNull();
  });
});

describe("the engine's sprites", () => {
  it("don't hold up loading when the pack can't be reached, and arrive with a later try", async () => {
    const engine = new GameEngine(characters);
    await engine.load();
    const sprites = engine["sprites"];
    expect(sprites).toEqual({ cross: [], compass: null, npcDot: null, playerDot: null, marker: null });
    expect(engine["minimap"]!["sprites"]).toBe(sprites);

    online = true;
    const pack = await loadSpritePack();
    await vi.waitFor(() => expect(sprites.cross).toHaveLength(8));
    expect(sprites.cross[4]).toBe(pack.get("cross_red_1"));
    expect(sprites).toMatchObject({
      compass: pack.get("compass"),
      npcDot: pack.get("mapdot_npc"),
      playerDot: pack.get("mapdot_player"),
      marker: pack.get("map_marker"),
    });
  });
});
