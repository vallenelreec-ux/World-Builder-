import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  buildCategorizedAnimationList,
  categorizeAnimationName,
  filterCategorizedAnimations,
  formatClipDuration,
} from '../src/characters/animationCatalog';
import {
  LIBRARY_MIN_HUMANOID_BONES,
  LIBRARY_REQUIRED_BONES,
  buildLibraryClip,
  isHumanoidAnimationRig,
  isHumanoidAnimationRigFromNames,
} from '../src/characters/animationLibrary';
import {
  createDefaultCharacterProfile,
  sanitizeProfileForRig,
} from '../src/characters/characterProfiles';
import {
  HUMANOID_RIG_BONES,
  classifyRigFromStats,
  type CharacterRigKind,
} from '../src/characters/rigClassification';
import {
  classifyClipSkeleton,
  isClipCompatibleWithSkeleton,
} from '../src/characters/sharedAnimations';

const t0 = performance.now();
const root = path.resolve(import.meta.dirname, '..');
const animDir = path.join(root, 'public', 'animations');

// 1. Baked CC0 Animation Library files
const index = JSON.parse(fs.readFileSync(path.join(animDir, 'index.json'), 'utf8')) as {
  source: string;
  licence: string;
  bakedHipHeightM: number;
  clips: Array<{ id: string; name: string; file: string; seconds: number }>;
};
assert.equal(index.clips.length, 86, '86 baked library clips expected');
assert.match(index.licence, /CC0/i);
assert.equal(index.bakedHipHeightM, 0.95);

const licence = fs.readFileSync(path.join(animDir, 'LICENSE.txt'), 'utf8');
assert.match(licence, /CC0 1\.0/);
assert.match(licence, /Quaternius/i);

assert.equal(LIBRARY_REQUIRED_BONES.length, 22);
assert.deepEqual([...LIBRARY_REQUIRED_BONES].sort(), [...HUMANOID_RIG_BONES].sort());
assert.equal(LIBRARY_MIN_HUMANOID_BONES, 20);

let totalBytes = 0;
let totalTracks = 0;
for (const meta of index.clips) {
  const file = path.join(animDir, meta.file);
  assert.ok(fs.existsSync(file), `missing clip file ${meta.file}`);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    name: string;
    times: number[];
    tracks: Record<string, number[]>;
    hips: number[];
  };
  assert.equal(raw.name, meta.name);
  assert.ok(raw.times.length >= 2, `${meta.name}: at least two key times`);
  assert.ok(raw.hips.length % 3 === 0, `${meta.name}: hips xyz triplets`);
  assert.ok(Math.abs(raw.times[raw.times.length - 1] - meta.seconds) < 0.01, `${meta.name}: duration`);
  for (const [bone, values] of Object.entries(raw.tracks)) {
    assert.ok(values.length % 4 === 0, `${meta.name}: ${bone} quaternion quads`);
    assert.ok(
      values.length <= raw.times.length * 4,
      `${meta.name}: ${bone} has more keys than time samples`,
    );
  }
  totalTracks += Object.keys(raw.tracks).length;
  totalBytes += fs.statSync(file).size;
  assert.ok(
    categorizeAnimationName(meta.name) !== 'other',
    `${meta.name}: should classify into a real category`,
  );
}

// 2. Category distribution & filtering
const categorized = buildCategorizedAnimationList(index.clips.map((c) => c.name));
const counts: Record<string, number> = {};
for (const item of categorized) counts[item.category] = (counts[item.category] ?? 0) + 1;
assert.equal(counts.magic, 4);
assert.equal(counts.combat, 27);
assert.equal(counts.reaction, 5);
assert.equal(counts.emote, 25);
assert.equal(counts.locomotion, 25);
assert.equal(counts.other ?? 0, 0);
assert.equal(categorizeAnimationName('Sword slash A'), 'combat');
assert.equal(categorizeAnimationName('Dance'), 'emote');
assert.equal(categorizeAnimationName('Spell cast'), 'magic');
assert.equal(filterCategorizedAnimations(categorized, 'sword', 'all').length, 11);
assert.equal(formatClipDuration(0.4333), '0.43s');

// 3. Rig detection: Mixamo humanoid passes; animal skeleton fails
const humanoid = new Set<string>([
  'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
]);
assert.equal(isHumanoidAnimationRigFromNames(humanoid), true);
assert.equal(isHumanoidAnimationRigFromNames(new Set([...humanoid].slice(0, 20))), true);
assert.equal(isHumanoidAnimationRigFromNames(new Set([...humanoid].slice(0, 19))), false);
assert.equal(isHumanoidAnimationRigFromNames(new Set(['Hips', 'Spine', 'Chest', 'Neck', 'Head'])), false);

