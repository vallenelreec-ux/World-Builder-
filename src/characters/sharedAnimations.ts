import * as THREE from 'three';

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

/**
 * Checks whether an AnimationClip is compatible with a target skeleton by verifying
 * that a meaningful fraction of its track targets exist in the target scene.
 */
export function isClipCompatibleWithSkeleton(
  targetNodeNames: ReadonlySet<string>,
  clip: THREE.AnimationClip,
): boolean {
  if (clip.tracks.length === 0 || targetNodeNames.size === 0) return false;
  let matched = 0;
  for (const track of clip.tracks) {
    const nodeName = extractTrackTargetName(track.name);
    if (targetNodeNames.has(nodeName)) {
      matched += 1;
    }
  }
  return matched >= Math.max(2, Math.floor(clip.tracks.length * 0.25));
}
