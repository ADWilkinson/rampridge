import type { Tile } from "@shared/protocol";
import collisionJson from "@shared/collision.json";
import metaJson from "@shared/world-meta.json";
import type { TileRect } from "./collision";
import { HeightMap } from "./heightMap";

/**
 * World metadata baked from the cache (shared/world-meta.json): where the
 * exported area sits, the floor height, the playable bounds, spawn tiles,
 * bankers, booths and the merchants' wander area. Facings are yaw angles in
 * radians (0 = facing south, the models' default, increasing towards east).
 */

/** The baked file, bundled at build time. The type checker holds the bake to this shape. */
export type BakedWorldMeta = Omit<typeof metaJson, "merchantArea"> & {
  /** One rectangle instead of tiles comes from the dev harness's ?area=. */
  merchantArea: Tile[] | TileRect;
};
export const bundledWorldMeta: BakedWorldMeta = metaJson;

/** The collision grid from the same bake, so the client never pairs new meta with a stale cached grid. The server reads the same file. */
export const bundledCollision = collisionJson;

export interface BankerMeta {
  npcId: number;
  tile: Tile;
  faceYaw: number;
  /**
   * True when this banker serves a booth (the cache gives it a Bank op). The
   * door guard behind the closed door serves none and is Examine-only.
   */
  serves: boolean;
}

export interface BoothMeta {
  tile: Tile;
  /** Where a player stands to use the booth. */
  useTile: Tile;
}

export interface WorldMeta {
  /** World tile at the south-west corner of the exported scene (scene origin). */
  origin: Tile;
  /** Height of the bank floor in tiles. */
  floorHeight: number;
  bounds: TileRect;
  spawn: Tile[];
  bankers: BankerMeta[];
  booths: BoothMeta[];
  merchantArea: Tile[];
  /** Floor heights (the street outside is lower than the bank floor); null means flat. */
  heights: HeightMap | null;
}

function rectTiles(rect: TileRect): Tile[] {
  const out: Tile[] = [];
  for (let y = rect.minY; y <= rect.maxY; y++) for (let x = rect.minX; x <= rect.maxX; x++) out.push({ x, y });
  return out;
}

export function parseWorldMeta(raw: BakedWorldMeta): WorldMeta {
  const { origin, floorHeight, bounds, spawn, booths, merchantArea } = raw;
  return {
    origin,
    floorHeight,
    bounds,
    spawn,
    bankers: raw.bankers.map(({ npcId, tile, faceYaw, boothIndex }) => ({ npcId, tile, faceYaw, serves: boothIndex !== null })),
    booths,
    merchantArea: Array.isArray(merchantArea) ? merchantArea : rectTiles(merchantArea),
    heights: HeightMap.from(raw.heightMap, floorHeight),
  };
}
