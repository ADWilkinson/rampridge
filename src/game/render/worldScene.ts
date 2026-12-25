import type { BufferGeometry, Mesh, MeshBasicMaterial, Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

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

export async function loadWorld(url: string, onProgress?: (fraction: number) => void): Promise<LoadedWorld> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url, (event) => {
    if (onProgress && event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
  });
  const root = gltf.scene;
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
