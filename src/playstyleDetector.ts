import { BOT_ROSTER } from './roster';
import { ALL_STYLES, PRACTICE_STYLE_INFO, type PracticeStyleId, type StyleKey } from './styleAi';
import type { BotId, FighterBoutStats } from './types';

export type DetectedStyleId = StyleKey | 'balanced';

export interface PlaystyleMeta {
  id: DetectedStyleId;
  name: string;
  shortName: string;
  emoji: string;
  color: string;
  tagline: string;
}

export const DETECTED_STYLE_META: Record<DetectedStyleId, PlaystyleMeta> = {
  counter: {
    id: 'counter',
    name: PRACTICE_STYLE_INFO.counter.name,
    shortName: PRACTICE_STYLE_INFO.counter.shortName,
    emoji: PRACTICE_STYLE_INFO.counter.emoji,
    color: '#0D9488',
    tagline: 'Slip punches & punish with Flurries',
  },
  turtle: {
    id: 'turtle',
    name: PRACTICE_STYLE_INFO.turtle.name,
    shortName: PRACTICE_STYLE_INFO.turtle.shortName,
    emoji: PRACTICE_STYLE_INFO.turtle.emoji,
    color: '#9333EA',
    tagline: 'High guard wall & patient counters',
  },
  sniper: {
    id: 'sniper',
    name: PRACTICE_STYLE_INFO.sniper.name,
    shortName: PRACTICE_STYLE_INFO.sniper.shortName,
    emoji: PRACTICE_STYLE_INFO.sniper.emoji,
    color: '#2563EB',
    tagline: 'Sharp Cross interrupts & PSI drain',
  },
  rushdown: {
    id: 'rushdown',
    name: PRACTICE_STYLE_INFO.rushdown.name,
    shortName: PRACTICE_STYLE_INFO.rushdown.shortName,
    emoji: PRACTICE_STYLE_INFO.rushdown.emoji,
    color: '#D97706',
    tagline: 'Nonstop fast Jabs & close pressure',
  },
  slugger: {
    id: 'slugger',
    name: PRACTICE_STYLE_INFO.slugger.name,
    shortName: PRACTICE_STYLE_INFO.slugger.shortName,
    emoji: PRACTICE_STYLE_INFO.slugger.emoji,
    color: '#EA580C',
    tagline: 'Big armored Uppercuts & Hammer Slams',
  },
  balanced: {
    id: 'balanced',
    name: 'All-Rounder',
    shortName: 'Balanced',
    emoji: '⚖️',
    color: '#475569',
    tagline: 'Mixing attacks, blocks & dodges evenly',
  },
};

export interface DetectedPlaystyle {
  primary: DetectedStyleId;
  secondary: StyleKey | null;
  meta: PlaystyleMeta;
  secondaryMeta: PlaystyleMeta | null;
  confidence: 'low' | 'medium' | 'high';
  /** Normalized 0-100 percentages across the 5 core playstyles (sum to 100). */
  shares: Record<StyleKey, number>;
  /** Concrete stat proof explaining why this style was detected. */
  evidence: string;
  /** Context-aware coaching advice tailored to player's style and opponent. */
  coachTip: string;
  /** False when too few actions have occurred yet (e.g. start of Round 1). */
  hasEnoughData: boolean;
}

