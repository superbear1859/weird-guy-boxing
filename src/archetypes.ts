import { BOT_ROSTER } from './roster';
import type { BotId, BotStats, GameMode } from './types';

export type BotArchetypeId = 'crusher' | 'blitzer' | 'sniper' | 'wall' | 'acrobat' | 'boss';

export interface BotArchetypeMeta {
  id: BotArchetypeId;
  name: string;
  shortName: string;
  emoji: string;
  perkName: string;
  targetStyle: 'slugger' | 'rushdown' | 'sniper' | 'turtle' | 'counter' | null;
  summary: string;
  tradeoff: string;
}

export const ARCHETYPE_META: Record<BotArchetypeId, BotArchetypeMeta> = {
  crusher: {
    id: 'crusher',
    name: 'Heavy Crusher',
    shortName: 'Crusher',
    emoji: '🔨',
    perkName: 'Titan Smash',
    targetStyle: 'slugger',
    summary:
      'Blistering Uppercuts & Hammers (+25% dmg, -25% windup/recover), 60% Heavy-Windup Armor mitigation (+10 PSI momentum, shrugs off Jabs, Hooks & Sweeps), Guard Shatter (1.0x Hammer crack & -18 PSI), cheap 3-PSI Feints, and fast Undodgeable Crusher Smash Lock-Ons.',
    tradeoff: 'Heavy iron fists: slower, lighter Jabs/Hooks (+18% windup/recover), sluggish Dodge recovery, and no 3-Hit Jab Flurry.',
  },
  blitzer: {
    id: 'blitzer',
    name: 'Mix-Up Blitzer',
    shortName: 'Blitzer',
    emoji: '⚡',
    perkName: 'Mix-Up Surge',
    targetStyle: 'sniper',
    summary:
      'Snappy, stronger Body Hooks & Hydro-Sweeps (-15% windup/recover, +10% dmg), +20% Mix-Up Surge & -6 PSI on any fresh varied move (turns OFF if you mash/overheat!), +8 Hook PSI drain, 10-PSI Drain Sweeps, and Sweep DODGE CATCH triggers Lock-On Flurry!',
    tradeoff: 'Strict 3-swing Overheat (mashing disables Mix-Up Surge!), slower Heavies, and no Dodge/Parry Flurry.',
  },
  sniper: {
    id: 'sniper',
    name: 'Sharp Sniper',
    shortName: 'Sniper',
    emoji: '🎯',
    perkName: 'Precision Optics',
    targetStyle: 'sniper',
    summary:
      'Lightning Piston Cross interrupts (+34% dmg, +12 PSI, fast -100ms follow-up & Lock-On Flurry!), +5 Hook PSI drain, plus 2-PSI instant Feints.',
    tradeoff: 'Deliberate rhythm: slower Jab recovery (+18%), weaker raw non-interrupt Crosses, and earns Flurries only from clean Interrupts & Feint Baits.',
  },
  wall: {
    id: 'wall',
    name: 'Shield Wall',
    shortName: 'Shield Wall',
    emoji: '🛡️',
    perkName: 'Fortress Guard',
    targetStyle: 'turtle',
    summary:
      '0-chip Fortress Block, wide Parry window (+55ms, even Parries Body Hooks!) with full 3-Hit Flurries, crushing Block Recoil (240ms + -6 PSI + open counter window), and -15% dmg from light pokes.',
    tradeoff: 'Immobile stance: heavy Dodge cooldown and no Perfect-Dodge Flurry — lives behind the Shield.',
  },
  acrobat: {
    id: 'acrobat',
    name: 'Dodge Acrobat',
    shortName: 'Acrobat',
    emoji: '💨',
    perkName: 'Spring Acrobat',
    targetStyle: 'counter',
    summary:
      'Supreme Dodge (+40ms Perfect window, +30ms duration, instant chain-dodge), exclusive non-boss Perfect-Dodge 3-Hit Flurries (+22% dmg, +12 PSI), nimble -10% windup/-12% recovery, and Undodgeable Slip Counters.',
    tradeoff: 'Thin guard: high chip (0.26x), weak Block Recoil (85ms), and no Parry Flurry.',
  },
  boss: {
    id: 'boss',
    name: 'Apex Boss',
    shortName: 'Boss',
    emoji: '👑',
    perkName: 'Boss Overdrive',
    targetStyle: null,
    summary: 'Signature boss chassis with full universal mechanics and unique overdrive.',
    tradeoff: 'Boss tier fighter.',
  },
};