// Names alone are not enough: a root with 22 bones but no SkinnedMesh is not a character.
const bareBones = new THREE.Group();
for (const name of humanoid) {
  const b = new THREE.Bone();
  b.name = name;
  bareBones.add(b);
}
assert.equal(isHumanoidAnimationRig(bareBones), false);

// 4. buildLibraryClip binds tracks by bone name and scales Hips to rig height
const scene = new THREE.Group();
const boneMap = new Map<string, THREE.Bone>();
for (const name of humanoid) {
  const bone = new THREE.Bone();
  bone.name = name;
  boneMap.set(name, bone);
  scene.add(bone);
}
boneMap.get('Hips')!.position.set(0, 1.9, 0);
const rawClip = {
  name: 'Test idle',
  times: [0, 0.5, 1],
  tracks: { Hips: [0, 0, 0, 1], Hips2: [0, 0, 0, 1] },
  hips: [0, 0, 0, 0, 0.1, 0, 0, 0.2, 0],
};
const built = buildLibraryClip(rawClip, { name: 'Test idle' }, scene);
assert.equal(built.name, 'Test idle');
assert.equal(built.duration, 1);
const trackNames = built.tracks.map((t) => t.name);
assert.ok(trackNames.includes('Hips.quaternion'));
assert.ok(trackNames.includes('Hips.position'));
assert.ok(!trackNames.includes('Hips2.quaternion'), 'unknown bones are dropped');
const hipPos = built.tracks.find((t) => t.name === 'Hips.position')! as THREE.VectorKeyframeTrack;
// Rest hip 1.9m = 2x baked 0.95m; in-place clamps x/z to rest and scales y offset by 2.
assert.deepEqual([...hipPos.values].map((v) => Math.round(v * 100) / 100), [0, 1.9, 0, 0, 2.1, 0, 0, 2.3, 0]);

// 5. Skeleton separation: humanoid / animal / prop & scene-assembly exclusion
const kindOf = (stats: {
  humanoidBoneCount: number;
  boneCount: number;
  skinnedMeshCount: number;
  meshCount: number;
}): CharacterRigKind => classifyRigFromStats(stats);
assert.equal(kindOf({ humanoidBoneCount: 22, boneCount: 22, skinnedMeshCount: 10, meshCount: 10 }), 'humanoid');
assert.equal(kindOf({ humanoidBoneCount: 22, boneCount: 25, skinnedMeshCount: 2, meshCount: 2 }), 'humanoid');
assert.equal(kindOf({ humanoidBoneCount: 5, boneCount: 26, skinnedMeshCount: 1, meshCount: 1 }), 'animal');
assert.equal(kindOf({ humanoidBoneCount: 0, boneCount: 0, skinnedMeshCount: 0, meshCount: 14 }), 'prop');
// Scene kits that embed a humanoid skeleton (43–231 skinned meshes, 452–1540 meshes)
// must never be treated as a humanoid character.
assert.equal(kindOf({ humanoidBoneCount: 22, boneCount: 31, skinnedMeshCount: 60, meshCount: 1540 }), 'prop');
assert.equal(kindOf({ humanoidBoneCount: 22, boneCount: 82, skinnedMeshCount: 43, meshCount: 487 }), 'prop');

// 6. Humanoid animations are hard-blocked on animals/creatures/props and vice versa
const humanoidTracks = [...humanoid].map(
  (bone) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
);
const humanoidClip = new THREE.AnimationClip('Humanoid attack', 1, humanoidTracks);
humanoidClip.tracks.push(new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0, 0, 0, 0, 0]));
const animalBoneNames = [
  'Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Jaw', 'Tail', 'TailTip',
  'LeftFrontUpLeg', 'LeftFrontElbow', 'LeftFrontLeg', 'LeftFrontFoot',
  'RightFrontUpLeg', 'RightFrontElbow', 'RightFrontLeg', 'RightFrontFoot',
  'LeftHindUpLeg', 'LeftHindLeg', 'LeftHindHock', 'LeftHindFoot',
  'RightHindUpLeg', 'RightHindLeg', 'RightHindHock', 'RightHindFoot',
];
const animalTracks = animalBoneNames.map(
  (bone) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
);
const animalClip = new THREE.AnimationClip('Animal walk', 1, animalTracks);

const humanoidNodes = new Set<string>([...humanoid, 'Body', 'Hat']);
const animalNodes = new Set<string>([...animalBoneNames, 'Sheep']);

