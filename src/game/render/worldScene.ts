import type { BufferGeometry, Group, Mesh, MeshBasicMaterial, Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { layOutWorld } from "./worldObjects";

/**
 * The baked Varrock West Bank region. Lighting is baked into vertex colours
 * by the client's own lighting model, so every surface is unlit.
 */

export interface LoadedWorld {
  root: Object3D;
  dispose(): void;
}

function isMesh(object: Object3D): object is Mesh {
  return (object as Mesh).isMesh === true;
}

/** index.html preloads the same URL; scripts/assets.ts checks both against the asset lock. */
const WORLD_URL = `${import.meta.env.BASE_URL}game/world/varrock-west-bank-objects.glb`;

/** The model as the engine and the dev pages draw it. */
export async function loadWorld(onProgress?: (fraction: number) => void): Promise<LoadedWorld> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const laidOut = ({ scene }: { scene: Group }) => {
    layOutWorld(scene);
    return scene;
  };
  const root = await loader
    .loadAsync(WORLD_URL, (event) => {
      if (onProgress && event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    })
    .then(laidOut)
    // Once more past the HTTP cache, in case that is where the bad copy came from: it keeps a 404 for an hour.
    .catch(async () => laidOut(await loader.parseAsync(await (await fetch(WORLD_URL, { cache: "reload" })).arrayBuffer(), "")));
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<MeshBasicMaterial>();

  root.traverse((object) => {
    if (!isMesh(object)) return;
    object.matrixAutoUpdate = false;
    object.updateMatrix();
    geometries.add(object.geometry);
    materials.add(object.material as MeshBasicMaterial);
  });
  root.updateMatrixWorld(true);

  return {
    root,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) {
        m.map?.dispose();
        m.dispose();
      }
    },
  };
}
