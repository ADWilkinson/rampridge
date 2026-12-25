/** Packs small made-up surfaces and lays them out again with the game's own loader. */
import { BufferAttribute, BufferGeometry } from "three";
import { describe, expect, it } from "vitest";

import { layOutObjects } from "../../../src/game/render/worldObjects";
import { type PackedSurface, type Reorder, STEPS_PER_UNIT, type SurfaceObject, packSurface, toSteps } from "../lib/world-pack";

/** Numbers vertices in order of first use, back to front so that it differs from the order they came in. */
const reorder: Reorder = (index) => {
  const count = Math.max(...index) + 1;
  const remap = Uint32Array.from({ length: count }, (_, i) => count - 1 - i);
  index.forEach((v, i) => (index[i] = remap[v]!));
  return [remap, count];
};

/** The bench's faces around its tile's south-west corner: two quads that share an edge, with nudged heights. */
const BENCH = [
  [[0, 10, 0], [64, 10, 0], [0, 10, -32]],
  [[64, 10, 0], [64, 10, -32], [0, 10, -32]],
  [[0, 0, 0], [64, 0, 0], [64, 10.125, 0]],
  [[0, 0, 0], [64, 10.125, 0], [0, 10.75, 0]],
];
const WOOD = [5000, 5000, 5010, 5000, 5020, 5010, 5000, 5000, 5000, 5000, 5000, 5000];

function place(shape: number[][][], hsl: number[], x: number, y: number, z: number): SurfaceObject {
  return { x, z, pos: shape.flat().flatMap((v) => [v[0]! + x, v[1]! + y, v[2]! + z]), hsl: [...hsl] };
}
/** The same shape a quarter turn round, as the client does before it lights a model. */
const turned = (shape: number[][][]) => shape.map((f) => f.map(([x, y, z]) => [-z!, y!, x!]));

const GROUND: SurfaceObject = { x: 0, z: 0, pos: [-2752, 0, 3136, 2752, 0, 3136, -2752, 16, -3136, 2752, 0, 3136, 2752, 40, -3136, -2752, 16, -3136], hsl: [90, 91, 92, 91, 93, 92] };
const TOWN = [
  GROUND,
  place(BENCH, WOOD, 128, 0, -256),
  place(BENCH, WOOD, -1280, 312, 640),
  { x: 256, z: 256, pos: [], hsl: [] },
  place(turned(BENCH), WOOD, 384, 0, 512),
  place(BENCH, WOOD.map((c) => c + 7), 512, 0, 512),
  place(turned(BENCH), WOOD, -384, 7, -512),
];

function geometries(p: PackedSurface): [BufferGeometry, BufferGeometry] {
  const objects = new BufferGeometry().setIndex(new BufferAttribute(p.index, 1));
  objects.setAttribute("position", new BufferAttribute(p.position, 3));
  objects.setAttribute("_hsl", new BufferAttribute(p.hsl, 1));
  const placements = new BufferGeometry();
  placements.setAttribute("position", new BufferAttribute(p.placement, 3));
  placements.setAttribute("_object", new BufferAttribute(p.object, 2));
  return [objects, placements];
}

describe("packSurface", () => {
  it("keeps one of each object: a turned, recoloured or moved one is told apart", () => {
    const p = packSurface(TOWN, reorder);
    expect(p.distinct).toBe(4);
    // [object, faces] per placement; the empty object is left out.
    expect([...p.object]).toEqual([0, 2, 1, 4, 1, 4, 2, 4, 3, 4, 2, 4]);
    expect(p.index.length / 3).toBe(2 + 4 * 3);
    expect([...p.placement.slice(3, 9)]).toEqual([128, 0, -256, -1280, 312, 640].map((n) => n * STEPS_PER_UNIT));
  });

  it("comes back from the game's loader with every face where it was, corners in order", () => {
    const g = layOutObjects(...geometries(packSurface(TOWN, reorder)));
    const at = g.attributes.position!;
    const out = [...g.index!.array].flatMap((i) => [at.getX(i), at.getY(i), at.getZ(i)].map((n) => n / STEPS_PER_UNIT));
    expect(out).toEqual(TOWN.flatMap((o) => o.pos));
  });

  it("shares a vertex only between corners with the same place and colour", () => {
    // Four for the seat and four for the front: they meet at the same two corners, but the nudge keeps them apart.
    const p = packSurface([place(BENCH, WOOD, 0, 0, 0)], reorder);
    expect(p.hsl.length).toBe(8);
    expect(packSurface([place(BENCH, WOOD.map((_, i) => i), 0, 0, 0)], reorder).hsl.length).toBe(12);
  });

  it("gives the same numbers every time and leaves its input alone", () => {
    const before = structuredClone(TOWN);
    expect(packSurface(TOWN, reorder)).toEqual(packSurface(TOWN, reorder));
    expect(TOWN).toEqual(before);
  });
});

it("toSteps rounds to an eighth of a unit and refuses what 16 bits can't hold", () => {
  expect([0.12, 0.24, 0.75, -12.4, 4095.875].map(toSteps)).toEqual([1, 2, 6, -99, 32767]);
  for (const units of [4096, -4096.1, Number.NaN, Infinity]) expect(() => toSteps(units)).toThrow("does not fit 16 bits");
});