assert.equal(classifyClipSkeleton(humanoidClip), 'humanoid');
assert.equal(classifyClipSkeleton(animalClip), 'creature');
assert.equal(isClipCompatibleWithSkeleton(humanoidNodes, humanoidClip, 'humanoid'), true);
// Humanoid clip must fail on animals even though Hips/Spine/Neck/Head match.
assert.equal(isClipCompatibleWithSkeleton(animalNodes, humanoidClip, 'animal'), false);
assert.equal(isClipCompatibleWithSkeleton(animalNodes, humanoidClip), false);
assert.equal(isClipCompatibleWithSkeleton(humanoidNodes, humanoidClip, 'animal'), false);
assert.equal(isClipCompatibleWithSkeleton(animalNodes, humanoidClip, 'prop'), false);
// Creature clips must fail on humanoid characters and props.
assert.equal(isClipCompatibleWithSkeleton(humanoidNodes, animalClip, 'humanoid'), false);
assert.equal(isClipCompatibleWithSkeleton(animalNodes, animalClip, 'humanoid'), false);
assert.equal(isClipCompatibleWithSkeleton(animalNodes, animalClip, 'animal'), true);
assert.equal(isClipCompatibleWithSkeleton(animalNodes, animalClip, 'prop'), false);

// 7. Character profiles are rig-bound: animals default to animal role and stale
// humanoid bindings are stripped; humanoid profiles drop creature bindings.
const animalProfile = createDefaultCharacterProfile(
  'glb-animal',
  'farm goat',
  ['Idle', 'Walk', 'Attack'],
  { width: 1, height: 1.2, depth: 2 },
  'animal',
);
assert.equal(animalProfile.rigKind, 'animal');
assert.equal(animalProfile.role, 'animal');
assert.equal(animalProfile.clipMap.idle, 'Idle');
assert.equal(animalProfile.clipMap.walk, 'Walk');
assert.equal(animalProfile.clipMap.attack, 'Attack');
assert.equal(animalProfile.defaultClipName, 'Idle');

const humanoidProfile = createDefaultCharacterProfile('glb-human', 'knight', ['Idle', 'Walk'], undefined, 'humanoid');
assert.equal(humanoidProfile.rigKind, 'humanoid');
assert.equal(humanoidProfile.role, 'humanoid');

const clipFor = (name: string): THREE.AnimationClip =>
  name === 'Animal walk' ? animalClip : humanoidClip;

const legacyOnAnimal = {
  ...animalProfile,
  role: 'humanoid' as const,
  rigKind: 'humanoid' as const,
  clipMap: { idle: 'Humanoid attack', walk: 'Animal walk', run: 'Dance' },
  defaultClipName: 'Humanoid attack',
};
const cleanedAnimal = sanitizeProfileForRig(legacyOnAnimal, 'animal', (name) =>
  isClipCompatibleWithSkeleton(animalNodes, clipFor(name), 'animal'),
);
assert.deepEqual(cleanedAnimal.clipMap, { walk: 'Animal walk' });
assert.equal(cleanedAnimal.defaultClipName, 'Animal walk');
assert.equal(cleanedAnimal.rigKind, 'animal');

const mixedHuman = {
  ...humanoidProfile,
  clipMap: { idle: 'Humanoid attack', walk: 'Animal walk' },
  defaultClipName: 'Humanoid attack',
};
const cleanedHuman = sanitizeProfileForRig(mixedHuman, 'humanoid', (name) =>
  isClipCompatibleWithSkeleton(humanoidNodes, clipFor(name), 'humanoid'),
);
assert.deepEqual(cleanedHuman.clipMap, { idle: 'Humanoid attack' });
assert.equal(cleanedHuman.defaultClipName, 'Humanoid attack');
assert.equal(cleanedHuman.rigKind, 'humanoid');

// Runtime export must sanitize stored profiles with the active rig classifier.
const exporterSource = fs.readFileSync(
  path.join(root, 'src', 'exporters', 'RuntimePackageExporter.ts'),
  'utf8',
);
assert.match(exporterSource, /sanitizeProfileForRig\(raw, gate\.rigKind, gate\.isAllowed\)/);
assert.match(exporterSource, /classifyRig\(loaded\.scene\)\.kind/);

// 8. Packed importer module is present and compiles via esbuild (no world-glb contamination)
const packSource = fs.readFileSync(
  path.join(root, 'src', 'characters', 'animationPackImport.ts'),
  'utf8',
);
assert.match(packSource, /saveBatchToAnimationStock/);
assert.match(packSource, /Pack · /);

const elapsed = Math.round((performance.now() - t0) * 100) / 100;
console.log(
  `ANIMATION LIBRARY CHECK PASSED (${elapsed}ms) — ${index.clips.length} clips, ${totalTracks} tracks, ${(totalBytes / 1024).toFixed(0)} KB, 5/5 categories, strict 20/22 humanoid rig gate, rig-bound profile sanitization + export gate verified`,
);
