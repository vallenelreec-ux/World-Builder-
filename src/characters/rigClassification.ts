import * as THREE from 'three';

/**
 * The 22 Mixamo-named bones targeted by the built-in humanoid Animation Library.
 * (Same set baked into public/animations/*.json.)
 */
export const HUMANOID_RIG_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
] as const;

export type CharacterRigKind = 'humanoid' | 'animal' | 'prop';

export interface CharacterRigInfo {
  /** Skeleton-based class used to separate GLBs and gate animations. */
  kind: CharacterRigKind;
  /** Number of HUMANOID_RIG_BONES present in the GLB's skeletons (0..22). */
  humanoidBoneCount: number;
  /** Total unique bone / joint names across skeletons. */
  boneCount: number;
  /** Number of skinned meshes (a scene assembly has dozens or hundreds). */
  skinnedMeshCount: number;
  /** Total meshes in the asset. */
  meshCount: number;
}

export interface RigStatsForClassification {
  humanoidBoneCount: number;
  boneCount: number;
  skinnedMeshCount: number;
  meshCount: number;
}

// Measured on the project's real GLB library: humanoid characters have 2–15
// skinned meshes and 2–16 total meshes, while scene kits that merely embed a
// humanoid skeleton have 43–231 skinned meshes and 452–1540 meshes.
const MAX_CHARACTER_SKINNED_MESHES = 32;
const MAX_CHARACTER_MESHES = 100;
const MIN_HUMANOID_BONES = 20;
const MIN_ANIMAL_BONES = 4;

/** Pure classification helper (also used by the verification test). */
export function classifyRigFromStats(stats: RigStatsForClassification): CharacterRigKind {
  const isSceneAssembly =
    stats.skinnedMeshCount > MAX_CHARACTER_SKINNED_MESHES || stats.meshCount > MAX_CHARACTER_MESHES;
  if (isSceneAssembly) return 'prop';
  if (stats.skinnedMeshCount > 0 && stats.humanoidBoneCount >= MIN_HUMANOID_BONES) return 'humanoid';
  if (stats.skinnedMeshCount > 0 && stats.boneCount >= MIN_ANIMAL_BONES) return 'animal';
  return 'prop';
}

/**
 * Classifies a loaded GLB scene from its actual skeleton joints:
 * - `humanoid`: a character asset with a full Mixamo-named humanoid skeleton
 *   (the built-in humanoid Animation Library can play on it).
 * - `animal`: a single non-humanoid skinned creature rig (quadrupeds, birds,
 *   dragons, custom golem skeleton); its own clips work, humanoid clips are blocked.
 * - `prop`: static meshes, props, particles and multi-prop scene kits.
 */
export function classifyRig(root: THREE.Object3D): CharacterRigInfo {
  const boneNames = new Set<string>();
  let meshCount = 0;
  let skinnedMeshCount = 0;

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshCount += 1;
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      skinnedMeshCount += 1;
      const bones = skinned.skeleton?.bones;
      if (bones) {
        for (const bone of bones) {
          if (bone?.name) boneNames.add(bone.name);
        }
      }
    }
  });

  if (boneNames.size === 0) {
    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone && obj.name) boneNames.add(obj.name);
    });
  }

  let humanoidBoneCount = 0;
  for (const bone of HUMANOID_RIG_BONES) {
    if (boneNames.has(bone)) humanoidBoneCount += 1;
  }

  const stats: RigStatsForClassification = {
    humanoidBoneCount,
    boneCount: boneNames.size,
    skinnedMeshCount,
    meshCount,
  };
  return { kind: classifyRigFromStats(stats), ...stats };
}

export const RIG_KIND_LABELS: Record<CharacterRigKind, string> = {
  humanoid: 'Humanoid',
  animal: 'Animals & creatures',
  prop: 'Props & scenes',
};

export const RIG_KIND_ORDER: readonly CharacterRigKind[] = ['humanoid', 'animal', 'prop'];
