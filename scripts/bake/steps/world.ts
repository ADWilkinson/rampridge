/**
 * Varrock West Bank scene -> public/game/world/varrock-west-bank-objects.glb.
 *
 * Geometry comes from rs-map-viewer's SceneBuilder (the client's floor
 * blending, loc placement, ground contouring and Gouraud lighting), so the
 * colours are the client's baked vertex colours and the GLB is meant to be
 * drawn unlit. Only map level 0 is exported, as node `plane0`: the 2007
 * client hid the levels above (upper floors, roofs) while the player stood
 * indoors, and RampRidge players never leave the hall and its street strip,
 * so the engine never shows them and shipping them only cost download size.
 *
 * Fidelity details handled here:
 * - Colours: palette at the client's default brightness (0.8); textured faces
 *   carry their lightness as a linear vertex colour that modulates the
 *   texture, like the client's textured rasteriser.
 * - Draw order: the client paints faces within a model by render priority
 *   and floor decorations over the floor. With a depth buffer, coplanar
 *   faces would z-fight, so higher-priority faces and floor decorations are
 *   nudged a fraction of a unit towards their front.
 * - Back faces are culled (single-sided materials), as in the client.
 *
 * The untextured surface (all but 0.9% of the triangles) holds each distinct
 * object once, with a node `placements` that says where the copies stand
 * (lib/world-pack.ts). Load it with the game's loadWorld, which lays them out.
 */
import fs from "node:fs";
import path from "node:path";

import { Document, NodeIO, type Primitive, type TypedArray } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMaterialsUnlit, KHRMeshQuantization } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { PNG } from "pngjs";

import { getModelFaces } from "../vendor/rs-map-viewer/src/mapviewer/webgl/buffer/SceneBuffer";
import type { Model } from "../vendor/rs-map-viewer/src/rs/model/Model";
import { Model as ModelClass } from "../vendor/rs-map-viewer/src/rs/model/Model";
import type { SceneLoc } from "../vendor/rs-map-viewer/src/rs/scene/SceneLoc";
import { LocEntity } from "../vendor/rs-map-viewer/src/rs/scene/entity/LocEntity";
import { INVALID_HSL_COLOR, buildPalette } from "../vendor/rs-map-viewer/src/rs/util/ColorUtil";
import type { BakeCache } from "../lib/cache";
import { WORLD_DIR, rel, writeIfChanged } from "../lib/paths";
import { encodePng } from "../lib/png";
import { ORIGIN, SURROUNDINGS, TILE, buildAreaScene, inRect } from "../lib/region";
import { type SurfaceObject, STEPS_PER_UNIT, packSurface, toSteps } from "../lib/world-pack";

/** A model of another shape gets another name: browsers keep the old file for a day, and old pages can't read the new one. */
const WORLD_FILE = "varrock-west-bank-objects.glb";

/** The client's default brightness setting. */
export const BRIGHTNESS = 0.8;
const PALETTE = buildPalette(BRIGHTNESS, 0, 512);
const TEXTURE_SIZE = 128;
/** RS units a face is pushed towards its front per render-priority step. */
const PRIORITY_NUDGE = 0.12;
/** RS units floor decorations (rugs, debris) are lifted off the floor. */
const FLOOR_DECORATION_LIFT = 0.75;
/** The only map level exported: the one the hall and street stand on, and the only one the engine shows. */
const LEVEL = 0;

/** Faces that share a texture or are see-through; the rest are the surface's objects. */
type Bucket = {
  textureId: number;
  blend: boolean;
  /** RS units. */
  pos: number[];
  col: number[];
  uv: number[];
};

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

