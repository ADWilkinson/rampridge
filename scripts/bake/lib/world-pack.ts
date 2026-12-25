/**
 * Packs the world's untextured surface: each distinct object once, around its
 * own origin, and a list of where every copy stands. Varrock repeats itself (a
 * third of the triangles are the same object placed again), and meshopt and
 * brotli can't see that once the copies are laid out. The game lays them out
 * again as it loads (src/game/render/worldObjects.ts). Pure (no cache or
 * package imports), so it is tested without either.
 */

/** Vertex steps per RS unit: whole units, the 0.75 floor decoration lift and the priority nudges (eighths) all fit. */
export const STEPS_PER_UNIT = 8;

/** One object as the client places it, in whole and part RS units of the model's frame (y up, north = -z). */
export interface SurfaceObject {
  /** The south-west corner of its tile. Copies match when they are the same around this point. */
  x: number;
  z: number;
  /** Nine numbers a face: its corners' x, y, z. */
  pos: number[];
  /** Three HSL16 colours a face. */
  hsl: number[];
}

export interface PackedSurface {
  /** x, y, z per vertex, in steps from the object's origin. */
  position: Int16Array<ArrayBuffer>;
  /** HSL16 per vertex. */
  hsl: Uint16Array<ArrayBuffer>;
  /** Vertex indices; an object's faces and vertices follow the previous object's. */
  index: Uint32Array<ArrayBuffer>;
  /** x, y, z of the origin per placement, in steps. */
  placement: Int16Array<ArrayBuffer>;
  /** Object number and its face count per placement. Objects are numbered in order of first use. */
  object: Uint16Array<ArrayBuffer>;
  /** How many different objects there are. */
  distinct: number;
}

/**
 * Renumbers a mesh for size: rewrites `index` in place and returns the new
 * number of each vertex and how many are left (meshoptimizer's reorderMesh).
 */
export type Reorder = (index: Uint32Array) => [remap: Uint32Array, vertices: number];

/** A coordinate in steps; only the nudged ones fall between two. Throws past 16 bits, which would wrap and fling a face across the map. */
export function toSteps(units: number): number {
  const steps = Math.round(units * STEPS_PER_UNIT);
  if (!(steps >= -32768 && steps <= 32767)) throw new Error(`position ${units} does not fit 16 bits`);
  return steps;
}

export function packSurface(objects: readonly SurfaceObject[], reorder: Reorder): PackedSurface {
  const position: number[] = [];
  const hsl: number[] = [];
  const index: number[] = [];
  const placement: number[] = [];
  const object: number[] = [];
  const known = new Map<string, number>();

  for (const o of objects) {
    const faces = o.pos.length / 9;
    if (faces === 0) continue;
    // Measured from its lowest whole unit, so a copy on higher ground is still a copy.
    let y = Infinity;
    for (let i = 1; i < o.pos.length; i += 3) y = Math.min(y, Math.floor(o.pos[i]! + 1e-6));
    const origin = [toSteps(o.x), toSteps(y), toSteps(o.z)] as const;

    const vertices: [x: number, y: number, z: number, hsl: number][] = [];
    const numbers = new Map<string, number>();
    const corners = new Uint32Array(faces * 3);
    for (let c = 0; c < corners.length; c++) {
      const v: (typeof vertices)[number] = [
        toSteps(o.pos[c * 3]!) - origin[0],
        toSteps(o.pos[c * 3 + 1]!) - origin[1],
        toSteps(o.pos[c * 3 + 2]!) - origin[2],
        o.hsl[c]! & 0xffff,
      ];
      const key = v.join();
      let n = numbers.get(key);
      if (n === undefined) {
        n = vertices.push(v) - 1;
        numbers.set(key, n);
      }
      corners[c] = n;
    }

    const shape = `${vertices.join(";")}/${corners.join()}`;
    let number = known.get(shape);
    if (number === undefined) {
      number = known.size;
      known.set(shape, number);
      const base = hsl.length;
      const [remap, count] = reorder(corners);
      const ordered = new Array<(typeof vertices)[number]>(count);
      vertices.forEach((v, i) => {
        ordered[remap[i]!] = v;
      });
      for (const [x, y, z, colour] of ordered) {
        position.push(x, y, z);
        hsl.push(colour);
      }
      for (const n of corners) index.push(base + n);
    }
    placement.push(...origin);
    if (faces > 0xffff) throw new Error(`an object has ${faces} faces, more than 16 bits hold`);
    object.push(number, faces);
  }
  return {
    position: new Int16Array(position),
    hsl: new Uint16Array(hsl),
    index: new Uint32Array(index),
    placement: new Int16Array(placement),
    object: new Uint16Array(object),
    distinct: known.size,
  };
}
