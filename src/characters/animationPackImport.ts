import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { saveBatchToAnimationStock } from './animationStockStorage';

export interface AnimationPackImportResult {
  packName: string;
  clipsFound: number;
  clipsSaved: number;
  error?: string;
}

function createPackLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

function disposeGltfScene(gltf: GLTF): void {
  const scene = gltf.scene;
  if (!scene) return;
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const rec = mat as unknown as Record<string, unknown>;
      for (const value of Object.values(rec)) {
        if (value && (value as THREE.Texture).isTexture) {
          (value as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    }
  });
}

/**
 * Imports animation clips from a self-contained .GLB pack (mesh is discarded).
 * Clips are persisted into Animation Stockbase with a "Pack · <file>" source label.
 * Playback still requires the active character skeleton to match the clip tracks
 * (checked by isClipCompatibleWithSkeleton when clips are listed).
 */
export async function importAnimationPackFile(file: File): Promise<AnimationPackImportResult> {
  const packName = file.name.replace(/\.(glb|gltf)$/i, '');
  try {
    const buffer = await file.arrayBuffer();
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      createPackLoader().parse(
        buffer,
        '',
        (result) => resolve(result),
        (err) => reject(err instanceof Error ? err : new Error(String(err))),
      );
    });
    const clips = (gltf.animations ?? []).filter((clip) => clip && clip.tracks.length > 0);
    disposeGltfScene(gltf);
    if (clips.length === 0) {
      return { packName, clipsFound: 0, clipsSaved: 0, error: 'No animation clips found in this GLB.' };
    }
    const clipsSaved = await saveBatchToAnimationStock(clips, `Pack · ${packName}`);
    return { packName, clipsFound: clips.length, clipsSaved };
  } catch (err) {
    return {
      packName,
      clipsFound: 0,
      clipsSaved: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
