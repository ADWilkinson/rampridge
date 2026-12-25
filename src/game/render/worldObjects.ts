import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  type Mesh,
  type MeshBasicMaterial,
  type Object3D,
  Sphere,
} from "three";
import { writeLinearRgb } from "../osrs/color";

/**
 * Lays out the world's untextured surface. The model holds each distinct
 * object once and lists where its copies stand (scripts/bake/lib/world-pack.ts),
 * because a third of the triangles are repeats. The copies all go into one
 * mesh, so the world still draws in as many calls as it has materials.
 */

const UNREADABLE = "The world model is damaged or from another version";

/** One attribute's numbers: item `i` starts at `array[offset + i * stride]`. */
interface Numbers {
  array: ArrayLike<number>;
  stride: number;
  offset: number;
}

function numbers(attribute: BufferAttribute | InterleavedBufferAttribute): Numbers {
  return attribute instanceof InterleavedBufferAttribute
    ? { array: attribute.data.array, stride: attribute.data.stride, offset: attribute.offset }
    : { array: attribute.array, stride: attribute.itemSize, offset: 0 };
}

/** A distinct object: its run of faces and vertices. */
interface Part {
  face: number;
  faces: number;
  vertex: number;
  vertices: number;
}

/**
 * `objects` has `position` and `_hsl`; `placements` has `position` and
 * `_object` (object number, face count). Objects are numbered in order of
 * first use, and their faces and vertices follow one another in that order.
 * Throws when the two disagree, rather than draw a heap of faces.
 */
export function layOutObjects(objects: BufferGeometry, placements: BufferGeometry): BufferGeometry {
  const { position, _hsl } = objects.attributes;
  const { position: place, _object } = placements.attributes;
  if (!objects.index || !position || !_hsl || !place || !_object) throw new Error(UNREADABLE);
  const index = objects.index.array;

  const parts: Part[] = [];
  let face = 0;
  let vertex = 0;
  let faces = 0;
  let vertices = 0;
  for (let i = 0; i < _object.count; i++) {
    const number = _object.getX(i);
    if (number === parts.length) {
      const part: Part = { face, faces: _object.getY(i), vertex, vertices: 0 };
      face += part.faces;
      if (face * 3 > index.length) throw new Error(UNREADABLE);
      for (let k = part.face * 3; k < face * 3; k++) if (index[k]! >= vertex) vertex = index[k]! + 1;
      if (vertex > position.count) throw new Error(UNREADABLE);
      part.vertices = vertex - part.vertex;
      parts.push(part);
    }
    const part = parts[number];
    if (!part) throw new Error(UNREADABLE);
    faces += part.faces;
    vertices += part.vertices;
  }
  if (faces === 0 || face * 3 !== index.length || vertex !== position.count) throw new Error(UNREADABLE);

  // Four to a vertex: WebGL wants each one on a four-byte boundary.
  const xyz = new Int16Array(vertices * 4);
  const rgba = new Uint8Array(vertices * 4);
  const corners = new Uint32Array(faces * 3);
  const colours = new Uint32Array(rgba.buffer);
  const palette = new Uint32Array(0x10000);
  const from = numbers(position);
  const hsl = numbers(_hsl);
  let v = 0;
  let c = 0;
  for (let i = 0; i < _object.count; i++) {
    const part = parts[_object.getX(i)]!;
    addFaces(corners, c, index, part, v - part.vertex);
    addPositions(xyz, v, from, part, place.getX(i), place.getY(i), place.getZ(i));
    addColours(colours, v, hsl, part, palette);
    c += part.faces * 3;
    v += part.vertices;
  }

  const geometry = new BufferGeometry();
  geometry.setIndex(new BufferAttribute(corners, 1));
  geometry.setAttribute("position", new InterleavedBufferAttribute(new InterleavedBuffer(xyz, 4), 3, 0));
  geometry.setAttribute("color", new BufferAttribute(rgba, 4, true));
  // Roomy, but every vertex is inside: each is one of an object's, moved by a placement. Measuring them all would cost as much as moving them.
  const [reach, places] = [bounds(objects), bounds(placements)];
  geometry.boundingBox = new Box3(reach.min.clone().add(places.min), reach.max.clone().add(places.max));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere());
  return geometry;
}

// One small loop each: the browser compiles these after a few objects, long before it would one big loop.

function addFaces(out: Uint32Array, at: number, index: ArrayLike<number>, { face, faces }: Part, shift: number): void {
  for (let k = face * 3, end = k + faces * 3; k < end; k++) out[at++] = index[k]! + shift;
}

function addPositions(out: Int16Array, vertex: number, { array, stride, offset }: Numbers, part: Part, x: number, y: number, z: number): void {
  let to = vertex * 4;
  for (let k = offset + part.vertex * stride, end = k + part.vertices * stride; k < end; k += stride, to += 4) {
    out[to] = array[k]! + x;
    out[to + 1] = array[k + 1]! + y;
    out[to + 2] = array[k + 2]! + z;
  }
}

/** `palette` holds the colours met so far as RGBA bytes; 0 is one that hasn't been. */
function addColours(out: Uint32Array, at: number, { array, stride, offset }: Numbers, part: Part, palette: Uint32Array): void {
  for (let k = offset + part.vertex * stride, end = k + part.vertices * stride; k < end; k += stride) {
    const hsl = array[k]!;
    if (palette[hsl] === 0) palette[hsl] = pack(hsl);
    out[at++] = palette[hsl]!;
  }
}

const linear = new Float32Array(3);
const bytes = new Uint8Array(4);
const packed = new Uint32Array(bytes.buffer);

/** An HSL16 colour as linear RGBA bytes, in one number whose byte order is the machine's own. */
function pack(hsl: number): number {
  writeLinearRgb(hsl, linear, 0);
  for (let i = 0; i < 3; i++) bytes[i] = Math.round(linear[i]! * 255);
  bytes[3] = 255;
  return packed[0]!;
}

/** The loader reads these off the file; anything else is measured. */
function bounds(geometry: BufferGeometry): Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

/** Replaces the packed surface in a freshly loaded world model with the laid-out one. */
export function layOutWorld(root: Object3D): void {
  const placements = root.getObjectByName("placements") as Mesh | undefined;
  let surface: Mesh<BufferGeometry, MeshBasicMaterial> | undefined;
  root.traverse((o) => {
    if ((o as Mesh).geometry?.attributes._hsl) surface = o as Mesh<BufferGeometry, MeshBasicMaterial>;
  });
  if (!placements || !surface) throw new Error(UNREADABLE);
  surface.geometry = layOutObjects(surface.geometry, placements.geometry);
  // The loader leaves these off: the colours weren't there yet.
  surface.material.vertexColors = true;
  placements.removeFromParent();
}
