import { describe, expect, it } from "vitest";
import { CollisionMap } from "./collision";
import { bundledCollision, bundledWorldMeta, parseWorldMeta } from "./worldMeta";

describe("world meta", () => {
  const meta = parseWorldMeta(bundledWorldMeta);

  it("parses the baked Varrock West Bank", () => {
    expect(meta.origin).toEqual({ x: 3176, y: 3428 });
    expect(meta.floorHeight).toBeCloseTo(2.4375);
    expect(meta.bankers).toHaveLength(5);
    expect(meta.booths).toHaveLength(5);
    expect(meta.booths[1]!.useTile).toEqual({ x: 3185, y: 3438 });
    expect(meta.bankers[0]!.faceYaw).toBeCloseTo(-Math.PI / 2);
    expect(meta.merchantArea.length).toBeGreaterThan(4);
    expect(meta.spawn.length).toBeGreaterThan(0);
  });

  it("has a collision grid that lets players stand on every spawn tile", () => {
    const map = CollisionMap.from(bundledCollision);
    map.setBounds(meta.bounds);
    for (const t of meta.spawn) expect(map.isWalkable(t.x, t.y), `${t.x},${t.y}`).toBe(true);
  });

  it("samples a flat bank floor and a lower street", () => {
    expect(meta.heights).not.toBeNull();
    expect(meta.heights!.at(3183, 3440)).toBeCloseTo(meta.floorHeight);
    expect(meta.heights!.at(3183, 3430)).toBeLessThan(meta.floorHeight);
  });

  it("serves from every banker but the door guard", () => {
    expect(meta.bankers.filter((b) => !b.serves).map((b) => b.npcId)).toEqual([8666]);
  });

  it("fills a merchant area given as one rectangle", () => {
    const area = parseWorldMeta({ ...bundledWorldMeta, merchantArea: { minX: 1, minY: 1, maxX: 2, maxY: 3 } }).merchantArea;
    expect(area).toHaveLength(6);
    expect(area).toContainEqual({ x: 2, y: 3 });
  });
});
