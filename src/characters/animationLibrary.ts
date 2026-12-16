import * as THREE from 'three';
import { categorizeAnimationName, type AnimationCategory } from './animationCatalog';
import { HUMANOID_RIG_BONES, classifyRig } from './rigClassification';

export interface AnimationLibraryClipMeta {
  id: string;
  name: string;
  file: string;
  seconds: number;
  category: Exclude<AnimationCategory, 'all'>;
}

interface AnimationLibraryIndexRaw {
  source: string;
  licence: string;
  bakedHipHeightM: number;
  clips: Array<{ id: string; name: string; file: string; seconds: number }>;
}

export interface RawLibraryClip {
  name: string;
  licence?: string;
  times: number[];
  tracks: Record<string, number[]>;
  hips: number[];
  cc0?: boolean;
}

/**
 * The built-in humanoid library requires a full Mixamo-named skeleton (same 22
 * bones baked into public/animations/*.json). Partial rigs (animals, props,
 * scene kits) are rejected by the same classifier used across the Studio.
 */
export const LIBRARY_REQUIRED_BONES = HUMANOID_RIG_BONES;
export const LIBRARY_MIN_HUMANOID_BONES = 20;

/** Hip height the library clips were baked at, in metres. */
const BAKED_HIP_HEIGHT_M = 0.95;

function libraryUrl(file: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  return `${base}animations/${file}`;
}

export function collectBoneNames(root: THREE.Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && obj.name) names.add(obj.name);
  });
  if (names.size === 0) {
    root.traverse((obj) => {
      if (obj.name) names.add(obj.name);
    });
  }
  return names;
}

export function isHumanoidAnimationRig(root: THREE.Object3D): boolean {
  // Skeleton-joint based classification: excludes scene kits that embed a humanoid rig.
  return classifyRig(root).kind === 'humanoid';
}

export function isHumanoidAnimationRigFromNames(names: ReadonlySet<string>): boolean {
  let count = 0;
  for (const bone of LIBRARY_REQUIRED_BONES) {
    if (names.has(bone)) count += 1;
  }
  return count >= LIBRARY_MIN_HUMANOID_BONES;
}

let indexPromise: Promise<AnimationLibraryClipMeta[]> | null = null;

export function loadAnimationLibraryIndex(): Promise<AnimationLibraryClipMeta[]> {
  if (!indexPromise) {
    indexPromise = fetch(libraryUrl('index.json'))
      .then((res) => {
        if (!res.ok) throw new Error(`Animation library index HTTP ${res.status}`);
        return res.json() as Promise<AnimationLibraryIndexRaw>;
      })
      .then((index) =>
        index.clips.map((clip) => ({
          id: clip.id,
          name: clip.name,
          file: clip.file,
          seconds: clip.seconds,
          category: categorizeAnimationName(clip.name),
        })),
      )
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

const rawClipCache = new Map<string, Promise<RawLibraryClip>>();

function loadRawLibraryClip(meta: AnimationLibraryClipMeta): Promise<RawLibraryClip> {
  let pending = rawClipCache.get(meta.id);
  if (!pending) {
    pending = fetch(libraryUrl(meta.file))
      .then((res) => {
        if (!res.ok) throw new Error(`Animation clip "${meta.name}" HTTP ${res.status}`);
        return res.json() as Promise<RawLibraryClip>;
      })
      .catch((err) => {
        rawClipCache.delete(meta.id);
        throw err;
      });
    rawClipCache.set(meta.id, pending);
  }
  return pending;
}

/**
 * Converts a baked library clip into a THREE.AnimationClip bound to the supplied
 * character scene. Tracks are keyed by bone name (not uuid) so the clip stays valid
 * across skeleton clones and can be persisted to Animation Stockbase.
 */
export function buildLibraryClip(
  raw: RawLibraryClip,
  meta: Pick<AnimationLibraryClipMeta, 'name'>,
  characterRoot: THREE.Object3D,
  options?: { inPlace?: boolean },
): THREE.AnimationClip {
  const inPlace = options?.inPlace ?? true;
  const bones = new Map<string, THREE.Object3D>();
  characterRoot.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && obj.name && !bones.has(obj.name)) bones.set(obj.name, obj);
  });
  if (bones.size === 0) {
    characterRoot.traverse((obj) => {
      if (obj.name && !bones.has(obj.name)) bones.set(obj.name, obj);
    });
  }

  const times = raw.times.slice();
  const tracks: THREE.KeyframeTrack[] = [];

  for (const [boneName, values] of Object.entries(raw.tracks)) {
    if (!bones.has(boneName) || values.length === 0) continue;
    tracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${boneName}.quaternion`,
        times.slice(),
        Float32Array.from(values),
      ),
    );
  }

  const hips = bones.get('Hips');
  if (hips && raw.hips.length > 0) {
    const rest = hips.position.clone();
    const ratio = (rest.y || BAKED_HIP_HEIGHT_M) / BAKED_HIP_HEIGHT_M;
    const pos = new Float32Array(raw.hips.length);
    for (let i = 0; i < raw.hips.length; i += 3) {
      pos[i] = rest.x + (inPlace ? 0 : raw.hips[i] * ratio);
      pos[i + 1] = rest.y + raw.hips[i + 1] * ratio;
      pos[i + 2] = rest.z + (inPlace ? 0 : raw.hips[i + 2] * ratio);
    }
    tracks.push(new THREE.VectorKeyframeTrack('Hips.position', times.slice(), pos));
  }

  const duration = times.length > 0 ? times[times.length - 1] : -1;
  return new THREE.AnimationClip(meta.name, duration, tracks);
}

export async function loadLibraryAnimationClip(
  meta: AnimationLibraryClipMeta,
  characterRoot: THREE.Object3D,
  options?: { inPlace?: boolean },
): Promise<THREE.AnimationClip> {
  const raw = await loadRawLibraryClip(meta);
  return buildLibraryClip(raw, meta, characterRoot, options);
}
