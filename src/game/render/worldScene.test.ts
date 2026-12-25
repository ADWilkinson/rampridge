import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Points } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { loadWorld } from "./worldScene";

const URL_IN_LOCK = "/game/world/varrock-west-bank-objects.glb";
const load = vi.spyOn(GLTFLoader.prototype, "loadAsync");
const parse = vi.spyOn(GLTFLoader.prototype, "parseAsync");
const fetched = vi.fn(async () => new Response("model"));
vi.stubGlobal("fetch", fetched);
afterEach(() => vi.clearAllMocks());

/** One face standing in one place, as GLTFLoader hands it over; `faces` is what the placement says it has. */
function model(faces = 1): never {
  const objects = new BufferGeometry().setIndex(new BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  objects.setAttribute("position", new BufferAttribute(new Int16Array([0, 0, 0, 8, 0, 0, 0, 8, 0]), 3));
  objects.setAttribute("_hsl", new BufferAttribute(new Uint16Array([100, 100, 100]), 1));
  const at = new BufferGeometry();
  at.setAttribute("position", new BufferAttribute(new Int16Array([80, 0, 0]), 3));
  at.setAttribute("_object", new BufferAttribute(new Uint16Array([0, faces]), 2));
  const placements = new Points(at);
  placements.name = "placements";
  return { scene: new Group().add(new Mesh(objects, new MeshBasicMaterial()), placements) } as never;
}

it("lays the model out, in fog and vertex colours", async () => {
  load.mockResolvedValueOnce(model());
  const { root } = await loadWorld();
  const [mesh, ...rest] = root.children as Mesh<BufferGeometry, MeshBasicMaterial>[];
  expect(rest).toEqual([]);
  expect(mesh!.geometry.boundingBox!.min.x).toBe(80);
  expect([mesh!.material.fog, mesh!.material.vertexColors]).toEqual([true, true]);
  expect(load.mock.calls[0]![0]).toBe(URL_IN_LOCK);
  expect(fetched).not.toHaveBeenCalled();
});

it.each([
  ["is missing or cut off", () => load.mockRejectedValueOnce(new Error("404"))],
  ["doesn't fit together", () => load.mockResolvedValueOnce(model(2))],
])("reads the model again past the HTTP cache when the first copy %s", async (_, firstCopy) => {
  firstCopy();
  parse.mockResolvedValueOnce(model());
  expect((await loadWorld()).root.children).toHaveLength(1);
  expect(fetched.mock.calls).toEqual([[URL_IN_LOCK, { cache: "reload" }]]);
  expect(new TextDecoder().decode(parse.mock.calls[0]![0] as ArrayBuffer)).toBe("model");
});

it("fails when the second copy is bad too, for the Try again screen", async () => {
  load.mockRejectedValueOnce(new Error("404"));
  parse.mockRejectedValueOnce(new Error("Unexpected end of data"));
  await expect(loadWorld()).rejects.toThrow("Unexpected end of data");
});
