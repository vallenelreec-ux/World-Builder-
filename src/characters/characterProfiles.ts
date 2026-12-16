import type { CharacterRigKind } from './rigClassification';

export type CharacterRole = 'humanoid' | 'animal' | 'npc' | 'boss';

export type CharacterClipRole =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'attack'
  | 'spellcast'
  | 'hit'
  | 'die';

export const CHARACTER_CLIP_ROLES: ReadonlyArray<{ id: CharacterClipRole; label: string }> = [
  { id: 'idle', label: 'Idle' },
  { id: 'walk', label: 'Walk' },
  { id: 'run', label: 'Run' },
  { id: 'jump', label: 'Jump' },
  { id: 'attack', label: 'Attack' },
  { id: 'spellcast', label: 'Spellcast' },
  { id: 'hit', label: 'Hit' },
  { id: 'die', label: 'Die' },
];

export interface CharacterProfile {
  glbId: string;
  name: string;
  role: CharacterRole;
  /** Skeleton family from `classifyRig()`; missing on legacy profiles (treated as humanoid). */
  rigKind?: CharacterRigKind;
  colliderRadius: number;
  colliderHeight: number;
  defaultClipName?: string;
  clipMap: Partial<Record<CharacterClipRole, string>>;
  updatedAt: string;
}

const STORAGE_KEY = 'iwstudio-v9-character-profiles-v1';

const ROLE_PATTERNS: Record<CharacterClipRole, RegExp> = {
  idle: /^(idle|stand|breath)|(_idle|idle_)/i,
  walk: /\b(walk|trot|march)\b|walk/i,
  run: /\b(run|sprint|gallop|jog)\b|run/i,
  jump: /\b(jump|leap|hop)\b|jump/i,
  attack: /\b(attack|slash|strike|bite|claw|punch|swing)\b|attack/i,
  spellcast: /\b(spell|cast|magic|channel|heal)\b|spell|cast/i,
  hit: /\b(hit|hurt|damage|flinch|stagger)\b|hit|hurt/i,
  die: /\b(die|death|dead|defeat)\b|die|death/i,
};

export function autoSuggestClipMap(
  clipNames: readonly string[],
): Partial<Record<CharacterClipRole, string>> {
  const map: Partial<Record<CharacterClipRole, string>> = {};
  for (const { id } of CHARACTER_CLIP_ROLES) {
    const re = ROLE_PATTERNS[id];
    const match = clipNames.find((name) => re.test(name));
    if (match) {
      map[id] = match;
    }
  }
  return map;
}

export function loadCharacterProfiles(): Record<string, CharacterProfile> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CharacterProfile>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getCharacterProfile(glbId: string | null | undefined): CharacterProfile | null {
  if (!glbId) return null;
  const all = loadCharacterProfiles();
  return all[glbId] ?? null;
}

export function createDefaultCharacterProfile(
  glbId: string,
  name: string,
  clipNames: readonly string[],
  bounds?: { width?: number; height?: number; depth?: number },
  rigKind: CharacterRigKind = 'humanoid',
): CharacterProfile {
  const clipMap = autoSuggestClipMap(clipNames);
  const h = Math.max(0.6, Math.min(8, Number((bounds?.height ?? 1.8).toFixed(2))));
  const r = Math.max(0.2, Math.min(3, Number((Math.max(bounds?.width ?? 0.8, bounds?.depth ?? 0.8) * 0.45).toFixed(2))));
  return {
    glbId,
    name,
    role: rigKind === 'animal' ? 'animal' : 'humanoid',
    rigKind,
    colliderRadius: r,
    colliderHeight: h,
    defaultClipName: clipMap.idle ?? clipNames[0],
    clipMap,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Drops profile clip bindings that are not allowed on the rig (e.g. a legacy
 * humanoid mapping stored on an animal GLB). Used by Studio load and runtime export.
 */
export function sanitizeProfileForRig(
  profile: CharacterProfile,
  rigKind: CharacterRigKind,
  isClipAllowed: (clipName: string) => boolean,
): CharacterProfile {
  const clipMap: Partial<Record<CharacterClipRole, string>> = {};
  for (const { id } of CHARACTER_CLIP_ROLES) {
    const name = profile.clipMap[id];
    if (name && isClipAllowed(name)) clipMap[id] = name;
  }
  const defaultClipName =
    profile.defaultClipName && isClipAllowed(profile.defaultClipName)
      ? profile.defaultClipName
      : (clipMap.idle ?? clipMap.walk ?? undefined);
  return {
    ...profile,
    rigKind,
    clipMap,
    defaultClipName,
  };
}

export function saveCharacterProfile(profile: CharacterProfile): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const all = loadCharacterProfiles();
    all[profile.glbId] = {
      ...profile,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}
