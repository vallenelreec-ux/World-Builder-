export type AnimationCategory =
  | 'all'
  | 'locomotion'
  | 'combat'
  | 'magic'
  | 'reaction'
  | 'emote'
  | 'other';

export interface CategorizedAnimationClip {
  index: number;
  name: string;
  category: Exclude<AnimationCategory, 'all'>;
}

const LOCOMOTION_RE =
  /(idle|stand|walk|run|sprint|jog|trot|gallop|jump|fall|land|swim|fly|glide|climb|crouch|sneak|strafe|turn|dash|dodge|roll|slide|push|tread)/i;
const COMBAT_RE =
  /(attack|atk|slash|swing|strike|stab|punch|kick|bite|claw|shoot|aim|fire|reload|block|parry|guard|shield|combo|bash|throw|hook|sword|pistol)/i;
const MAGIC_RE = /(spell|cast|magic|channel|summon|heal|buff|aura|beam|projectile|wand|staff)/i;
const REACTION_RE = /(hit|hurt|damage|flinch|stagger|stun|knock|die|death|dead|ko|defeat|revive|get up)/i;
const EMOTE_RE =
  /(emote|dance|wave|cheer|clap|sit|sleep|eat|drink|roar|howl|taunt|talk|bow|stand up|driving|ride|phone|folded|rail|open|fix|harvest|plant|watering|chop|holding|lantern|torch|agree|shake|interact|pick up)/i;

export function categorizeAnimationName(name: string): Exclude<AnimationCategory, 'all'> {
  if (MAGIC_RE.test(name)) return 'magic';
  if (COMBAT_RE.test(name)) return 'combat';
  if (REACTION_RE.test(name)) return 'reaction';
  if (EMOTE_RE.test(name)) return 'emote';
  if (LOCOMOTION_RE.test(name)) return 'locomotion';
  return 'other';
}

export function buildCategorizedAnimationList(
  names: readonly string[],
): CategorizedAnimationClip[] {
  return names.map((name, index) => ({
    index,
    name,
    category: categorizeAnimationName(name),
  }));
}

export function filterCategorizedAnimations(
  items: readonly CategorizedAnimationClip[],
  query: string,
  category: AnimationCategory,
): CategorizedAnimationClip[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || item.category.includes(q);
  });
}

export function formatClipDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.00s';
  return `${seconds.toFixed(2)}s`;
}
