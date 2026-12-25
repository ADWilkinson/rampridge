import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, Points, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { hslToRgb } from "../osrs/color";
import { layOutObjects, layOutWorld } from "./worldObjects";

/** A floor tile (two faces) and a one-face flag; the flag stands in three places. */
function packed(): { objects: BufferGeometry; placements: BufferGeometry } {
  const objects = new BufferGeometry();
  objects.setAttribute("position", new BufferAttribute(new Int16Array([0, 0, 0, 80, 0, 0, 0, 0, -80, 80, 0, -80, 0, 4, 0, 8, 4, 0, 0, 20, -2]), 3));
  objects.setAttribute("_hsl", new BufferAttribute(new Uint16Array([100, 100, 100, 100, 9000, 9000, 51000]), 1));
  objects.setIndex(new BufferAttribute(new Uint32Array([0, 1, 2, 2, 1, 3, 4, 5, 6]), 1));
  const placements = new BufferGeometry();
  placements.setAttribute("position", new BufferAttribute(new Int16Array([0, 0, 0, 16, 0, -16, -400, 24, 800, 30, 8, -30]), 3));
  placements.setAttribute("_object", new BufferAttribute(new Uint16Array([0, 2, 1, 1, 1, 1, 1, 1]), 2));
  return { objects, placements };
}

/** The laid-out faces, each as its three corners' [x, y, z]. */
function faces(g: BufferGeometry): number[][][] {
  const p = g.attributes.position!;
  const corners = [...g.index!.array].map((i) => [p.getX(i), p.getY(i), p.getZ(i)]);
  return Array.from({ length: corners.length / 3 }, (_, f) => corners.slice(f * 3, f * 3 + 3));
}

describe("layOutObjects", () => {
  it("puts every copy where its placement says", () => {
    const { objects, placements } = packed();
    expect(faces(layOutObjects(objects, placements))).toEqual([
      [[0, 0, 0], [80, 0, 0], [0, 0, -80]],
      [[0, 0, -80], [80, 0, 0], [80, 0, -80]],
      [[16, 4, -16], [24, 4, -16], [16, 20, -18]],
      [[-400, 28, 800], [-392, 28, 800], [-400, 44, 798]],
      [[30, 12, -30], [38, 12, -30], [30, 28, -32]],
    ]);
  });

  it("gives each copy the colours of its object, in linear bytes", () => {
    const { objects, placements } = packed();
    const g = layOutObjects(objects, placements);
    const colour = g.attributes.color!;
    expect([colour.itemSize, colour.normalized, colour.count]).toEqual([4, true, 13]);
    // three's Color turns an sRGB hex into linear light, which is what a material multiplies by.
    const linear = (hsl: number) => [...new Color(hslToRgb(hsl)).toArray().map((c) => Math.round(c * 255)), 255];
    const flag = [linear(9000), linear(9000), linear(51000)];
    expect([...colour.array]).toEqual([linear(100), linear(100), linear(100), linear(100), ...flag, ...flag, ...flag].flat());
  });

  it("has bounds with every corner inside, so the renderer never skips it", () => {
    const { objects, placements } = packed();
    const g = layOutObjects(objects, placements);
    for (const corner of faces(g).flat()) {
      expect(g.boundingBox!.containsPoint(new Vector3(...corner))).toBe(true);
      expect(g.boundingSphere!.containsPoint(new Vector3(...corner))).toBe(true);
    }
  });

  it.each<[string, (p: ReturnType<typeof packed>) => void]>([
    ["no colours", ({ objects }) => objects.deleteAttribute("_hsl")],
    ["no faces", ({ objects }) => objects.setIndex(null)],
    ["no placements", ({ placements }) => placements.deleteAttribute("position")],
    ["no object numbers", ({ placements }) => placements.deleteAttribute("_object")],
    ["an empty list", ({ placements }) => placements.setAttribute("_object", new BufferAttribute(new Uint16Array(), 2))],
    ["an object that comes before its turn", ({ placements }) => placements.attributes._object!.setX(1, 2)],
    ["more faces than there are", ({ placements }) => placements.attributes._object!.setY(1, 2)],
    ["faces no object owns", ({ placements }) => placements.attributes._object!.setY(0, 1)],
    ["a corner past the last vertex", ({ objects }) => objects.index!.setX(8, 7)],
    ["vertices no face uses", ({ objects }) => objects.index!.setX(8, 5)],
  ])("refuses a model with %s", (_name, damage) => {
    const p = packed();
    damage(p);
    expect(() => layOutObjects(p.objects, p.placements)).toThrow("The world model is damaged or from another version");
  });
});

describe("layOutWorld", () => {
  /** As GLTFLoader hands it over: the surface and a textured mesh in one node, the placements in another. */
  function world(): { root: Group; surface: Mesh<BufferGeometry, MeshBasicMaterial>; textured: Mesh } {
    const { objects, placements } = packed();
    const surface = new Mesh(objects, new MeshBasicMaterial());
    const textured = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    const points = new Points(placements);
    points.name = "placements";
    const root = new Group().add(new Group().add(surface, textured), points);
    return { root, surface, textured };
  }

  it("swaps the packed surface for the laid-out one and drops the placements", () => {
    const { root, surface, textured } = world();
    const before = textured.geometry;
    layOutWorld(root);
    expect(faces(surface.geometry)).toHaveLength(5);
    expect(surface.material.vertexColors).toBe(true);
    expect(textured.geometry).toBe(before);
    expect(root.getObjectByName("placements")).toBeUndefined();
  });

  it("refuses a model without a packed surface or without placements", () => {
    const old = world();
    old.surface.geometry.deleteAttribute("_hsl");
    expect(() => layOutWorld(old.root)).toThrow("another version");
    const bare = world();
    bare.root.getObjectByName("placements")!.removeFromParent();
    expect(() => layOutWorld(bare.root)).toThrow("another version");
  });
});
