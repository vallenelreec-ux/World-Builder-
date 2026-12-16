import * as THREE from 'three';
import { HUMANOID_RIG_BONES, type CharacterRigKind } from './rigClassification';

/** Minimal structural shape needed to classify a clip's tracks (THREE.AnimationClip satisfies it). */
export interface ClipTrackSource {
  tracks: ReadonlyArray<{ name: string }>;
}

export interface SharedAnimationEntry {
  key: string;
  name: string;
  sourceGlbId: string;
  sourceGlbName: string;
  clip: THREE.AnimationClip;
}

/**
 * Collects unique node/bone names inside a loaded GLB scene for fast compatibility checks.
 */
export function collectSkeletonNodeNames(root: THREE.Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((obj) => {
    if (obj.name) {
      names.add(obj.name);
    }
  });
  return names;
}

/**
 * Extracts the target node name from a Three.js PropertyBinding track name
 * (e.g. "mixamorigHips.quaternion" -> "mixamorigHips").
 */
export function extractTrackTargetName(trackName: string): string {
  const dotIdx = trackName.indexOf('.');
  return dotIdx > 0 ? trackName.slice(0, dotIdx) : trackName;
}

export type ClipSkeletonKind = 'humanoid' | 'creature' | 'generic';

/** Bones that only appear in non-humanoid quadruped / dragon / creature rigs. */
const CREATURE_MARKER_BONES = [
  'LeftFrontUpLeg',
  'RightFrontUpLeg',
  'LeftHindUpLeg',
  'RightHindUpLeg',
  'Tail',
  'TailTip',
  'Jaw',
  'LeftWing',
  'RightWing',
] as const;

const MIN_HUMANOID_CLIP_BONES = 12;
const MIN_HUMANOID_TARGET_BONES = 18;

/**
 * Classifies which skeleton family an AnimationClip was authored for based on
 * its track targets. Humanoid clips target the 22 Mixamo library bones.
 */
export function classifyClipSkeleton(clip: ClipTrackSource): ClipSkeletonKind {
  const targets = new Set<string>();
  for (const track of clip.tracks) targets.add(extractTrackTargetName(track.name));
  let humanoid = 0;
  for (const bone of HUMANOID_RIG_BONES) {
    if (targets.has(bone)) humanoid += 1;
  }
  if (humanoid >= MIN_HUMANOID_CLIP_BONES) return 'humanoid';
  for (const bone of CREATURE_MARKER_BONES) {
    if (targets.has(bone)) return 'creature';
  }
  return 'generic';
}

/**
 * Checks whether an AnimationClip is compatible with a target skeleton by verifying
 * that a meaningful fraction of its track targets exist in the target scene.
 *
 * Skeleton-family hard gate: humanoid clips are never considered compatible with
 * animals, creature rigs or props — even when a few shared bone names (Hips/Spine/
 * Neck/Head) happen to exist on the animal rig. Creature clips are likewise never
 * offered on humanoid characters. Pass `targetRigKind` from `classifyRig()` for the
 * strictest check; the humanoid bone-count gate also protects callers that only
 * supply node names.
 */
export function isClipCompatibleWithSkeleton(
  targetNodeNames: ReadonlySet<string>,
  clip: ClipTrackSource,
  targetRigKind?: CharacterRigKind,
): boolean {
  if (clip.tracks.length === 0 || targetNodeNames.size === 0) return false;

  const clipKind = classifyClipSkeleton(clip);
  if (clipKind === 'humanoid') {
    if (targetRigKind && targetRigKind !== 'humanoid') return false;
    let humanoidBones = 0;
    for (const bone of HUMANOID_RIG_BONES) {
      if (targetNodeNames.has(bone)) humanoidBones += 1;
    }
    if (humanoidBones < MIN_HUMANOID_TARGET_BONES) return false;
  } else if (clipKind === 'creature' && targetRigKind && targetRigKind !== 'animal') {
    return false;
  }

  let matched = 0;
  for (const track of clip.tracks) {
    const nodeName = extractTrackTargetName(track.name);
    if (targetNodeNames.has(nodeName)) {
      matched += 1;
    }
  }
  return matched >= Math.max(2, Math.floor(clip.tracks.length * 0.25));
}
