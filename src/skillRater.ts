import type { FighterBoutStats, PunchKind } from './types';

export type SkillBandId = 'rookie' | 'everyday' | 'everyday_plus' | 'pro' | 'legend';

export type SkillGrade = 'S+' | 'S' | 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D';

export interface SkillBandMeta {
  id: SkillBandId;
  label: string;
  shortLabel: string;
  emoji: string;
  color: string;
  bgTint: string;
}

export interface SkillPillarScore {
  key: 'defense' | 'offense' | 'tactics' | 'control';
  label: string;
  score: number;
  max: number;
}

export interface MatchSkillRating {
  /** Overall 0-100 performance score for this match */
  score: number;
  grade: SkillGrade;
  band: SkillBandMeta;
  /** Measured average reaction speed in ms (null if fewer than 2 samples) */
  avgReactionMs: number | null;
  reactionSamples: number;
  pillars: [SkillPillarScore, SkillPillarScore, SkillPillarScore, SkillPillarScore];
  /** Short 1-line stat summary for compact display */
  summaryLine: string;
  /** Single concrete coaching tip targeting the biggest growth area */
  levelUpTip: string;
  /** False if the bout ended too quickly (< 4 actions) to grade fairly */
  hasEnoughData: boolean;
}

export interface SkillRateContext {
  oppStats?: FighterBoutStats;
  isWin?: boolean;
  myHeadPops?: number;
  oppHeadPops?: number;
}