export const BOT_ARCHETYPE: Record<BotId, BotArchetypeId> = {
  // Heavy Crushers (5)
  'drill-bit': 'crusher',
  'claw-cruncher': 'crusher',
  'fridge-freezer': 'crusher',
  'anvil-tron': 'crusher',
  'pressure-king': 'crusher',

  // Mix-Up Blitzers (4)
  'toast-o-tron': 'blitzer',
  'vacuum-vortex': 'blitzer',
  'blender-bruiser': 'blitzer',
  'espresso-bot': 'blitzer',

  // Sharp Snipers (5)
  'fan-fury': 'sniper',
  'lamp-champ': 'sniper',
  'clock-knocker': 'sniper',
  'arcade-cabinet': 'sniper',
  'robo-boxer': 'sniper',

  // Shield Walls (4)
  'sponge-slinger': 'wall',
  'washing-whirl': 'wall',
  'gumball-bot': 'wall',
  'microwave-mike': 'wall',

  // Dodge Acrobats (5)
  'plunger-pal': 'acrobat',
  'cactus-jack': 'acrobat',
  'popcorn-popper': 'acrobat',
  'magnet-head': 'acrobat',
  'kangaroo-bot': 'acrobat',

  // Bosses (2)
  'weird-guy-mech': 'boss',
  'mega-hydron': 'boss',
};

export function getBotArchetype(id: BotId): BotArchetypeId {
  return BOT_ARCHETYPE[id];
}

const effectiveStatsCache = new Map<BotId, BotStats>();

/**
 * Returns combat stats after applying the bot's Offensive/Defensive Archetype modifiers.
 */
export function getEffectiveStats(id: BotId): BotStats {
  const cached = effectiveStatsCache.get(id);
  if (cached) return cached;

  const base = BOT_ROSTER[id].stats;
  const arch = BOT_ARCHETYPE[id];
  const s: BotStats = { ...base };

  switch (arch) {
    case 'crusher':
      s.jabDamage = Math.max(7, Math.round(base.jabDamage * 0.88));
      s.hookDamage = Math.max(11, Math.round(base.hookDamage * 0.9));
      s.jabWindupMs = Math.round(base.jabWindupMs * 1.18);
      s.jabRecoverMs = Math.round(base.jabRecoverMs * 1.18);
      s.hookWindupMs = Math.round(base.hookWindupMs * 1.15);
      s.hookRecoverMs = Math.round(base.hookRecoverMs * 1.15);
      s.uppercutDamage = Math.round(base.uppercutDamage * 1.25);
      s.hammerDamage = Math.round(base.hammerDamage * 1.25);
      s.uppercutWindupMs = Math.round(base.uppercutWindupMs * 0.75);
      s.uppercutRecoverMs = Math.round(base.uppercutRecoverMs * 0.75);
      s.hammerWindupMs = Math.round(base.hammerWindupMs * 0.75);
      s.hammerRecoverMs = Math.round(base.hammerRecoverMs * 0.75);
      s.dodgeMs = Math.max(255, base.dodgeMs - 35);
      s.dodgeCooldownMs = base.dodgeCooldownMs + 125;
      s.perfectWindowMs = Math.max(115, base.perfectWindowMs - 50);
      break;

    case 'blitzer':
      // Mix-Up & Meter Pressure specialist: fast Hooks/Sweeps & Mix-Up Surge, NEVER mindless Jab spam!
      s.hookDamage = Math.round(base.hookDamage * 1.1);
      s.hookWindupMs = Math.round(base.hookWindupMs * 0.85);
      s.hookRecoverMs = Math.round(base.hookRecoverMs * 0.85);
      s.hookPressureDrain = base.hookPressureDrain + 8;
      s.uppercutWindupMs = Math.round(base.uppercutWindupMs * 1.1);
      s.hammerWindupMs = Math.round(base.hammerWindupMs * 1.1);
      s.dodgeCooldownMs = base.dodgeCooldownMs + 35;
      s.perfectWindowMs = Math.max(140, base.perfectWindowMs - 25);
      s.guardMitigation = Math.min(0.26, base.guardMitigation + 0.03);
      break;

    case 'sniper':
      s.jabRecoverMs = Math.round(base.jabRecoverMs * 1.18);
      s.hookPressureDrain = base.hookPressureDrain + 5;
      s.dodgeCooldownMs = base.dodgeCooldownMs + 55;
      s.perfectWindowMs = Math.max(135, base.perfectWindowMs - 35);
      s.guardMitigation = Math.min(0.28, base.guardMitigation + 0.05);
      break;

    case 'wall':
      s.guardMitigation = 0;
      s.dodgeMs = Math.max(250, base.dodgeMs - 45);
      s.dodgeCooldownMs = base.dodgeCooldownMs + 135;
      s.perfectWindowMs = Math.max(115, base.perfectWindowMs - 55);
      break;

    case 'acrobat':
      s.jabWindupMs = Math.round(base.jabWindupMs * 0.9);
      s.hookWindupMs = Math.round(base.hookWindupMs * 0.9);
      s.uppercutWindupMs = Math.round(base.uppercutWindupMs * 0.9);
      s.jabRecoverMs = Math.round(base.jabRecoverMs * 0.88);
      s.hookRecoverMs = Math.round(base.hookRecoverMs * 0.88);
      s.uppercutRecoverMs = Math.round(base.uppercutRecoverMs * 0.88);
      s.dodgeMs = Math.min(370, base.dodgeMs + 30);
      s.dodgeCooldownMs = Math.max(65, base.dodgeCooldownMs - 50);
      s.perfectWindowMs = Math.min(225, base.perfectWindowMs + 40);
      s.guardMitigation = Math.max(0.26, base.guardMitigation + 0.08);
      break;

    case 'boss':
      break;
  }

  effectiveStatsCache.set(id, s);
  return s;
}