export async function bakeWorld(cache: BakeCache): Promise<void> {
  const area = SURROUNDINGS;
  const { scene, baseX, baseY } = buildAreaScene(cache, area, true);
  const textureLoader = cache.factory.getTextureLoader();
  const locTypes = cache.factory.getLocTypeLoader();

  const buckets = new Map<string, Bucket>();
  const bucket = (textureId: number, blend: boolean): Bucket => {
    const key = `${textureId}:${blend ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { textureId, blend, pos: [], col: [], uv: [] };
      buckets.set(key, b);
    }
    return b;
  };

  // The model's own frame: RS units from the middle of the area, so that every coordinate fits 16 bits.
  const middle = { x: ((area.minX + area.maxX + 1) / 2) * TILE, y: ((area.minY + area.maxY + 1) / 2) * TILE };
  const ox = middle.x - baseX * TILE;
  const oz = middle.y - baseY * TILE;
  const ground: SurfaceObject = { x: 0, z: 0, pos: [], hsl: [] };
  const surface = [ground];
  /** The object whose faces are being added. */
  let object = ground;

  const push = (textureId: number, x: number, y: number, z: number, hsl: number, alpha: number, u: number, v: number) => {
    const blend = alpha < 0xff;
    const at = [x - ox, -y, -(z - oz)];
    if (textureId === -1 && !blend) {
      object.pos.push(...at);
      object.hsl.push(hsl);
      return;
    }
    const b = bucket(textureId, blend);
    b.pos.push(...at);
    const a = alpha / 255;
    if (b.textureId !== -1) {
      const l = srgbToLinear((hsl & 0x7f) / 127);
      b.col.push(l, l, l, a);
    } else {
      const rgb = PALETTE[hsl & 0xffff]!;
      b.col.push(srgbToLinear(((rgb >> 16) & 0xff) / 255), srgbToLinear(((rgb >> 8) & 0xff) / 255), srgbToLinear((rgb & 0xff) / 255), a);
    }
    b.uv.push(u, v);
  };

  const tileInArea = (sceneUnitsX: number, sceneUnitsZ: number) =>
    inRect(area, baseX + (sceneUnitsX >> 7), baseY + (sceneUnitsZ >> 7));

  // ---- terrain -------------------------------------------------------------
  let triangles = 0;
  for (let sx = 0; sx < scene.sizeX; sx++) {
    for (let sy = 0; sy < scene.sizeY; sy++) {
      if (!inRect(area, baseX + sx, baseY + sy)) continue;
      const tm = scene.tiles[LEVEL]![sx]![sy]?.tileModel;
      if (!tm) continue;
      for (const face of tm.faces) {
        const v0 = face.vertices[0]!;
        if (v0.hsl === INVALID_HSL_COLOR) continue;
        for (const v of face.vertices) push(v0.textureId, v.x, v.y, v.z, v.hsl, 0xff, v.u, v.v);
        triangles++;
      }
    }
  }

  // ---- locs ------------------------------------------------------------------
  const addModel = (model: Model, sceneX: number, height: number, sceneZ: number, lift: number) => {
    const vy = model.contourVerticesY ?? model.verticesY;
    const uvs = model.uvs;
    for (const face of getModelFaces(model)) {
      const i = face.index;
      const a = model.faceColors1[i]!;
      let b = model.faceColors2[i]!;
      let c = model.faceColors3[i]!;
      if (c === -1) c = b = a;
      const idx = [model.indices1[i]!, model.indices2[i]!, model.indices3[i]!];
      const xs = idx.map((k) => sceneX + model.verticesX[k]!);
      const ys = idx.map((k) => height + vy[k]! - lift);
      const zs = idx.map((k) => sceneZ + model.verticesZ[k]!);
      // Face normal in RS space (y down); nudge along it by priority so coplanar overlays win.
      if (face.priority > 0) {
        const ux = xs[1]! - xs[0]!, uy = ys[1]! - ys[0]!, uz = zs[1]! - zs[0]!;
        const wx = xs[2]! - xs[0]!, wy = ys[2]! - ys[0]!, wz = zs[2]! - zs[0]!;
        let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        const len = Math.hypot(nx, ny, nz);
        if (len > 0) {
          // The output frame is a proper rotation of RS space and its triangles are CCW from the
          // front, so this cross product already points out of the visible side.
          const s = (PRIORITY_NUDGE * face.priority) / len;
          nx *= s; ny *= s; nz *= s;
          for (let k = 0; k < 3; k++) { xs[k]! += nx; ys[k]! += ny; zs[k]! += nz; }
        }
      }
      const cols = [a, b, c];
      for (let k = 0; k < 3; k++) {
        const u = uvs ? uvs[i * 6 + k * 2]! : 0;
        const v = uvs ? uvs[i * 6 + k * 2 + 1]! : 0;
        push(face.textureId, xs[k]!, ys[k]!, zs[k]!, cols[k]!, face.alpha, u, v);
      }
      triangles++;
    }
  };

  const resolveEntity = (entity: LocEntity): Model | undefined => {
    let locType = locTypes.load(entity.id);
    if (locType.transforms) {
      const t = locType.transform(cache.varManager, locTypes);
      if (!t) return undefined;
      locType = t;
    }
    return cache.locModelLoader.getModelAnimated(locType, entity.type, entity.rotation, entity.seqId, entity.seqId !== -1 ? 0 : -1);
  };

  const emit = (
    entity: unknown,
    sceneLoc: SceneLoc,
    offX: number,
    offY: number,
    lift: number,
  ) => {
    const sx = sceneLoc.x + offX;
    const sz = sceneLoc.y + offY;
    if (!tileInArea(sceneLoc.x, sceneLoc.y)) return;
    let model: Model | undefined;
    if (entity instanceof ModelClass) model = entity;
    else if (entity instanceof LocEntity) model = resolveEntity(entity);
    if (!model) return;
    object = { x: (sceneLoc.x >> 7) * TILE - ox, z: -((sceneLoc.y >> 7) * TILE - oz), pos: [], hsl: [] };
    surface.push(object);
    // Multiloc entities were stored without contouring; their sceneLoc.height is the tile centre.
    addModel(model, sx, sceneLoc.height, sz, lift);
  };

  for (let tx = 0; tx < scene.sizeX; tx++) {
    for (let ty = 0; ty < scene.sizeY; ty++) {
      const tile = scene.tiles[LEVEL]![tx]![ty];
      if (!tile) continue;
      if (tile.floorDecoration) emit(tile.floorDecoration.entity, tile.floorDecoration, 0, 0, FLOOR_DECORATION_LIFT);
      if (tile.wall) {
        emit(tile.wall.entity0, tile.wall, 0, 0, 0);
        emit(tile.wall.entity1, tile.wall, 0, 0, 0);
      }
      if (tile.wallDecoration) {
        const d = tile.wallDecoration;
        emit(d.entity0, d, d.offsetX, d.offsetY, 0);
        emit(d.entity1, d, 0, 0, 0);
      }
      for (const loc of tile.locs) {
        if (loc.startX !== tx || loc.startY !== ty) continue;
        emit(loc.entity, loc, 0, 0, 0);
      }
    }
  }

  // ---- glTF ------------------------------------------------------------------
  const doc = new Document();
  doc.createBuffer();
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  const root = doc.createNode("varrock_west_bank");
  doc.createScene("varrock_west_bank").addChild(root);
  const buf = doc.getRoot().listBuffers()[0]!;

  const textures = new Map<number, ReturnType<typeof doc.createTexture>>();
  const materials = new Map<string, ReturnType<typeof doc.createMaterial>>();
  const textureFor = (id: number) => {
    let tex = textures.get(id);
    if (tex) return tex;
    const px = textureLoader.getPixelsArgb(id, TEXTURE_SIZE, true, BRIGHTNESS);
    const transparent = textureLoader.isTransparent(id);
    const png = new PNG({ width: TEXTURE_SIZE, height: TEXTURE_SIZE });
    for (let i = 0; i < TEXTURE_SIZE * TEXTURE_SIZE; i++) {
      const p = px[i]!;
      png.data[i * 4] = (p >> 16) & 0xff;
      png.data[i * 4 + 1] = (p >> 8) & 0xff;
      png.data[i * 4 + 2] = p & 0xff;
      png.data[i * 4 + 3] = transparent ? (p >>> 24) & 0xff : 0xff;
    }
    tex = doc.createTexture(`texture_${id}`).setImage(encodePng(png)).setMimeType("image/png");
    textures.set(id, tex);
    return tex;
  };
  const materialFor = (textureId: number, blend: boolean) => {
    const key = `${textureId}:${blend}`;
    let m = materials.get(key);
    if (m) return m;
    m = doc
      .createMaterial(textureId === -1 ? (blend ? "vertex_colour_alpha" : "vertex_colour") : `texture_${textureId}${blend ? "_alpha" : ""}`)
      .setExtension("KHR_materials_unlit", unlit.createUnlit())
      .setDoubleSided(false)
      .setAlphaMode(blend ? "BLEND" : "OPAQUE");
    if (textureId !== -1) {
      const tex = textureFor(textureId);
      m.setBaseColorTexture(tex);
      m.getBaseColorTextureInfo()!.setWrapS(10497).setWrapT(10497).setMagFilter(9728).setMinFilter(9987);
      if (textureLoader.isTransparent(textureId) && !blend) m.setAlphaMode("MASK").setAlphaCutoff(0.5);
    }
    materials.set(key, m);
    return m;
  };

  const accessor = (type: "SCALAR" | "VEC2" | "VEC3" | "VEC4", array: TypedArray) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buf);
  const step = 1 / (TILE * STEPS_PER_UNIT);
  const mesh = doc.createMesh(`plane${LEVEL}`);
  const node = doc
    .createNode(`plane${LEVEL}`)
    .setTranslation([middle.x / TILE - ORIGIN.x, 0, -(middle.y / TILE - ORIGIN.y)])
    .setScale([step, step, step])
    .setMesh(mesh);
  root.addChild(node);
  const list = [...buckets.values()]
    // opaque and masked, then blended, each by texture id: stable draw order
    .sort((a, b) => Number(a.blend) - Number(b.blend) || a.textureId - b.textureId);
  for (const b of list) {
    const prim: Primitive = doc
      .createPrimitive()
      .setAttribute("POSITION", accessor("VEC3", Int16Array.from(b.pos, toSteps)))
      .setAttribute("COLOR_0", accessor("VEC4", new Float32Array(b.col)))
      .setMaterial(materialFor(b.textureId, b.blend));
    if (b.textureId !== -1) prim.setAttribute("TEXCOORD_0", accessor("VEC2", new Float32Array(b.uv)));
    mesh.addPrimitive(prim);
  }
  await MeshoptEncoder.ready;
  // Not the bundled meshopt() step: it rounds positions to 14 bits, off the client's grid.
  await doc.transform(
    dedup(),
    weld(),
    quantize({ pattern: /^(COLOR|TEXCOORD)_0$/, quantizeColor: 8, quantizeTexcoord: 12 }),
    reorder({ encoder: MeshoptEncoder, target: "size" }),
    prune({ keepLeaves: true, keepAttributes: true }),
  );

  // Added last: reordering across objects would mix their faces.
  const packed = packSurface(surface, (index) => MeshoptEncoder.reorderMesh(index, true, true));
  if (packed.index.length === 0) throw new Error("plane 0 exported no geometry");
  const others = mesh.listPrimitives();
  for (const prim of others) mesh.removePrimitive(prim);
  mesh.addPrimitive(
    doc
      .createPrimitive()
      .setAttribute("POSITION", accessor("VEC3", packed.position))
      .setAttribute("_HSL", accessor("SCALAR", packed.hsl))
      .setIndices(accessor("SCALAR", packed.index))
      .setMaterial(materialFor(-1, false)),
  );
  for (const prim of others) mesh.addPrimitive(prim);
  const placements = doc
    .createPrimitive()
    .setMode(0)
    .setAttribute("POSITION", accessor("VEC3", packed.placement))
    .setAttribute("_OBJECT", accessor("VEC2", packed.object));
  root.addChild(doc.createNode("placements").setMesh(doc.createMesh("placements").addPrimitive(placements)));

  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const io = new NodeIO().registerExtensions([KHRMaterialsUnlit, KHRMeshQuantization, EXTMeshoptCompression]).registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
  });
  const glb = await io.writeBinary(doc);
  // The model's earlier names, which nothing loads.
  for (const f of fs.readdirSync(WORLD_DIR)) if (f.endsWith(".glb") && f !== WORLD_FILE) fs.rmSync(path.join(WORLD_DIR, f));
  const file = path.join(WORLD_DIR, WORLD_FILE);
  writeIfChanged(file, glb);
  console.log(
    `  world: ${triangles} triangles, ${packed.placement.length / 3} objects (${packed.distinct} distinct), textures ${[...textures.keys()].join(",")}, ${(glb.byteLength / 1024).toFixed(0)} KB -> ${rel(file)}`,
  );
}