export interface DetectorContext {
  oppStyle?: PracticeStyleId | DetectedStyleId;
  oppBotId?: BotId;
  isWin?: boolean;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Classifies a fighter's observed combat telemetry into one of the 5 core
 * Weird Guy Boxing playstyles (or 'balanced' if too early / dead-even).
 */
export function detectPlaystyle(
  stats: FighterBoutStats,
  elapsedMs: number,
  ctx?: DetectorContext,
): DetectedPlaystyle {
  const sec = Math.max(4, elapsedMs / 1000);
  const t = stats.thrownByKind;
  const l = stats.landedByKind;

  const nonSpecialThrows =
    t.jab + t.hook + t.cross + t.sweep + t.uppercut + t.hammer;
  const totalThrows = Math.max(
    stats.punchesThrown,
    nonSpecialThrows + t.flurry + t.super,
  );
  const totalActions = totalThrows + stats.blocks + stats.dodges + stats.feints;

  if (totalActions < 5) {
    return {
      primary: 'balanced',
      secondary: null,
      meta: DETECTED_STYLE_META.balanced,
      secondaryMeta: null,
      confidence: 'low',
      shares: { counter: 20, turtle: 20, sniper: 20, rushdown: 20, slugger: 20 },
      evidence: 'Keep boxing — your style unlocks after a few exchanges!',
      coachTip: buildCoachTip('balanced', stats, ctx),
      hasEnoughData: false,
    };
  }

  const denom = Math.max(1, nonSpecialThrows);
  const jabShare = t.jab / denom;
  const crossShare = t.cross / denom;
  const heavyShare = (t.uppercut + t.hammer) / denom;
  const fastShare = (t.jab + t.hook) / denom;

  const landedTotal = Math.max(1, stats.punchesLanded);
  const flurryLandedShare = l.flurry / landedTotal;
  const overheatRate = stats.overheatSwings / Math.max(1, nonSpecialThrows);
  const throwRatePer10s = (nonSpecialThrows / sec) * 10;

  const blockFrac = clamp01(stats.blockTimeMs / Math.max(1000, elapsedMs));
  const blockRatePer10s = (stats.blocks / sec) * 10;
  const dodgeRatePer10s = (stats.dodges / sec) * 10;
  const pdRatePer10s = (stats.perfectDodges / sec) * 10;
  const interruptRatePer10s = (stats.crossInterrupts / sec) * 10;
  const psiDrainPer10s = (stats.psiDrained / sec) * 10;

  const totalDefense = stats.blocks + stats.dodges;
  const blockVsDodge = totalDefense > 0 ? stats.blocks / totalDefense : 0;
  const dodgePerThrow = stats.dodges / Math.max(1, nonSpecialThrows);
  const crossMinusJab = crossShare - jabShare;
  const mindGameRatePer10s = ((stats.feints + stats.baitedDodges + stats.dodgeCatches) / sec) * 10;

  // --- Raw affinity scores for each of the 5 playstyles ---
  // Calibrated against empirical telemetry of all 5 styles while staying responsive to human tempo.
  // 1. Shield Turtle: holds high guard (blkPct ~15-30%) & logs blocks, low overheat
  const turtleRaw =
    clamp01((blockFrac - 0.06) / 0.16) * 4.2 +
    clamp01((blockRatePer10s - 0.35) / 0.85) * 2.4 +
    blockVsDodge * 1.4 +
    (blockFrac >= 0.1 ? (1 - clamp01(overheatRate / 0.3)) * 0.6 : 0);

  // 2. Dodge Ninja: high dodge-to-throw ratio, Perfect Dodges, & Flurry punishes WITHOUT sitting in Block
  const counterRaw =
    clamp01((dodgePerThrow - 0.065) / 0.14) * 3.0 +
    clamp01((flurryLandedShare - 0.18) / 0.26) * 2.3 +
    clamp01((pdRatePer10s - 0.85) / 1.2) * 1.8 +
    clamp01((dodgeRatePer10s - 0.9) / 1.1) * 0.8 -
    clamp01((blockFrac - 0.08) / 0.12) * 3.2 -
    clamp01((blockRatePer10s - 0.5) / 0.8) * 1.6 -
    clamp01((crossMinusJab - 0.18) / 0.14) * 1.1;

  // 3. Punch Stopper: Crosses outnumber Jabs, windup Interrupts, Hook PSI drain, Feints & Dodge Catches
  const sniperRaw =
    clamp01((crossShare - 0.24) / 0.14) * 3.2 +
    clamp01((crossMinusJab - 0.1) / 0.18) * 2.4 +
    clamp01((interruptRatePer10s - 1.0) / 1.3) * 1.5 +
    clamp01(psiDrainPer10s / 30) * 0.6 +
    clamp01(mindGameRatePer10s / 1.2) * 0.9 -
    clamp01((jabShare - 0.17) / 0.1) * 1.8 -
    clamp01((heavyShare - 0.3) / 0.18) * 1.4 -
    clamp01((blockFrac - 0.1) / 0.12) * 1.6 -
    clamp01((flurryLandedShare - 0.32) / 0.2) * 1.4;

  // 4. Speed Masher: high Jab + Hook share, rapid tempo, Overheat swings, low defense/feints
  const rushdownRaw =
    clamp01((jabShare - 0.15) / 0.1) * 3.4 +
    clamp01((fastShare - 0.4) / 0.2) * 1.8 +
    clamp01((overheatRate - 0.3) / 0.25) * 1.7 +
    clamp01((throwRatePer10s - 11.5) / 5.5) * 1.0 -
    clamp01((blockFrac - 0.07) / 0.12) * 1.8 -
    clamp01((dodgePerThrow - 0.08) / 0.12) * 1.6 -
    clamp01((heavyShare - 0.28) / 0.18) * 1.4 -
    clamp01(stats.feints / 3) * 0.9;

  // 5. Big Smasher: heavy Uppercut + Hammer Slam share (~34%+), Guard Breaks & Heavy Feints
  const sluggerRaw =
    clamp01((heavyShare - 0.29) / 0.2) * 4.4 +
    clamp01((t.uppercut + t.hammer - 4) / 8) * 1.2 +
    clamp01(stats.guardBreaks / 2) * 0.8 +
    (heavyShare >= 0.24 ? clamp01((stats.feints + stats.baitedDodges) / 3) * 0.65 : 0) -
    clamp01((jabShare - 0.16) / 0.12) * 1.2 -
    clamp01((blockFrac - 0.1) / 0.12) * 1.4 -
    clamp01((dodgePerThrow - 0.12) / 0.14) * 1.0;

  const rawScores: Record<StyleKey, number> = {
    counter: Math.max(0.08, counterRaw),
    turtle: Math.max(0.08, turtleRaw),
    sniper: Math.max(0.08, sniperRaw),
    rushdown: Math.max(0.08, rushdownRaw),
    slugger: Math.max(0.08, sluggerRaw),
  };

  // Sharpen slightly with power 1.35 for crisp, readable percentages
  const expScores: Record<StyleKey, number> = {
    counter: Math.pow(rawScores.counter, 1.35),
    turtle: Math.pow(rawScores.turtle, 1.35),
    sniper: Math.pow(rawScores.sniper, 1.35),
    rushdown: Math.pow(rawScores.rushdown, 1.35),
    slugger: Math.pow(rawScores.slugger, 1.35),
  };

  const sum = ALL_STYLES.reduce((acc, k) => acc + expScores[k], 0);
  const shares: Record<StyleKey, number> = {
    counter: Math.round((expScores.counter / sum) * 100),
    turtle: Math.round((expScores.turtle / sum) * 100),
    sniper: Math.round((expScores.sniper / sum) * 100),
    rushdown: Math.round((expScores.rushdown / sum) * 100),
    slugger: Math.round((expScores.slugger / sum) * 100),
  };
  // Ensure shares sum cleanly to 100
  const ranked = [...ALL_STYLES].sort((a, b) => rawScores[b] - rawScores[a]);
  const shareDiff = 100 - ALL_STYLES.reduce((acc, k) => acc + shares[k], 0);
  shares[ranked[0]] += shareDiff;

  const top = ranked[0];
  const second = ranked[1];
  const topScore = rawScores[top];
  const margin = topScore - rawScores[second];

  const isBalanced = topScore < 1.15 && margin < 0.25;
  const primary: DetectedStyleId = isBalanced ? 'balanced' : top;
  const secondary: StyleKey | null =
    !isBalanced && shares[second] >= 22 && shares[top] - shares[second] <= 10 ? second : null;

  const confidence: 'low' | 'medium' | 'high' =
    totalActions < 10 || isBalanced
      ? 'low'
      : margin >= 1.1 || shares[top] >= 42
        ? 'high'
        : 'medium';

  return {
    primary,
    secondary,
    meta: DETECTED_STYLE_META[primary],
    secondaryMeta: secondary ? DETECTED_STYLE_META[secondary] : null,
    confidence,
    shares,
    evidence: buildEvidence(primary, stats, elapsedMs),
    coachTip: buildCoachTip(primary, stats, ctx),
    hasEnoughData: true,
  };
}

function buildEvidence(
  style: DetectedStyleId,
  stats: FighterBoutStats,
  elapsedMs: number,
): string {
  const t = stats.thrownByKind;
  const l = stats.landedByKind;
  const blockPct = Math.round((stats.blockTimeMs / Math.max(1000, elapsedMs)) * 100);
  const heavies = t.uppercut + t.hammer;
  const fastSwings = t.jab + t.hook;

  const feintTag =
    stats.feints > 0 && stats.baitedDodges > 0
      ? `${stats.feints} Feint${stats.feints === 1 ? '' : 's'} (${stats.baitedDodges} Baited)`
      : stats.feints > 0
        ? `${stats.feints} Feint${stats.feints === 1 ? '' : 's'}`
        : stats.baitedDodges >= 2
          ? `${stats.baitedDodges} Dodges Baited`
          : '';

  const withMindGames = (parts: string[], fallback: string): string => {
    if (feintTag && parts.length < 3 && !parts.some((p) => p.includes('Feint') || p.includes('Baited'))) {
      parts.push(feintTag);
    } else if (stats.dodgeCatches > 0 && parts.length < 3 && !parts.some((p) => p.includes('Dodge Catch'))) {
      parts.push(`${stats.dodgeCatches} Dodge Catch${stats.dodgeCatches === 1 ? '' : 'es'}`);
    }
    return parts.length > 0 ? `${parts.join(' • ')}!` : fallback;
  };

  switch (style) {
    case 'counter': {
      const parts: string[] = [];
      if (stats.perfectDodges > 0) parts.push(`${stats.perfectDodges} Perfect Dodge${stats.perfectDodges === 1 ? '' : 's'}`);
      else if (stats.dodges > 0) parts.push(`${stats.dodges} Dodge${stats.dodges === 1 ? '' : 's'}`);
      if (l.flurry > 0) parts.push(`${l.flurry} Flurry hit${l.flurry === 1 ? '' : 's'}`);
      else if (stats.countersLanded > 0) parts.push(`${stats.countersLanded} Counter${stats.countersLanded === 1 ? '' : 's'}`);
      return withMindGames(parts, 'Patient slips & counter timing!');
    }
    case 'turtle': {
      const parts: string[] = [];
      if (stats.blocks > 0) parts.push(`${stats.blocks} Block${stats.blocks === 1 ? '' : 's'}`);
      if (blockPct >= 8) parts.push(`Guarded ${blockPct}% of the fight`);
      if (stats.countersLanded > 0) parts.push(`${stats.countersLanded} Counter${stats.countersLanded === 1 ? '' : 's'}`);
      return withMindGames(parts, 'Strong high guard wall!');
    }
    case 'sniper': {
      const parts: string[] = [];
      if (t.cross > 0) {
        parts.push(
          stats.crossInterrupts > 0
            ? `${t.cross} Crosses (${stats.crossInterrupts} Interrupt${stats.crossInterrupts === 1 ? '' : 's'})`
            : `${t.cross} Piston Cross${t.cross === 1 ? '' : 'es'}`,
        );
      }
      if (feintTag) parts.push(feintTag);
      else if (stats.dodgeCatches > 0) parts.push(`${stats.dodgeCatches} Dodge Catch${stats.dodgeCatches === 1 ? '' : 'es'}`);
      else if (stats.psiDrained >= 10) parts.push(`${stats.psiDrained}% PSI drained`);
      return withMindGames(parts, 'Surgical Crosses & mind games!');
    }
    case 'rushdown': {
      const parts: string[] = [];
      if (fastSwings > 0) parts.push(`${fastSwings} fast Jab/Hook swings`);
      if (stats.overheatSwings > 0) parts.push(`${stats.overheatSwings} Overheat swing${stats.overheatSwings === 1 ? '' : 's'}`);
      else if (stats.maxCombo >= 3) parts.push(`${stats.maxCombo}x max combo`);
      return withMindGames(parts, 'Relentless rapid-fire pressure!');
    }
    case 'slugger': {
      const parts: string[] = [];
      if (heavies > 0) parts.push(`${heavies} Uppercut/Hammer swing${heavies === 1 ? '' : 's'}`);
      if (feintTag) parts.push(feintTag);
      else if (stats.guardBreaks > 0) parts.push(`${stats.guardBreaks} Guard Break${stats.guardBreaks === 1 ? '' : 's'}`);
      return withMindGames(parts, 'Heavy armored power shots!');
    }
    case 'balanced':
    default: {
      const parts = [
        `${stats.punchesLanded}/${stats.punchesThrown} hits`,
        `${stats.dodges} Dodges`,
        `${stats.blocks} Blocks`,
      ];
      if (feintTag) parts.push(feintTag);
      return parts.join(' • ');
    }
  }
}

function buildCoachTip(
  myStyle: DetectedStyleId,
  stats: FighterBoutStats,
  ctx?: DetectorContext,
): string {
  const oppStyle = ctx?.oppStyle && ctx.oppStyle !== 'default' ? ctx.oppStyle : undefined;
  const oppBot = ctx?.oppBotId ? BOT_ROSTER[ctx.oppBotId] : undefined;

  // Matchup-specific coaching when opponent's style is known (Practice or detected)
  if (oppStyle === 'turtle') {
    if (myStyle === 'rushdown') {
      return 'Speed Masher bounces off Shield Turtle! Mix in low Body Hooks (E) to go under Block, or Hammer Slams (Q) to crack it!';
    }
    if (myStyle === 'turtle') {
      return 'Guard-wall standoff! Break their shield with low Body Hooks (E) or an armored Hammer Slam (Q)!';
    }
  }
  if (oppStyle === 'counter') {
    if (myStyle === 'rushdown') {
      return 'Careful — nonstop swings overheat and feed Dodge Ninja! Pause a beat, then throw a fresh Hydro-Sweep (F) to catch their Dodge!';
    }
    if (myStyle === 'slugger') {
      return 'Dodge Ninja slips slow swings — FEINT with Block (S) to BAIT their Dodge, then tap Jab (D) for a 3-Hit Flurry (or Sweep with F)!';
    }
    return 'Catch Dodge Ninja’s slips with fresh Hydro-Sweep (F), or FEINT with Block (S) to BAIT their Dodge and tap Jab (D) for a 3-Hit Flurry!';
  }
  if (oppStyle === 'sniper' && myStyle === 'slugger') {
    return 'Punch Stopper will interrupt slow windups with Piston Cross! Dodge (A) first or FEINT with Block (S), then swing your heavy punish!';
  }
  if (oppStyle === 'rushdown' && myStyle === 'rushdown') {
    return 'Both corners are mashing! Tap Block (S) to PARRY or Dodge (A) on their 3rd swing, then tap Jab (D) for a 3-Hit Flurry!';
  }
  if (oppStyle === 'slugger' && myStyle === 'turtle') {
    return 'Watch out — Big Smasher’s Hammers crack high Block! Tap Dodge (A) or interrupt with Piston Cross (R) on big windups!';
  }

  // General style-specific coaching
  switch (myStyle) {
    case 'rushdown':
      if (stats.overheatSwings >= 3) {
        return 'Your pistons vented PSI & slowed down on 3+ nonstop swings! Pause half a beat or weave in a Dodge (A) to stay fast.';
      }
      return oppBot
        ? `Great speed! Mix in ${oppBot.name}’s weakness (${oppBot.trait.weakAgainst}) and pause between bursts so you don’t overheat.`
        : 'Keep up the fast pace, and weave in Dodge (A) so you don’t vent PSI on 3+ nonstop swings!';
    case 'slugger':
      return 'Big power! Tap Block (S) mid-windup to FEINT & BAIT their Dodge into a 3-Hit Flurry (D), or unload Uppercuts (W) & Hammers (Q)!';
    case 'turtle':
      return 'Solid Shield Wall! Tap Block (S) right before impact to PARRY and tap Jab (D) for a 3-Hit Flurry — watch for low Hooks (E) & Hammers (Q)!';
    case 'sniper':
      return 'Sharp timing! Stuff slow windups with Piston Cross (R), drain PSI with Body Hooks (E), and catch dodgers with Hydro-Sweep (F)!';
    case 'counter':
      return 'Slick Dodge Ninja reflexes! Follow Perfect Dodges, Parries, or Baited Dodges with Jab (D) for a guard-piercing 3-Hit Piston Flurry!';
    case 'balanced':
    default:
      return oppBot
        ? `Balanced boxing! Target ${oppBot.name}’s weakness (${oppBot.trait.weakAgainst}) and watch for Dodge, Parry, or Bait Flurries!`
        : 'Nice all-around mix! Trigger 3-Hit Flurries (D) off Perfect Dodges, Parries (S), or Feint-Baited Dodges!';
  }
}