export function canPerfectDodgeFlurry(id: BotId): boolean {
  const arch = BOT_ARCHETYPE[id];
  return arch === 'acrobat' || arch === 'boss';
}

export function canParryFlurry(id: BotId): boolean {
  const arch = BOT_ARCHETYPE[id];
  return arch === 'wall' || arch === 'boss';
}

export function canCrossInterruptFlurry(id: BotId): boolean {
  return BOT_ARCHETYPE[id] === 'sniper';
}

export function canSweepCatchFlurry(id: BotId): boolean {
  return BOT_ARCHETYPE[id] === 'blitzer';
}

/** Heavy Crushers convert Lock-On windows into fast Undodgeable Hammers/Uppercuts instead of 3-Hit Jab Flurries. */
export function usesJabFlurry(id: BotId): boolean {
  return BOT_ARCHETYPE[id] !== 'crusher';
}

/** Minimum dodge cooldown after a successful dodge (Acrobats & Bosses chain-dodge instantly!). */
export function getPostDodgeCooldownMs(id: BotId): number {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'acrobat' || arch === 'boss') return 0;
  if (arch === 'wall' || arch === 'crusher') return 140;
  return 65;
}

export function getCrossWindupMs(id: BotId): number {
  const stats = getEffectiveStats(id);
  if (BOT_ARCHETYPE[id] === 'sniper') {
    return Math.max(122, Math.round(stats.jabWindupMs * 0.84));
  }
  return Math.max(175, Math.round(stats.jabWindupMs * 1.18));
}

export function getCrossRecoverMs(id: BotId): number {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'sniper') return 275;
  return 255;
}

export function getSweepWindupMs(id: BotId): number {
  const stats = getEffectiveStats(id);
  if (BOT_ARCHETYPE[id] === 'blitzer') {
    return Math.max(220, Math.round(stats.hookWindupMs * 1.1));
  }
  return Math.max(255, Math.round(stats.hookWindupMs * 1.15));
}

export function getSweepRecoverMs(id: BotId): number {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'blitzer') return 205;
  if (arch === 'acrobat') return 220;
  return 255;
}

/** Number of nonstop swings before Level-1 Overheat kicks in (3 for all non-boss bots; 4 only for Weird Guy Mech boss). */
export function getOverheatStartSwing(id: BotId): number {
  return id === 'weird-guy-mech' ? 4 : 3;
}

export function hasCooledHydraulics(id: BotId): boolean {
  return id === 'weird-guy-mech';
}

export function getFeintParams(id: BotId): { costPsi: number; durationMs: number; baitWindowMs: number } {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'sniper') {
    return { costPsi: 2, durationMs: 75, baitWindowMs: 980 };
  }
  if (arch === 'crusher') {
    return { costPsi: 3, durationMs: 80, baitWindowMs: 940 };
  }
  return { costPsi: 6, durationMs: 115, baitWindowMs: 750 };
}

export function getParryWindowMs(id: BotId, isAi: boolean, mode: GameMode): number {
  const arch = BOT_ARCHETYPE[id];
  const basePlayer = 180;
  const baseAi = mode === 'practice' || BOT_ROSTER[id].difficulty >= 3 ? 95 : 0;

  if (isAi) {
    if (baseAi === 0) return 0;
    if (arch === 'wall') return baseAi + 55;
    if (arch === 'acrobat') return Math.max(35, baseAi - 45);
    if (arch === 'blitzer') return Math.max(50, baseAi - 20);
    if (arch === 'crusher' || arch === 'sniper') return Math.max(50, baseAi - 25);
    return baseAi;
  }

  if (arch === 'wall') return basePlayer + 55;
  if (arch === 'acrobat') return basePlayer - 70;
  if (arch === 'blitzer') return basePlayer - 40;
  if (arch === 'crusher') return basePlayer - 45;
  if (arch === 'sniper') return basePlayer - 50;
  return basePlayer;
}

export function getParryCooldownMs(id: BotId): number {
  return BOT_ARCHETYPE[id] === 'wall' ? 185 : 280;
}

export function getBlockRecoilMs(id: BotId): number {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'wall') return 240;
  if (arch === 'acrobat') return 85;
  if (arch === 'blitzer') return 120;
  return 135;
}

export function getWhiffDodgeCooldownExtraMs(id: BotId): number {
  const arch = BOT_ARCHETYPE[id];
  if (arch === 'acrobat') return 85;
  if (arch === 'wall' || arch === 'crusher') return 225;
  return 160;
}