export const SKILL_BAND_META: Record<SkillBandId, SkillBandMeta> = {
  legend: {
    id: 'legend',
    label: 'Hydro Legend',
    shortLabel: 'Legend',
    emoji: '👑',
    color: '#92400E',
    bgTint: '#FEF3C7',
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    shortLabel: 'Pro',
    emoji: '🔥',
    color: '#B91C1C',
    bgTint: '#FEE2E2',
  },
  everyday_plus: {
    id: 'everyday_plus',
    label: 'Everyday+',
    shortLabel: 'Everyday+',
    emoji: '⚡',
    color: '#1D4ED8',
    bgTint: '#DBEAFE',
  },
  everyday: {
    id: 'everyday',
    label: 'Everyday',
    shortLabel: 'Everyday',
    emoji: '🥊',
    color: '#0F766E',
    bgTint: '#CCFBF1',
  },
  rookie: {
    id: 'rookie',
    label: 'Rookie',
    shortLabel: 'Rookie',
    emoji: '🌱',
    color: '#15803D',
    bgTint: '#DCFCE7',
  },
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function gradeFromScore(score: number): SkillGrade {
  if (score >= 93) return 'S+';
  if (score >= 86) return 'S';
  if (score >= 79) return 'A+';
  if (score >= 72) return 'A';
  if (score >= 64) return 'B+';
  if (score >= 55) return 'B';
  if (score >= 46) return 'C+';
  if (score >= 36) return 'C';
  return 'D';
}

function bandFromScore(score: number): SkillBandMeta {
  if (score >= 86) return SKILL_BAND_META.legend;
  if (score >= 72) return SKILL_BAND_META.pro;
  if (score >= 60) return SKILL_BAND_META.everyday_plus;
  if (score >= 46) return SKILL_BAND_META.everyday;
  return SKILL_BAND_META.rookie;
}

const CORE_MOVE_KINDS: readonly PunchKind[] = [
  'jab',
  'hook',
  'cross',
  'sweep',
  'uppercut',
  'hammer',
  'flurry',
  'super',
];

/**
 * Evaluates a fighter's per-match mechanical & tactical performance (0-100),
 * anchored to Weird Guy Boxing's Rookie (240ms), Everyday (185ms), and Pro (125ms) tiers.
 */
export function rateMatchPerformance(
  stats: FighterBoutStats,
  elapsedMs: number,
  ctx?: SkillRateContext,
): MatchSkillRating {
  const sec = Math.max(5, elapsedMs / 1000);
  const t = stats.thrownByKind;
  const l = stats.landedByKind;
  const nonSpecialThrows =
    t.jab + t.hook + t.cross + t.sweep + t.uppercut + t.hammer;
  const totalActions =
    stats.punchesThrown + stats.blocks + stats.dodges + stats.whiffDodges + stats.feints;

  const avgReactionMs =
    stats.reactionSamples >= 2
      ? Math.round(stats.reactionSumMs / stats.reactionSamples)
      : null;

  if (totalActions < 4) {
    return {
      score: 50,
      grade: 'B',
      band: SKILL_BAND_META.everyday,
      avgReactionMs,
      reactionSamples: stats.reactionSamples,
      pillars: [
        { key: 'defense', label: 'Defense', score: 15, max: 30 },
        { key: 'offense', label: 'Offense', score: 13, max: 25 },
        { key: 'tactics', label: 'Tactics', score: 12, max: 25 },
        { key: 'control', label: 'Control', score: 10, max: 20 },
      ],
      summaryLine: 'Finish a few exchanges to unlock your match grade!',
      levelUpTip: 'Time Dodge (A) or Block (S) right before impact to trigger 3-Hit Flurries!',
      hasEnoughData: false,
    };
  }

  // --- Pillar 1: Defense & Reflexes (0-30 pts) ---
  // Rewards clean Dodges, Perfect Dodges, Parries, Blocks, Cross Interrupts, and measured reaction speed.
  // Scales by actual opponent attacks faced so fast wins vs slower Arcade bots aren't penalized!
  const oppThreats = ctx?.oppStats
    ? Math.max(4, ctx.oppStats.punchesThrown)
    : Math.max(6, sec * 0.6);
  const weightedDefense =
    stats.perfectDodges * 1.45 +
    Math.max(0, stats.dodges - stats.perfectDodges) * 0.75 +
    stats.parries * 1.55 +
    Math.max(0, stats.blocks - stats.parries) * 0.65 +
    stats.crossInterrupts * 1.35;
  const defenseCoverage = clamp01(weightedDefense / (oppThreats * 0.3));
  const clutchRate = clamp01((stats.perfectDodges + stats.parries * 1.15) / Math.max(2, oppThreats * 0.14));
  const reflexFactor =
    avgReactionMs !== null
      ? clamp01((245 - avgReactionMs) / 130) // 245ms+ -> 0, 180ms -> 0.50, 115ms -> 1.0
      : defenseCoverage * 0.55;
  const defenseScore = Math.round(
    (defenseCoverage * 0.44 + clutchRate * 0.3 + reflexFactor * 0.26) * 30,
  );

  // --- Pillar 2: Offense & Punish Execution (0-25 pts) ---
  // Rewards Counter-hit efficiency, Lock-On Flurry conversions, move variety, and damage pressure.
  const landed = Math.max(1, stats.punchesLanded);
  const volumeScale = clamp01(stats.punchesLanded / 8);
  const counterShare = clamp01((stats.countersLanded / landed - 0.06) / 0.42) * volumeScale;
  const flurryVolume = clamp01(l.flurry / Math.max(3, landed * 0.16));
  const punishConvRate =
    stats.flurryOpportunities > 0
      ? clamp01(stats.punishConversions / stats.flurryOpportunities) * 0.65 + flurryVolume * 0.35
      : Math.max(counterShare * 0.8, clamp01(stats.maxCombo / 6) * 0.45 * volumeScale);
  const distinctLanded = CORE_MOVE_KINDS.filter((k) => l[k] > 0).length;
  const varietyFactor = clamp01((distinctLanded - 1.5) / 4.5) * volumeScale;
  const dpsFactor = clamp01((stats.damageDealt / sec - 4) / 12);
  const offenseScore = Math.round(
    (counterShare * 0.28 + punishConvRate * 0.24 + varietyFactor * 0.22 + dpsFactor * 0.26) * 25,
  );

  // --- Pillar 3: Tactics & Trait IQ (0-25 pts) ---
  // Note: boutStats.resistedHits counts hits the DEFENDER resisted, so oppStats.resistedHits
  // is how many of OUR swings bounced off the opponent's trait armor or 0-chip shield!
  const mySwingsResisted = ctx?.oppStats ? ctx.oppStats.resistedHits : 0;
  const traitTotal = stats.weaknessHits + mySwingsResisted;
  const traitIqRaw =
    traitTotal >= 3
      ? stats.weaknessHits / traitTotal
      : stats.weaknessHits > 0
        ? 0.72
        : 0.45;
  // Scale sharply between 40% (blind/bouncing off armor) and 90% (intentional weakness targeting)
  const traitIqFactor = clamp01((traitIqRaw - 0.4) / 0.5);
  const traitVolume = clamp01(stats.weaknessHits / Math.max(4, landed * 0.28));
  const specialtyPlays =
    stats.crossInterrupts * 1.4 +
    stats.guardBreaks * 1.3 +
    stats.guardBypasses * 0.9 +
    stats.baitedDodges * 1.8 +
    stats.dodgeCatches * 1.6 +
    stats.supersLanded * 1.0 +
    stats.psiDrained / 50;
  const specialtyFactor = clamp01(specialtyPlays / Math.max(3.5, landed * 0.22));
  const tacticsScore = Math.round(
    (traitIqFactor * 0.42 + traitVolume * 0.22 + specialtyFactor * 0.36) * 25,
  );

  // --- Pillar 4: Discipline & Control (0-20 pts) ---
  // Rewards avoiding Overheat mashing, avoiding panic whiff-dodges, and closing out rounds cleanly.
  const overheatRate = stats.overheatSwings / Math.max(1, nonSpecialThrows);
  const antiMashFactor = clamp01(1 - Math.max(0, overheatRate - 0.08) / 0.62);
  const dodgeAttempts = stats.dodges + stats.whiffDodges;
  const dodgeCleanFactor =
    dodgeAttempts >= 2
      ? clamp01(1 - (stats.whiffDodges / dodgeAttempts) / 0.6)
      : stats.blocks >= 2
        ? 0.78
        : 0.45;
  let resultFactor = 0.5;
  if (ctx?.isWin !== undefined) {
    const popDiff = (ctx.myHeadPops ?? 0) - (ctx.oppHeadPops ?? 0);
    if (ctx.isWin) {
      resultFactor = clamp01(0.78 + Math.max(0, popDiff) * 0.06);
    } else {
      // Close losses still keep decent control credit!
      resultFactor = clamp01(0.35 + Math.max(-3, popDiff) * 0.08);
    }
  }
  const controlScore = Math.round(
    (antiMashFactor * 0.38 + dodgeCleanFactor * 0.28 + resultFactor * 0.34) * 20,
  );

  const rawScore = Math.max(
    12,
    Math.min(100, defenseScore + offenseScore + tacticsScore + controlScore),
  );
  const grade = gradeFromScore(rawScore);
  const band = bandFromScore(rawScore);

  const pillars: [SkillPillarScore, SkillPillarScore, SkillPillarScore, SkillPillarScore] = [
    { key: 'defense', label: 'Defense', score: defenseScore, max: 30 },
    { key: 'offense', label: 'Offense', score: offenseScore, max: 25 },
    { key: 'tactics', label: 'Tactics', score: tacticsScore, max: 25 },
    { key: 'control', label: 'Control', score: controlScore, max: 20 },
  ];

  // Compact proof highlights (at most 3 crisp chips)
  const proofParts: string[] = [];
  if (avgReactionMs !== null) {
    proofParts.push(`⚡ ${avgReactionMs}ms reflex`);
  }
  const clutchTotal = stats.perfectDodges + stats.parries;
  if (clutchTotal > 0) {
    if (stats.parries > 0 && stats.perfectDodges > 0) {
      proofParts.push(`${stats.perfectDodges} PD + ${stats.parries} Parry`);
    } else if (stats.parries > 0) {
      proofParts.push(`${stats.parries} Parr${stats.parries === 1 ? 'y' : 'ies'}`);
    } else {
      proofParts.push(`${stats.perfectDodges} PD`);
    }
  }
  if (traitTotal >= 3) {
    proofParts.push(`${Math.round(traitIqRaw * 100)}% Trait IQ`);
  } else if (stats.countersLanded > 0) {
    proofParts.push(`${stats.countersLanded} Counter${stats.countersLanded === 1 ? '' : 's'}`);
  }
  if (proofParts.length < 3 && stats.overheatSwings === 0 && nonSpecialThrows >= 6) {
    proofParts.push('0 Overheats');
  } else if (proofParts.length < 3 && stats.baitedDodges > 0) {
    proofParts.push(`${stats.baitedDodges} Baited`);
  } else if (proofParts.length < 3 && stats.crossInterrupts > 0) {
    proofParts.push(`${stats.crossInterrupts} Interrupt${stats.crossInterrupts === 1 ? '' : 's'}`);
  }
  const summaryLine =
    proofParts.length > 0 ? proofParts.slice(0, 3).join(' • ') : `${stats.punchesLanded} hits landed`;

  const levelUpTip = pickLevelUpTip(stats, mySwingsResisted, traitIqRaw, overheatRate, pillars);

  return {
    score: rawScore,
    grade,
    band,
    avgReactionMs,
    reactionSamples: stats.reactionSamples,
    pillars,
    summaryLine,
    levelUpTip,
    hasEnoughData: true,
  };
}

function pickLevelUpTip(
  stats: FighterBoutStats,
  mySwingsResisted: number,
  traitIqRatio: number,
  overheatRate: number,
  pillars: readonly SkillPillarScore[],
): string {
  if (stats.flurryOpportunities >= 2 && stats.punishConversions < stats.flurryOpportunities * 0.6) {
    return 'Tap Jab (D) right after a Perfect Dodge, Parry, or Baited Dodge to unleash 3-Hit Flurries!';
  }
  if (stats.overheatSwings >= 3 && overheatRate >= 0.35) {
    return 'You overheated on 3+ nonstop swings—pause half a beat or Dodge (A) between bursts to keep PSI high!';
  }
  if (stats.whiffDodges >= 3 && stats.whiffDodges > stats.dodges) {
    return 'Wait for the enemy flash before tapping Dodge (A)—early empty dodges vent -6 PSI and leave you open!';
  }
  if (mySwingsResisted >= 4 && traitIqRatio < 0.55) {
    return 'Check the opponent’s Weakness badge—switching off resisted moves boosts damage and stops bounce-offs!';
  }
  if (stats.perfectDodges + stats.parries === 0 && stats.blocks + stats.dodges < 3) {
    return 'Mix in Dodge (A) or late Block (S) to Parry—defense unlocks undodgeable 3-Hit Flurries!';
  }
  const weakest = [...pillars].sort((a, b) => a.score / a.max - b.score / b.max)[0];
  switch (weakest.key) {
    case 'defense':
      return 'Time Dodge (A) or tap Block (S) right before impact for Perfect Dodges & Parries!';
    case 'offense':
      return 'Mix up Jabs, Hooks, Crosses, and Flurries after counters to keep damage high and avoid stale hits!';
    case 'tactics':
      return 'Use Piston Cross (R) to interrupt slow windups, Body Hook (E) under Block, or Feint (S) to bait Dodges!';
    case 'control':
    default:
      return 'Stay cool on PSI—space out 2-hit bursts instead of mashing 3+ nonstop swings!';
  }
}
