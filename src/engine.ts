import { PunchOutAI } from './ai';
import {
  canCrossInterruptFlurry,
  canParryFlurry,
  canPerfectDodgeFlurry,
  canSweepCatchFlurry,
  getBlockRecoilMs,
  getBotArchetype,
  getCrossRecoverMs,
  getCrossWindupMs,
  getEffectiveStats,
  getFeintParams,
  getOverheatStartSwing,
  getParryCooldownMs,
  getParryWindowMs,
  getPostDodgeCooldownMs,
  getSweepRecoverMs,
  getSweepWindupMs,
  getWhiffDodgeCooldownExtraMs,
  hasCooledHydraulics,
  usesJabFlurry,
} from './archetypes';
import { sound } from './audio';
import { BOT_ROSTER, getCornerPalettes } from './roster';
import type { AiController } from './styleAi';
import type {
  ArenaId,
  BotId,
  FighterBoutStats,
  FighterInput,
  FighterState,
  GameMode,
  MatchState,
  PunchKind,
} from './types';

export const ROUND_DURATION_MS = 100_000;
export const MAX_ROUNDS = 3;
export const HEAD_POPS_FOR_TKO = 6;

function createEmptyBoutStats(): FighterBoutStats {
  return {
    punchesThrown: 0,
    punchesLanded: 0,
    thrownByKind: {
      jab: 0,
      hook: 0,
      cross: 0,
      sweep: 0,
      uppercut: 0,
      hammer: 0,
      flurry: 0,
      super: 0,
    },
    landedByKind: {
      jab: 0,
      hook: 0,
      cross: 0,
      sweep: 0,
      uppercut: 0,
      hammer: 0,
      flurry: 0,
      super: 0,
    },
    damageDealt: 0,
    countersLanded: 0,
    crossInterrupts: 0,
    weaknessHits: 0,
    resistedHits: 0,
    guardBreaks: 0,
    guardBypasses: 0,
    blocks: 0,
    parries: 0,
    blockTimeMs: 0,
    dodges: 0,
    perfectDodges: 0,
    whiffDodges: 0,
    flurryOpportunities: 0,
    punishConversions: 0,
    reactionSumMs: 0,
    reactionSamples: 0,
    feints: 0,
    baitedDodges: 0,
    dodgeCatches: 0,
    overheatSwings: 0,
    maxCombo: 0,
    psiDrained: 0,
    supersLanded: 0,
  };
}

function createFighter(
  side: 0 | 1,
  chassisId: BotId,
  headId: BotId,
  isAi: boolean,
): FighterState {
  const stats = getEffectiveStats(chassisId);
  return {
    side,
    chassisId,
    headId,
    isAi,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    pressure: 20,
    headPopsScored: 0,
    action: 'idle',
    actionTimerMs: 0,
    actionDurationMs: 0,
    actionHitApplied: false,
    flurryHitsApplied: 0,
    flurryStep: 0,
    dodgeCooldownMs: 0,
    perfectDodgeTimerMs: 0,
    whiffDodgeTimerMs: 0,
    feintBaitTimerMs: 0,
    nextAttackUndodgeable: false,
    currentAttackUndodgeable: false,
    counterWindowMs: 0,
    comboCount: 0,
    comboDecayMs: 0,
    lastAttackKind: null,
    repeatAttackCount: 0,
    repeatDecayMs: 0,
    currentAttackStale: 0,
    currentAttackMixup: false,
    rapidSwingCount: 0,
    rapidSwingDecayMs: 0,
    currentAttackOverheat: 0,
    blockHeldMs: 0,
    parryCooldownMs: 0,
    extraRecoverMs: 0,
    consecutiveHitsTaken: 0,
    hitstunDecayMs: 0,
    hurtFlashMs: 0,
    resistFlashMs: 0,
    telegraphFlashMs: 0,
    telegraphKind: 'none',
    waistLean: 0,
    guardRaise: 0,
    armJabExt: 0,
    armHookExt: 0,
    armCrossExt: 0,
    armSweepExt: 0,
    armUpperExt: 0,
    armHammerExt: 0,
    headTilt: 0,
    headSpringVel: 0,
    fluidPulse: 0,
    bobPhase: side === 0 ? 0 : Math.PI * 0.7,
    gagTimerMs: 0,
  };
}

export function createMatch(
  mode: GameMode,
  p1Chassis: BotId,
  p1Head: BotId,
  p2Chassis: BotId,
  p2Head: BotId,
  arenaId: ArenaId = 'workbench',
): MatchState {
  return {
    mode,
    arenaId,
    round: 1,
    maxRounds: MAX_ROUNDS,
    roundTimeMs: ROUND_DURATION_MS,
    suddenDeath: false,
    phase: 'ready_banner',
    phaseTimerMs: 1450,
    bannerText: 'ROUND 1',
    bannerSubtext: 'PRIMING HYDRAULICS...',
    fighters: [
      createFighter(0, p1Chassis, p1Head, false),
      createFighter(1, p2Chassis, p2Head, mode === 'arcade' || mode === 'practice'),
    ],
    particles: [],
    callouts: [],
    hitStopMs: 0,
    slowMoMs: 0,
    shakeMs: 0,
    shakeIntensity: 0,
    flashAlpha: 0,
    flashColor: '#FFFFFF',
    scoreboardFlipTimerMs: [0, 0],
    totalElapsedMs: 0,
    perfectDodges: [0, 0],
    supersLanded: [0, 0],
    boutStats: [createEmptyBoutStats(), createEmptyBoutStats()],
    result: null,
  };
}

interface TraitEvaluation {
  multiplier: number;
  outcome: 'normal' | 'resist' | 'weak';
  callout?: string;
  blockInstantSuperPop?: boolean;
  pierced?: boolean;
  recoilDamage?: number;
}

function evaluateBotTrait(
  defender: FighterState,
  attacker: FighterState,
  kind: PunchKind,
  isCounter: boolean,
  wasGuarding: boolean,
): TraitEvaluation {
  const trait = BOT_ROSTER[defender.chassisId].trait;

  switch (trait.id) {
    case 'chrome-shell': // Toast-O-Tron: Strong vs Raw Jabs; Weak vs Uppercuts & Hammer Slams
      if (kind === 'jab' && !isCounter) {
        return { multiplier: 0.6, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'uppercut') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout, pierced: true };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'rubber-bounce': // Plunger-Pal: Strong vs Raw Uppercuts & Raw Hammers; Weak vs Jabs, Flurries & Body Hooks
      if ((kind === 'uppercut' || kind === 'hammer') && !isCounter && !wasGuarding) {
        return { multiplier: 0.58, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hook') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'jab' || kind === 'flurry') {
        return {
          multiplier: 1.25,
          outcome: 'weak',
          callout: isCounter || attacker.comboCount >= 2 ? trait.weakCallout : undefined,
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'hydro-sponge': // Sponge-Slinger: Strong vs Hydro-Supers & Raw Hammers; Weak vs Body Hooks & Uppercuts
      if (kind === 'super') {
        const survivesInstantPop = defender.hp > defender.maxHp * 0.45;
        return {
          multiplier: 0.5,
          outcome: 'resist',
          callout: trait.resistCallout,
          blockInstantSuperPop: survivesInstantPop,
        };
      }
      if (kind === 'hammer' && !isCounter && !wasGuarding) {
        return { multiplier: 0.6, outcome: 'resist', callout: 'FOAM CUSHION!' };
      }
      if (kind === 'hook') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'uppercut') {
        return { multiplier: 1.25, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'torque-clutch': // Drill-Bit: Strong vs Raw Jabs & Body Hooks; Weak vs Uppercuts & Dodge Counters
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.62, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'uppercut') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (isCounter) {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'whirl-blades': // Blender-Bruiser: Strong vs Raw Jabs & Raw Body Hooks; Weak vs Dodge Counters, Flurries & Hammer Slams
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.58, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.3, outcome: 'weak', callout: 'LID SMASHED!', pierced: true };
      }
      if (isCounter) {
        return { multiplier: 1.35, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'iron-carapace': // Claw-Cruncher: Strong vs Jabs & Guard Chip; Weak vs Body Hooks, Hammer Slams & Guard-Cracking Uppercuts
      if (kind === 'hammer') {
        return {
          multiplier: 1.35,
          outcome: 'weak',
          callout: trait.weakCallout,
          pierced: true,
        };
      }
      if (kind === 'hook') {
        return {
          multiplier: 1.3,
          outcome: 'weak',
          callout: wasGuarding ? 'GUARD BYPASS!' : trait.weakCallout,
        };
      }
      if (wasGuarding && (kind === 'uppercut' || kind === 'super')) {
        return { multiplier: 1.35, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'jab' && !isCounter) {
        return { multiplier: 0.65, outcome: 'resist', callout: trait.resistCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'polarity-repel': // Magnet-Head: Strong vs Raw Uppercuts & Raw Hammers; Weak vs Fast Jabs, Flurries, Body Hooks & Supers
      if ((kind === 'uppercut' || kind === 'hammer') && !isCounter && !wasGuarding) {
        return { multiplier: 0.55, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hook') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'jab' || kind === 'flurry') {
        return {
          multiplier: 1.25,
          outcome: 'weak',
          callout: isCounter || attacker.comboCount >= 2 ? trait.weakCallout : undefined,
        };
      }
      if (kind === 'super') {
        return { multiplier: 1.15, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'caffeine-rush': // Espresso-Bot: Strong vs Raw Uppercuts & Raw Body Hooks; Weak vs Fast Jabs, Flurries & Hammer Slams
      if ((kind === 'uppercut' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.62, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout, pierced: true };
      }
      if (kind === 'jab' || kind === 'flurry') {
        return {
          multiplier: 1.25,
          outcome: 'weak',
          callout: isCounter || attacker.comboCount >= 2 ? trait.weakCallout : undefined,
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'sugar-shell': // Gumball-Bot: Strong vs Raw Jabs & Raw Hammer Slams; Weak vs Body Hooks & Dodge Counters
      if ((kind === 'jab' || kind === 'hammer') && !isCounter && !wasGuarding) {
        return { multiplier: 0.6, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hook') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (isCounter) {
        return { multiplier: 1.35, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'mech-overdrive': // Weird Guy Mech: Strong vs Raw Jabs & Uppercuts (-48%); Weak vs Body Hooks, Hammer Slams & Counters
      if ((kind === 'jab' || kind === 'uppercut') && !isCounter && !wasGuarding) {
        return { multiplier: 0.52, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.25, outcome: 'weak', callout: trait.weakCallout, pierced: true };
      }
      if (kind === 'hook') {
        return { multiplier: 1.22, outcome: 'weak', callout: trait.weakCallout };
      }
      if (isCounter) {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'precision-brace': // Robo-Boxer: Strong vs Raw Uppercuts & Body Hooks; Weak vs Fast Jabs, Flurries & Counters
      if ((kind === 'uppercut' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.6, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'jab' || kind === 'flurry') {
        return {
          multiplier: 1.25,
          outcome: 'weak',
          callout: isCounter || attacker.comboCount >= 2 ? trait.weakCallout : undefined,
        };
      }
      if (isCounter) {
        return { multiplier: 1.25, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'spring-tail': // Kangaroo-Bot: Strong vs Raw Jabs & Body Hooks; Weak vs Uppercuts & Hammer Slams
      if (kind === 'uppercut') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.25, outcome: 'weak', callout: trait.weakCallout, pierced: true };
      }
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.62, outcome: 'resist', callout: trait.resistCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'titan-pressure': // Pressure-King: Strong vs Raw Jabs, Uppercuts & Hooks; Weak vs Counters, Flurries, Hammer Slams & Supers
      if (kind === 'hammer') {
        return { multiplier: 1.25, outcome: 'weak', callout: 'ARMOR PIERCE!', pierced: true };
      }
      if (!isCounter && kind !== 'super' && !((kind === 'hook' || kind === 'sweep') && wasGuarding)) {
        return { multiplier: 0.62, outcome: 'resist', callout: trait.resistCallout };
      }
      if (isCounter) {
        return { multiplier: 1.4, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'super') {
        return { multiplier: 1.1, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'prickly-thorns': // Cactus-Jack: Strong vs Raw Jabs (2-HP Thorn Recoil); Weak vs Body Hooks & Hydro-Sweeps
      if (kind === 'jab' && !isCounter && !wasGuarding) {
        return {
          multiplier: 0.65,
          outcome: 'resist',
          callout: trait.resistCallout,
          recoilDamage: 2,
        };
      }
      if (kind === 'hook' || kind === 'sweep') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'blinding-flash': // Lamp-Champ: Strong vs Hammer Slams; Weak vs Piston Crosses & Body Hooks
      if (kind === 'hammer' && !isCounter && !wasGuarding) {
        return { multiplier: 0.55, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'cross' || kind === 'hook') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'radiation-shield': // Microwave-Mike: Strong vs Body Hooks & Supers; Weak vs Hammer Slams & Piston Crosses
      if (kind === 'super') {
        const survivesInstantPop = defender.hp > defender.maxHp * 0.45;
        return {
          multiplier: 0.55,
          outcome: 'resist',
          callout: trait.resistCallout,
          blockInstantSuperPop: survivesInstantPop,
        };
      }
      if (kind === 'hook' && !isCounter) {
        return { multiplier: 0.55, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hammer' || kind === 'cross') {
        return {
          multiplier: 1.35,
          outcome: 'weak',
          callout: trait.weakCallout,
          pierced: kind === 'hammer',
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'turbo-draft': // Fan-Fury: Strong vs Crosses & Hydro-Sweeps; Weak vs Uppercuts & Hammer Slams
      if ((kind === 'cross' || kind === 'sweep') && !isCounter && !wasGuarding) {
        return { multiplier: 0.6, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'uppercut' || kind === 'hammer') {
        return {
          multiplier: 1.3,
          outcome: 'weak',
          callout: trait.weakCallout,
          pierced: kind === 'hammer',
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'clockwork-spring': // Clock-Knocker: Strong vs Jabs & Hydro-Sweeps; Weak vs Piston Crosses & Counters
      if ((kind === 'jab' || kind === 'sweep') && !isCounter && !wasGuarding) {
        return { multiplier: 0.6, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'cross' || isCounter) {
        return { multiplier: 1.35, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'cryo-armor': // Fridge-Freezer: Strong vs Hooks & Uppercuts; Weak vs Sweeps, Hammers & Supers
      if ((kind === 'hook' || kind === 'uppercut') && !isCounter && !wasGuarding) {
        return { multiplier: 0.58, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'sweep' || kind === 'hammer' || kind === 'super') {
        return {
          multiplier: 1.32,
          outcome: 'weak',
          callout: trait.weakCallout,
          pierced: kind === 'hammer',
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'suction-vortex': // Vacuum-Vortex: Strong vs Raw Jabs & Crosses; Weak vs Body Hooks & Uppercuts
      if ((kind === 'jab' || kind === 'cross') && !isCounter && !wasGuarding) {
        return { multiplier: 0.68, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hook' || kind === 'uppercut') {
        return { multiplier: 1.28, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'kernel-pop': // Popcorn-Popper: Strong vs Hammers & Uppercuts; Weak vs Hydro-Sweeps & Jabs
      if ((kind === 'hammer' || kind === 'uppercut') && !isCounter && !wasGuarding) {
        return { multiplier: 0.66, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'sweep' || kind === 'jab') {
        return { multiplier: 1.26, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'pixel-read': // Arcade-Ace: Strong vs Raw Hooks & Sweeps; Weak vs Crosses, Counters & Flurries
      if ((kind === 'hook' || kind === 'sweep') && !isCounter && !wasGuarding) {
        return { multiplier: 0.64, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'cross' || isCounter || kind === 'flurry') {
        return { multiplier: 1.28, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'spin-drum': // Wash-Whirl: Strong vs Jabs, Crosses & Flurries; Weak vs Hooks, Hammers & Supers
      if ((kind === 'jab' || kind === 'cross' || kind === 'flurry') && !isCounter && !wasGuarding) {
        return { multiplier: 0.65, outcome: 'resist', callout: trait.resistCallout };
      }
      if (kind === 'hook' || kind === 'hammer' || kind === 'super') {
        return {
          multiplier: 1.28,
          outcome: 'weak',
          callout: trait.weakCallout,
          pierced: kind === 'hammer',
        };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'forged-iron': // Anvil-Tron: Strong vs Raw Jabs, Sweeps & Hooks; Weak vs Counters, Crosses & Uppercuts
      if ((kind === 'jab' || kind === 'sweep' || kind === 'hook') && !isCounter && !wasGuarding) {
        return { multiplier: 0.62, outcome: 'resist', callout: trait.resistCallout };
      }
      if (isCounter || kind === 'cross' || kind === 'uppercut') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      return { multiplier: 1, outcome: 'normal' };

    case 'apex-overdrive': // Mega-Hydron (Final Boss): Strong vs Raw Jabs/Crosses/Hooks & High-HP Supers; Weak vs Counters, Sweeps & Hammers
      if (kind === 'super') {
        const survivesInstantPop = defender.hp > defender.maxHp * 0.35;
        return {
          multiplier: survivesInstantPop ? 0.65 : 1.15,
          outcome: survivesInstantPop ? 'resist' : 'weak',
          callout: survivesInstantPop ? trait.resistCallout : trait.weakCallout,
          blockInstantSuperPop: survivesInstantPop,
        };
      }
      if (isCounter) {
        return { multiplier: 1.4, outcome: 'weak', callout: trait.weakCallout };
      }
      if (kind === 'hammer') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout, pierced: true };
      }
      if (kind === 'sweep') {
        return { multiplier: 1.3, outcome: 'weak', callout: trait.weakCallout };
      }
      if ((kind === 'jab' || kind === 'cross' || kind === 'hook') && !wasGuarding) {
        return { multiplier: 0.52, outcome: 'resist', callout: trait.resistCallout };
      }
      return { multiplier: 1, outcome: 'normal' };
  }
}

export type VfxEvent =
  | ['b', number, number, string, number, 'spark' | 'droplet' | 'star']
  | ['p', number, number, string]
  | ['u', number, number, number]
  | ['l', number, number, number]
  | ['t', number, number, number]
  | ['g', number, number, number]
  | ['c', string, string | undefined, number, number, string, string, number];

export class MatchEngine {
  public state: MatchState;
  private ai: AiController;
  private lastCountdownSec = 11;
  private stepCount = 0;
  private feintNeedsBlockRelease: [boolean, boolean] = [false, false];
  private lockOnElapsedMs: [number, number] = [0, 0];
  private pendingReactionMs: [number, number] = [0, 0];
  public onRoundBreak?: (state: MatchState) => void;
  public onMatchEnd?: (state: MatchState) => void;
  public onVfx?: (ev: VfxEvent) => void;

  constructor(initialState: MatchState, aiController?: AiController) {
    this.state = initialState;
    this.ai = aiController ?? new PunchOutAI();
    this.ai.reset();
  }

  private recordReaction(side: 0 | 1, elapsedMs: number, minMs = 75): void {
    if (this.state.phase !== 'fighting') return;
    if (elapsedMs < minMs || elapsedMs > 460) return;
    const bout = this.state.boutStats[side];
    bout.reactionSumMs += Math.round(elapsedMs);
    bout.reactionSamples += 1;
  }

  private commitPendingReaction(side: 0 | 1): void {
    const ms = this.pendingReactionMs[side];
    if (ms > 0) {
      this.recordReaction(side, ms, 75);
      this.pendingReactionMs[side] = 0;
    }
  }

  private grantFlurryWindow(f: FighterState, durationMs: number): void {
    if (f.perfectDodgeTimerMs <= 0) {
      this.state.boutStats[f.side].flurryOpportunities += 1;
      this.lockOnElapsedMs[f.side] = 0;
    }
    f.perfectDodgeTimerMs = Math.max(f.perfectDodgeTimerMs, durationMs);
    f.nextAttackUndodgeable = true;
  }

  private addPressure(f: FighterState, amount: number): void {
    const prev = f.pressure;
    f.pressure = Math.min(100, f.pressure + amount);
    if (prev < 100 && f.pressure >= 100 && !f.isAi) {
      sound.playSuperReady();
    }
  }

  public startNextRound(): void {
    const s = this.state;
    this.lastCountdownSec = 11;
    this.feintNeedsBlockRelease = [false, false];
    this.lockOnElapsedMs = [0, 0];
    this.pendingReactionMs = [0, 0];
    const isTiedAfter3 =
      s.round >= s.maxRounds && s.fighters[0].headPopsScored === s.fighters[1].headPopsScored;

    if (isTiedAfter3) {
      s.suddenDeath = true;
      s.round = s.maxRounds + 1;
      s.roundTimeMs = 45_000;
      s.bannerText = 'SUDDEN DEATH!';
      s.bannerSubtext = 'NEXT HEAD-POP TAKES THE BELT!';
    } else {
      s.round += 1;
      s.roundTimeMs = ROUND_DURATION_MS;
      s.bannerText = `ROUND ${s.round}`;
      s.bannerSubtext =
        s.round === s.maxRounds ? 'FINAL ROUND — FULL PRESSURE!' : 'HANDS UP, PISTONS READY!';
    }

    for (const f of s.fighters) {
      const recover = Math.round((f.maxHp - f.hp) * 0.45);
      f.hp = Math.min(f.maxHp, f.hp + recover);
      f.action = 'idle';
      f.actionTimerMs = 0;
      f.actionDurationMs = 0;
      f.flurryHitsApplied = 0;
      f.flurryStep = 0;
      f.headTilt = 0;
      f.headSpringVel = 0;
      f.counterWindowMs = 0;
      f.perfectDodgeTimerMs = 0;
      f.whiffDodgeTimerMs = 0;
      f.feintBaitTimerMs = 0;
      f.nextAttackUndodgeable = false;
      f.currentAttackUndodgeable = false;
      f.comboCount = 0;
      f.comboDecayMs = 0;
      f.lastAttackKind = null;
      f.repeatAttackCount = 0;
      f.repeatDecayMs = 0;
      f.currentAttackStale = 0;
      f.currentAttackMixup = false;
      f.rapidSwingCount = 0;
      f.rapidSwingDecayMs = 0;
      f.currentAttackOverheat = 0;
      f.blockHeldMs = 0;
      f.dodgeCooldownMs = 0;
      f.parryCooldownMs = 0;
      f.telegraphKind = 'none';
      f.telegraphFlashMs = 0;
      f.extraRecoverMs = 0;
      f.consecutiveHitsTaken = 0;
      f.hitstunDecayMs = 0;
      if (s.suddenDeath) {
        f.pressure = Math.max(f.pressure, 65);
      }
    }

    s.phase = 'ready_banner';
    s.phaseTimerMs = 1450;
    this.ai.reset();
    sound.playBell(2);
    sound.startMusic(s.round >= s.maxRounds || s.suddenDeath ? 'intense' : 'fight');
  }

  public step(rawDtMs: number, p1Input: FighterInput, p2Input: FighterInput): void {
    const s = this.state;
    const clampedDt = Math.min(rawDtMs, 40);

    s.flashAlpha = Math.max(0, s.flashAlpha - clampedDt * 0.0028);
    if (s.shakeMs > 0) s.shakeMs = Math.max(0, s.shakeMs - clampedDt);
    for (let i = 0; i < 2; i++) {
      if (s.scoreboardFlipTimerMs[i] > 0) {
        s.scoreboardFlipTimerMs[i] = Math.max(0, s.scoreboardFlipTimerMs[i] - clampedDt);
      }
    }

    this.updateParticles(clampedDt);
    this.updateCallouts(clampedDt);

    if (s.hitStopMs > 0) {
      s.hitStopMs = Math.max(0, s.hitStopMs - clampedDt);
      return;
    }

    let dt = clampedDt;
    if (s.slowMoMs > 0) {
      s.slowMoMs = Math.max(0, s.slowMoMs - clampedDt);
      dt = clampedDt * 0.34;
    }

    if (s.phase === 'ready_banner') {
      s.phaseTimerMs -= clampedDt;
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      if (s.phaseTimerMs <= 420 && s.bannerText !== 'FIGHT!') {
        s.bannerText = 'FIGHT!';
        s.bannerSubtext = '';
        sound.playBell(2);
        sound.playFightHorn();
      }
      if (s.phaseTimerMs <= 0) {
        s.phase = 'fighting';
      }
      return;
    }

    if (s.phase === 'head_pop_pause') {
      s.phaseTimerMs -= clampedDt;
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      if (s.phaseTimerMs <= 0) {
        this.recoverFromHeadPop();
      }
      return;
    }

    if (s.phase === 'round_end' || s.phase === 'match_end') {
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      return;
    }

    s.totalElapsedMs += dt;
    s.roundTimeMs = Math.max(0, s.roundTimeMs - dt);

    const secsLeft = Math.ceil(s.roundTimeMs / 1000);
    if (secsLeft <= 10 && secsLeft > 0 && secsLeft < this.lastCountdownSec) {
      this.lastCountdownSec = secsLeft;
      sound.playCountdownTick(secsLeft);
    }

    for (const side of [0, 1] as const) {
      if (s.fighters[side].perfectDodgeTimerMs > 0) {
        this.lockOnElapsedMs[side] += dt;
      } else {
        this.lockOnElapsedMs[side] = 0;
      }
    }

    const inputs: [FighterInput, FighterInput] = [
      p1Input,
      s.fighters[1].isAi
        ? this.ai.update(dt, s.fighters[1], s.fighters[0], s)
        : p2Input,
    ];

    if ((this.stepCount++ & 1) === 0) {
      this.updateFighter(0, dt, inputs[0], s.fighters[1]);
      this.updateFighter(1, dt, inputs[1], s.fighters[0]);
    } else {
      this.updateFighter(1, dt, inputs[1], s.fighters[0]);
      this.updateFighter(0, dt, inputs[0], s.fighters[1]);
    }

    this.updateFighterVisuals(s.fighters[0], dt);
    this.updateFighterVisuals(s.fighters[1], dt);

    if (s.phase === 'fighting' && s.roundTimeMs <= 0) {
      this.handleRoundTimeUp();
    }
  }

  /**
   * Advances purely visual timers, fighter spring/lerp animations, particles, and callouts
   * at full 60 FPS on online guests between authoritative Host snapshots.
   */
  public stepGuestVisuals(rawDtMs: number): void {
    const s = this.state;
    const clampedDt = Math.min(rawDtMs, 40);

    s.flashAlpha = Math.max(0, s.flashAlpha - clampedDt * 0.0028);
    if (s.shakeMs > 0) s.shakeMs = Math.max(0, s.shakeMs - clampedDt);
    for (let i = 0; i < 2; i++) {
      if (s.scoreboardFlipTimerMs[i] > 0) {
        s.scoreboardFlipTimerMs[i] = Math.max(0, s.scoreboardFlipTimerMs[i] - clampedDt);
      }
    }

    this.updateParticles(clampedDt);
    this.updateCallouts(clampedDt);

    if (s.hitStopMs > 0) {
      s.hitStopMs = Math.max(0, s.hitStopMs - clampedDt);
      return;
    }

    let dt = clampedDt;
    if (s.slowMoMs > 0) {
      s.slowMoMs = Math.max(0, s.slowMoMs - clampedDt);
      dt = clampedDt * 0.34;
    }

    if (s.phase === 'ready_banner' || s.phase === 'head_pop_pause') {
      s.phaseTimerMs = Math.max(0, s.phaseTimerMs - clampedDt);
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      return;
    }

    if (s.phase === 'round_end' || s.phase === 'match_end') {
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      return;
    }

    s.totalElapsedMs += dt;
    s.roundTimeMs = Math.max(0, s.roundTimeMs - dt);

    for (const f of s.fighters) {
      if (f.hurtFlashMs > 0) f.hurtFlashMs = Math.max(0, f.hurtFlashMs - dt);
      if (f.resistFlashMs > 0) f.resistFlashMs = Math.max(0, f.resistFlashMs - dt);
      if (f.telegraphFlashMs > 0) f.telegraphFlashMs = Math.max(0, f.telegraphFlashMs - dt);
      if (f.perfectDodgeTimerMs > 0) f.perfectDodgeTimerMs = Math.max(0, f.perfectDodgeTimerMs - dt);
      if (f.counterWindowMs > 0) f.counterWindowMs = Math.max(0, f.counterWindowMs - dt);
      if (f.gagTimerMs > 0) f.gagTimerMs = Math.max(0, f.gagTimerMs - dt);
      if (f.actionTimerMs > 0) f.actionTimerMs = Math.max(0, f.actionTimerMs - dt);
    }

    this.updateFighterVisuals(s.fighters[0], dt);
    this.updateFighterVisuals(s.fighters[1], dt);
  }

  private updateFighter(
    side: 0 | 1,
    dt: number,
    input: FighterInput,
    opp: FighterState,
  ): void {
    const f = this.state.fighters[side];

    f.dodgeCooldownMs = Math.max(0, f.dodgeCooldownMs - dt);
    const hadPerfectWindow = f.perfectDodgeTimerMs > 0;
    f.perfectDodgeTimerMs = Math.max(0, f.perfectDodgeTimerMs - dt);
    if (hadPerfectWindow && f.perfectDodgeTimerMs === 0) {
      if (f.whiffDodgeTimerMs === 0) f.nextAttackUndodgeable = false;
      this.lockOnElapsedMs[side] = 0;
    }
    const hadWhiffWindow = f.whiffDodgeTimerMs > 0;
    f.whiffDodgeTimerMs = Math.max(0, f.whiffDodgeTimerMs - dt);
    if (hadWhiffWindow && f.whiffDodgeTimerMs === 0 && f.perfectDodgeTimerMs === 0) {
      f.nextAttackUndodgeable = false;
    }
    f.feintBaitTimerMs = Math.max(0, f.feintBaitTimerMs - dt);
    f.counterWindowMs = Math.max(0, f.counterWindowMs - dt);
    f.parryCooldownMs = Math.max(0, f.parryCooldownMs - dt);
    f.hurtFlashMs = Math.max(0, f.hurtFlashMs - dt);
    f.resistFlashMs = Math.max(0, f.resistFlashMs - dt);
    f.telegraphFlashMs = Math.max(0, f.telegraphFlashMs - dt);
    f.gagTimerMs = Math.max(0, f.gagTimerMs - dt);

    if (!input.blockHeld) {
      this.feintNeedsBlockRelease[side] = false;
    }

    if (f.comboDecayMs > 0) {
      f.comboDecayMs = Math.max(0, f.comboDecayMs - dt);
      if (f.comboDecayMs === 0) f.comboCount = 0;
    }

    if (f.repeatDecayMs > 0) {
      f.repeatDecayMs = Math.max(0, f.repeatDecayMs - dt);
      if (f.repeatDecayMs === 0) {
        f.repeatAttackCount = 0;
        f.lastAttackKind = null;
      }
    }

    if (f.rapidSwingDecayMs > 0) {
      f.rapidSwingDecayMs = Math.max(0, f.rapidSwingDecayMs - dt);
      if (f.rapidSwingDecayMs === 0) {
        f.rapidSwingCount = 0;
      }
    }

    if (f.hitstunDecayMs > 0) {
      f.hitstunDecayMs = Math.max(0, f.hitstunDecayMs - dt);
      if (f.hitstunDecayMs === 0) {
        f.consecutiveHitsTaken = 0;
      }
    }

    if (f.action === 'block') {
      f.blockHeldMs += dt;
      if (this.state.phase === 'fighting') {
        this.state.boutStats[f.side].blockTimeMs += dt;
      }
    }

    if (this.state.suddenDeath) {
      f.pressure = Math.min(100, f.pressure + dt * 0.008);
    }

    if (f.action !== 'idle' && f.action !== 'block') {
      f.actionTimerMs += dt;

      if (
        (f.action === 'jab_active' ||
          f.action === 'hook_active' ||
          f.action === 'cross_active' ||
          f.action === 'sweep_active' ||
          f.action === 'uppercut_active' ||
          f.action === 'hammer_active' ||
          f.action === 'super_active') &&
        !f.actionHitApplied &&
        f.actionTimerMs >= 16
      ) {
        f.actionHitApplied = true;
        const kind: PunchKind =
          f.action === 'super_active'
            ? 'super'
            : f.action === 'hammer_active'
              ? 'hammer'
              : f.action === 'uppercut_active'
                ? 'uppercut'
                : f.action === 'sweep_active'
                  ? 'sweep'
                  : f.action === 'cross_active'
                    ? 'cross'
                    : f.action === 'hook_active'
                      ? 'hook'
                      : 'jab';
        this.resolvePunchHit(f, opp, kind);
        if (this.state.phase !== 'fighting') return;
      } else if (f.action === 'flurry_active') {
        // Automatic 3-Hit Piston Flurry: 3 rapid alternating strikes!
        const hitTimes = [16, 105, 195];
        if (
          f.flurryHitsApplied < 3 &&
          f.actionTimerMs >= hitTimes[f.flurryHitsApplied]
        ) {
          f.flurryHitsApplied += 1;
          f.flurryStep = f.flurryHitsApplied;
          this.resolvePunchHit(f, opp, 'flurry', f.flurryHitsApplied as 1 | 2 | 3);
          if (this.state.phase !== 'fighting') return;
        }
      }

      if (f.actionTimerMs >= f.actionDurationMs) {
        this.finishAction(f);
      }
    }

    // Block-Cancel Feint (Pump-Fake): tap Block (S) mid-windup on Hook/Sweep/Uppercut/Hammer to bait Dodges!
    // Requires a fresh Block press if the player was still holding Block when launching the attack.
    const feintCostPsi = getFeintParams(f.chassisId).costPsi;
    const canFeintCancel =
      (f.action === 'hook_windup' ||
        f.action === 'sweep_windup' ||
        f.action === 'uppercut_windup' ||
        f.action === 'hammer_windup') &&
      input.blockHeld &&
      !this.feintNeedsBlockRelease[side] &&
      f.actionTimerMs >= 55 &&
      f.actionTimerMs <= f.actionDurationMs * 0.82 &&
      f.pressure >= feintCostPsi &&
      !f.currentAttackUndodgeable;

    if (canFeintCancel) {
      this.startFeintCancel(f);
      return;
    }

    const canSlipOutOfHitstun =
      f.action === 'hitstun' &&
      input.dodgePressed &&
      f.dodgeCooldownMs <= 0 &&
      f.actionDurationMs - f.actionTimerMs <= 45;

    const canAct =
      f.action === 'idle' ||
      f.action === 'block' ||
      canSlipOutOfHitstun ||
      (f.action === 'dodge' &&
        (f.perfectDodgeTimerMs > 0 || f.whiffDodgeTimerMs > 0) &&
        (input.jabPressed ||
          input.hookPressed ||
          input.crossPressed ||
          input.sweepPressed ||
          input.uppercutPressed ||
          input.hammerPressed));

    if (!canAct) return;

    if (input.dodgePressed && f.dodgeCooldownMs <= 0 && f.action !== 'dodge') {
      if (f.action === 'block') {
        this.exitBlock(f);
        f.action = 'idle';
        return;
      }
      this.pendingReactionMs[side] =
        opp.action === 'jab_windup' ||
        opp.action === 'cross_windup' ||
        opp.action === 'hook_windup'
          ? opp.actionTimerMs
          : 0;
      this.startDodge(f);
      return;
    }

    if (input.hammerPressed) {
      this.pendingReactionMs[side] = 0;
      this.feintNeedsBlockRelease[side] = input.blockHeld;
      this.startHammerSlam(f);
      return;
    }

    if (input.uppercutPressed) {
      this.pendingReactionMs[side] = 0;
      this.feintNeedsBlockRelease[side] = input.blockHeld;
      if (f.pressure >= 100) {
        this.startSuperUppercut(f);
      } else {
        this.startUppercut(f);
      }
      return;
    }

    if (input.sweepPressed) {
      this.pendingReactionMs[side] = 0;
      this.feintNeedsBlockRelease[side] = input.blockHeld;
      this.startHydroSweep(f);
      return;
    }

    if (input.crossPressed) {
      this.pendingReactionMs[side] = opp.action.endsWith('_windup') ? opp.actionTimerMs : 0;
      this.startPistonCross(f);
      return;
    }

    if (input.hookPressed) {
      this.pendingReactionMs[side] = 0;
      this.feintNeedsBlockRelease[side] = input.blockHeld;
      this.startBodyHook(f);
      return;
    }

    if (input.jabPressed) {
      this.pendingReactionMs[side] = 0;
      // Automatic 3-Hit Piston Flurry when you Jab during Lock-On (Crushers use fast Undodgeable Hammers/Uppercuts instead!)
      if (f.perfectDodgeTimerMs > 0 && usesJabFlurry(f.chassisId)) {
        this.startPistonFlurry(f);
      } else {
        this.startJab(f);
      }
      return;
    }

    if (input.blockHeld) {
      if (f.action !== 'block') {
        this.pendingReactionMs[side] =
          opp.action === 'jab_windup' || opp.action === 'cross_windup'
            ? opp.actionTimerMs
            : 0;
        f.action = 'block';
        f.blockHeldMs = 0;
      }
    } else if (f.action === 'block') {
      this.pendingReactionMs[side] = 0;
      this.exitBlock(f);
      f.action = 'idle';
    }
  }

  private exitBlock(f: FighterState): void {
    if (f.action === 'block' || f.blockHeldMs > 0) {
      // Brief cooldown prevents mashing Block to fish for free Parries and stops instant Block -> Dodge baiting
      f.parryCooldownMs = Math.max(f.parryCooldownMs, 260);
      f.dodgeCooldownMs = Math.max(f.dodgeCooldownMs, 135);
      f.blockHeldMs = 0;
    }
  }

  private isLavaRageActive(f: FighterState): boolean {
    return f.chassisId === 'weird-guy-mech' && f.hp > 0 && f.hp <= f.maxHp * 0.4;
  }

  private checkLavaRageTrigger(defender: FighterState, prevHp: number): void {
    const threshold = defender.maxHp * 0.4;
    if (
      defender.chassisId === 'weird-guy-mech' &&
      prevHp > threshold &&
      defender.hp > 0 &&
      defender.hp <= threshold
    ) {
      const fxX = defender.side === 0 ? 355 : 605;
      this.spawnBurst(fxX, 240, '#F97316', 18, 'spark');
      this.spawnBurst(fxX, 230, '#FACC15', 12, 'star');
      this.spawnCallout(
        '🔥 LAVA RAGE!',
        'NOT WEIRD! +15% DMG & SPEED!',
        fxX,
        180,
        '#FED7AA',
        '#9A3412',
        1.14,
      );
    }
  }

  private computeAttackWindup(f: FighterState, baseWindupMs: number, kind: PunchKind): number {
    const penalty = this.prepareAttackLaunch(f, kind);
    const rageScale = this.isLavaRageActive(f) ? 0.9 : 1;
    const crusherLockOnScale =
      getBotArchetype(f.chassisId) === 'crusher' &&
      f.currentAttackUndodgeable &&
      (kind === 'uppercut' || kind === 'hammer')
        ? 0.72
        : 1;
    return Math.round(baseWindupMs * rageScale * crusherLockOnScale) + penalty;
  }

  private prepareAttackLaunch(f: FighterState, kind: PunchKind): number {
    this.state.boutStats[f.side].thrownByKind[kind] += 1;
    const hadFlurryWindow = f.perfectDodgeTimerMs > 0;
    const isDodgeCounter = hadFlurryWindow || f.whiffDodgeTimerMs > 0;
    if (hadFlurryWindow) {
      const elapsed = this.lockOnElapsedMs[f.side];
      if (kind === 'flurry' || kind === 'super' || elapsed <= 380) {
        this.state.boutStats[f.side].punishConversions += 1;
        this.recordReaction(f.side, elapsed, 45);
      }
      this.lockOnElapsedMs[f.side] = 0;
    }
    this.exitBlock(f);
    f.perfectDodgeTimerMs = 0;
    f.whiffDodgeTimerMs = 0;
    f.currentAttackUndodgeable = f.nextAttackUndodgeable;
    f.nextAttackUndodgeable = false;
    f.extraRecoverMs = 0;

    if (kind === 'flurry' || kind === 'super') {
      f.currentAttackStale = 0;
      f.currentAttackMixup = false;
      f.currentAttackOverheat = 0;
      f.repeatAttackCount = 0;
      f.lastAttackKind = null;
      f.repeatDecayMs = 0;
      f.rapidSwingCount = 0;
      f.rapidSwingDecayMs = 0;
      return 0;
    }

    // Hydraulic Overheat & PSI Venting: strict 3rd-swing Overheat stops button mashing (4th only for Weird Guy Mech boss!)
    const isWeirdMech = f.chassisId === 'weird-guy-mech';
    const waterCooled = hasCooledHydraulics(f.chassisId);
    const overheatStart = getOverheatStartSwing(f.chassisId);
    let windupPenaltyMs = 0;
    const isCrusherHeavy =
      getBotArchetype(f.chassisId) === 'crusher' && (kind === 'uppercut' || kind === 'hammer');
    if (isDodgeCounter) {
      f.rapidSwingCount = 1;
      f.rapidSwingDecayMs = 1650;
      f.currentAttackOverheat = 0;
    } else {
      f.rapidSwingCount = f.rapidSwingDecayMs > 0 ? Math.min(7, f.rapidSwingCount + 1) : 1;
      f.rapidSwingDecayMs = 1650;
      const rawOverheat: 0 | 1 | 2 =
        f.rapidSwingCount >= overheatStart + 1
          ? 2
          : f.rapidSwingCount === overheatStart
            ? 1
            : 0;
      // Heavy Crushers' slow Titan pistons don't hit Lv1 Overheat on deliberate 3rd-swing Heavies,
      // while light/medium button mashing ALWAYS overheats!
      f.currentAttackOverheat = isCrusherHeavy && rawOverheat === 1 ? 0 : rawOverheat;
      if (f.currentAttackOverheat > 0) {
        this.state.boutStats[f.side].overheatSwings += 1;
        const rawVentCost = f.currentAttackOverheat >= 2 ? 22 : 14;
        const ventCost = waterCooled ? Math.round(rawVentCost * 0.5) : rawVentCost;
        f.pressure = Math.max(0, f.pressure - ventCost);
        const lowPsi = f.pressure < 25;
        const lowPsiSputter = lowPsi ? (waterCooled ? 35 : 85) : 0;
        const baseRec = f.currentAttackOverheat >= 2 ? 205 : 120;
        f.extraRecoverMs = (waterCooled ? Math.round(baseRec * 0.6) : baseRec) + lowPsiSputter;
        if (!waterCooled) {
          f.counterWindowMs = Math.max(
            f.counterWindowMs,
            f.currentAttackOverheat >= 2 ? 500 : 360,
          );
        }
        if (kind !== 'uppercut' && kind !== 'hammer') {
          const rawWindupPen =
            f.currentAttackOverheat >= 2
              ? lowPsi
                ? 175
                : 140
              : lowPsi
                ? 115
                : 85;
          windupPenaltyMs = waterCooled ? Math.round(rawWindupPen * 0.5) : rawWindupPen;
        }
        const ventX = f.side === 0 ? 350 : 610;
        this.spawnPuff(ventX, 275, waterCooled ? '#67E8F9' : lowPsi ? '#FCA5A5' : '#CBD5E1');
        if (lowPsi) {
          this.spawnCallout('LOW PSI!', 'SLOW PISTONS!', ventX, 210, '#FECACA', '#991B1B', 0.85);
        } else if (f.currentAttackOverheat >= 2) {
          this.spawnCallout(
            isWeirdMech ? 'WATER COOL!' : 'OVERHEAT!',
            `-${ventCost} PSI • OPEN!`,
            ventX,
            215,
            waterCooled ? '#A5F3FC' : '#FECACA',
            waterCooled ? '#0E7490' : '#991B1B',
            0.85,
          );
        }
      }
    }

    if (f.lastAttackKind === kind && f.repeatDecayMs > 0) {
      f.repeatAttackCount = Math.min(2, f.repeatAttackCount + 1);
      f.currentAttackStale = f.repeatAttackCount;
      f.currentAttackMixup = false;
    } else {
      const isBlitzer = getBotArchetype(f.chassisId) === 'blitzer';
      f.currentAttackMixup =
        f.currentAttackOverheat === 0 &&
        f.lastAttackKind !== null &&
        f.lastAttackKind !== kind &&
        (isBlitzer || f.comboCount >= 1);
      f.repeatAttackCount = 0;
      f.currentAttackStale = 0;
    }
    f.lastAttackKind = kind;
    f.repeatDecayMs = 2200;
    return windupPenaltyMs;
  }

  private startFeintCancel(f: FighterState): void {
    const feintParams = getFeintParams(f.chassisId);
    const cancelledKind: PunchKind | null =
      f.action === 'hook_windup'
        ? 'hook'
        : f.action === 'sweep_windup'
          ? 'sweep'
          : f.action === 'uppercut_windup'
            ? 'uppercut'
            : f.action === 'hammer_windup'
              ? 'hammer'
              : null;
    if (cancelledKind) {
      const thrown = this.state.boutStats[f.side].thrownByKind;
      thrown[cancelledKind] = Math.max(0, thrown[cancelledKind] - 1);
    }
    // Undo the cancelled windup's swing/stale mark so Feint -> Sweep/Hook stays fresh
    f.rapidSwingCount = Math.max(0, f.rapidSwingCount - 1);
    f.repeatAttackCount = 0;
    f.lastAttackKind = null;
    f.repeatDecayMs = 0;

    this.state.boutStats[f.side].feints += 1;
    f.action = 'taunt';
    f.actionTimerMs = 0;
    f.actionDurationMs = feintParams.durationMs;
    f.actionHitApplied = false;
    f.telegraphKind = 'feint';
    f.telegraphFlashMs = 150;
    f.feintBaitTimerMs = feintParams.baitWindowMs;
    f.currentAttackUndodgeable = false;
    f.extraRecoverMs = 0;
    f.pressure = Math.max(0, f.pressure - feintParams.costPsi);
    sound.playHydraulicHiss('light');
    const x = f.side === 0 ? 350 : 610;
    this.spawnPuff(x, 285, '#FDE047');
    this.spawnCallout('FEINT!', 'FAKE-OUT!', x, 215, '#FEF08A', '#854D0E', 0.88);
  }

  private startDodge(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    this.exitBlock(f);
    f.action = 'dodge';
    f.actionTimerMs = 0;
    f.actionDurationMs = stats.dodgeMs;
    f.actionHitApplied = false;
    f.whiffDodgeTimerMs = 0;
    f.rapidSwingCount = 0;
    f.rapidSwingDecayMs = 0;
    f.currentAttackOverheat = 0;
    f.currentAttackUndodgeable = false;
    f.extraRecoverMs = 0;
    f.consecutiveHitsTaken = 0;
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    const palettes = getCornerPalettes(this.state.mode);
    this.spawnPuff(f.side === 0 ? 335 : 625, 360, palettes[f.side].fluidGlow);
  }

  private startJab(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    const windup = this.computeAttackWindup(f, stats.jabWindupMs, 'jab');
    f.action = 'jab_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'jab';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    if (f.isAi) sound.playTelegraphKind('jab');
  }

  private startBodyHook(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    const windup = this.computeAttackWindup(f, stats.hookWindupMs, 'hook');
    f.action = 'hook_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'hook';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    if (f.isAi) sound.playTelegraphKind('hook');
  }

  private startPistonCross(f: FighterState): void {
    const windup = this.computeAttackWindup(f, getCrossWindupMs(f.chassisId), 'cross');
    f.action = 'cross_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'cross';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    if (f.isAi) sound.playTelegraphKind('cross');
  }

  private startHydroSweep(f: FighterState): void {
    const windup = this.computeAttackWindup(f, getSweepWindupMs(f.chassisId), 'sweep');
    f.action = 'sweep_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'sweep';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('heavy');
    if (f.isAi) sound.playTelegraphKind('sweep');
  }

  private startUppercut(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    const windup = this.computeAttackWindup(f, stats.uppercutWindupMs, 'uppercut');
    f.action = 'uppercut_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'uppercut';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('heavy');
    if (f.isAi) sound.playTelegraphKind('uppercut');
  }

  private startHammerSlam(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    const windup = this.computeAttackWindup(f, stats.hammerWindupMs, 'hammer');
    f.action = 'hammer_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = windup;
    f.actionHitApplied = false;
    f.telegraphFlashMs = windup;
    f.telegraphKind = 'hammer';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('heavy');
    if (f.isAi) sound.playTelegraphKind('hammer');
  }

  private startPistonFlurry(f: FighterState): void {
    this.prepareAttackLaunch(f, 'flurry');
    f.currentAttackUndodgeable = true;
    f.perfectDodgeTimerMs = 0;
    f.action = 'flurry_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = 65;
    f.actionHitApplied = false;
    f.flurryHitsApplied = 0;
    f.flurryStep = 0;
    f.telegraphFlashMs = 65;
    f.telegraphKind = 'flurry';
    f.fluidPulse = 1;
    sound.playFlurryStart();
    this.spawnBurst(
      f.side === 0 ? 375 : 585,
      280,
      '#38BDF8',
      10,
      'star',
    );
    this.spawnCallout(
      'PISTON FLURRY!',
      'UNDODGEABLE 3-HIT!',
      f.side === 0 ? 345 : 615,
      195,
      '#7DD3FC',
      '#0C4A6E',
      1.08,
    );
  }

  private startSuperUppercut(f: FighterState): void {
    this.prepareAttackLaunch(f, 'super');
    f.pressure = 0;
    f.action = 'super_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = 340;
    f.actionHitApplied = false;
    f.telegraphFlashMs = 340;
    f.telegraphKind = 'super';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('super');
    sound.playTelegraphKind('super');
    this.spawnCallout(
      'HYDRO-SUPER!',
      f.currentAttackUndodgeable ? 'UNDODGEABLE!' : undefined,
      f.side === 0 ? 340 : 620,
      195,
      '#FEF08A',
      '#B45309',
      1.15,
    );
    this.state.shakeMs = 140;
    this.state.shakeIntensity = 5;
  }

  private finishAction(f: FighterState): void {
    const stats = getEffectiveStats(f.chassisId);
    const consumeExtraRecover = () => {
      const extra = f.extraRecoverMs;
      f.extraRecoverMs = 0;
      return extra;
    };
    switch (f.action) {
      case 'jab_windup':
        f.action = 'jab_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.jabActiveMs;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'jab_active':
        f.action = 'jab_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.jabRecoverMs + 35 + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'hook_windup':
        f.action = 'hook_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.hookActiveMs;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'hook_active':
        f.action = 'hook_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.hookRecoverMs + 35 + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'cross_windup':
        f.action = 'cross_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = 115;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'cross_active':
        f.action = 'cross_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = Math.max(120, getCrossRecoverMs(f.chassisId) + consumeExtraRecover());
        f.currentAttackUndodgeable = false;
        break;
      case 'sweep_windup':
        f.action = 'sweep_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = 130;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'sweep_active':
        f.action = 'sweep_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = getSweepRecoverMs(f.chassisId) + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'uppercut_windup':
        f.action = 'uppercut_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.uppercutActiveMs;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'uppercut_active':
        f.action = 'uppercut_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.uppercutRecoverMs + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'hammer_windup':
        f.action = 'hammer_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.hammerActiveMs;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'hammer_active':
        f.action = 'hammer_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = stats.hammerRecoverMs + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'flurry_windup':
        f.action = 'flurry_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = 285;
        f.flurryHitsApplied = 0;
        f.flurryStep = 1;
        f.telegraphKind = 'none';
        break;
      case 'flurry_active':
        f.action = 'flurry_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = 210 + consumeExtraRecover();
        f.flurryStep = 0;
        f.currentAttackUndodgeable = false;
        break;
      case 'super_windup':
        f.action = 'super_active';
        f.actionTimerMs = 0;
        f.actionDurationMs = 150;
        f.actionHitApplied = false;
        f.telegraphKind = 'none';
        break;
      case 'super_active':
        f.action = 'super_recover';
        f.actionTimerMs = 0;
        f.actionDurationMs = 430 + consumeExtraRecover();
        f.currentAttackUndodgeable = false;
        break;
      case 'dodge':
        f.action = 'idle';
        f.actionTimerMs = 0;
        if (!f.actionHitApplied) {
          this.pendingReactionMs[f.side] = 0;
          if (this.state.phase === 'fighting') {
            this.state.boutStats[f.side].whiffDodges += 1;
          }
          const oppSide: 0 | 1 = f.side === 0 ? 1 : 0;
          const opp = this.state.fighters[oppSide];
          const wasBaitedByFeint = this.state.phase === 'fighting' && opp.feintBaitTimerMs > 0;
          if (wasBaitedByFeint) {
            opp.feintBaitTimerMs = 0;
            f.counterWindowMs = Math.max(f.counterWindowMs, 380);
            f.pressure = Math.max(0, f.pressure - 8);
            f.dodgeCooldownMs = stats.dodgeCooldownMs + 220;
            if (
              opp.action !== 'hitstun' &&
              opp.action !== 'guard_break' &&
              opp.action !== 'head_popped'
            ) {
              this.grantFlurryWindow(opp, 650);
            }
            this.state.boutStats[oppSide].baitedDodges += 1;
            const x = f.side === 0 ? 350 : 610;
            this.spawnPuff(x, 290, '#CBD5E1');
            this.spawnCallout('BAITED!', '-8 PSI • JAB=FLURRY!', x, 215, '#FDE68A', '#78350F', 0.9);
          } else {
            // Plain empty / early dodge (no opponent Feint): light anti-spam penalty only, no free Flurry Lock-On
            f.counterWindowMs = Math.max(f.counterWindowMs, 300);
            f.pressure = Math.max(0, f.pressure - 6);
            f.dodgeCooldownMs = stats.dodgeCooldownMs + getWhiffDodgeCooldownExtraMs(f.chassisId);
            if (this.state.phase === 'fighting') {
              const x = f.side === 0 ? 350 : 610;
              this.spawnPuff(x, 290, '#CBD5E1');
              this.spawnCallout('WHIFF DODGE!', '-6 PSI • OPEN!', x, 215, '#E2E8F0', '#334155', 0.82);
            }
          }
        } else {
          f.dodgeCooldownMs = stats.dodgeCooldownMs;
        }
        break;
      case 'jab_recover':
      case 'hook_recover':
      case 'cross_recover':
      case 'sweep_recover':
      case 'uppercut_recover':
      case 'hammer_recover':
      case 'flurry_recover':
      case 'super_recover':
      case 'hitstun':
      case 'guard_break':
      case 'taunt':
        f.action = 'idle';
        f.actionTimerMs = 0;
        f.actionDurationMs = 0;
        f.flurryStep = 0;
        f.flurryHitsApplied = 0;
        f.currentAttackUndodgeable = false;
        f.extraRecoverMs = 0;
        break;
      default:
        break;
    }
  }

  private resolvePunchHit(
    attacker: FighterState,
    defender: FighterState,
    kind: PunchKind,
    flurryHitIndex: 0 | 1 | 2 | 3 = 0,
  ): void {
    const s = this.state;
    const atkStats = getEffectiveStats(attacker.chassisId);
    const defStats = getEffectiveStats(defender.chassisId);
    const atkArch = getBotArchetype(attacker.chassisId);
    const defArch = getBotArchetype(defender.chassisId);
    const defTrait = BOT_ROSTER[defender.chassisId].trait;
    const atkBout = s.boutStats[attacker.side];
    const defBout = s.boutStats[defender.side];
    atkBout.punchesThrown += 1;

    const impactX = defender.side === 0 ? 395 : 565;
    const impactY =
      kind === 'hook'
        ? 328
        : kind === 'sweep'
          ? 295
          : kind === 'cross'
            ? 268
            : kind === 'hammer'
              ? 235
              : kind === 'flurry'
                ? flurryHitIndex === 1
                  ? 275
                  : flurryHitIndex === 2
                    ? 305
                    : 256
                : kind === 'jab'
                  ? 280
                  : 255;

    // 1. Check DODGE! (Post-Perfect-Dodge attacks AND fresh wide Hydro-Sweep CANNOT be side-dodged!)
    let undodgeableStrike = false;
    let dodgeCaught = false;
    const isFreshSweep =
      kind === 'sweep' &&
      attacker.currentAttackOverheat === 0 &&
      attacker.currentAttackStale === 0;
    if (defender.action === 'dodge') {
      if (attacker.currentAttackUndodgeable) {
        undodgeableStrike = true;
      } else if (isFreshSweep) {
        dodgeCaught = true;
      } else {
        defender.actionHitApplied = true;
        defBout.dodges += 1;
        this.commitPendingReaction(defender.side);
        defender.consecutiveHitsTaken = 0;
        const isPerfect = defender.actionTimerMs <= defStats.perfectWindowMs + 35;
        attacker.counterWindowMs =
          kind === 'hammer'
            ? 780
            : kind === 'uppercut' || kind === 'super'
              ? 720
              : kind === 'sweep'
                ? 640
                : kind === 'hook'
                  ? 620
                  : kind === 'cross'
                    ? 580
                    : 520;
        // Subtle whiff recovery penalty when swinging blindly into a dodge
        const whiffExtra =
          kind === 'jab'
            ? 95
            : kind === 'hook' || kind === 'cross'
              ? 110
              : kind === 'flurry'
                ? 55
                : 130;
        attacker.extraRecoverMs = Math.max(attacker.extraRecoverMs, whiffExtra);
        if (kind !== 'flurry' && kind !== 'super') {
          attacker.pressure = Math.max(0, attacker.pressure - 7);
        }

        if (isPerfect) {
          const grantsFlurry = canPerfectDodgeFlurry(defender.chassisId);
          if (grantsFlurry) {
            this.grantFlurryWindow(defender, 700);
          } else {
            // Every bot earns a real Perfect Dodge with Undodgeable Lock-On; Acrobats & Bosses also get 3-Hit Jab Flurry!
            defender.whiffDodgeTimerMs = Math.max(defender.whiffDodgeTimerMs, 700);
            defender.nextAttackUndodgeable = true;
          }
          defender.dodgeCooldownMs = getPostDodgeCooldownMs(defender.chassisId);
          defender.repeatAttackCount = 0;
          defender.lastAttackKind = null;
          defender.repeatDecayMs = 0;
          const dodgePsi =
            (kind === 'hammer'
              ? 38
              : kind === 'uppercut' || kind === 'super'
                ? 34
                : kind === 'sweep'
                  ? 28
                  : kind === 'hook' || kind === 'cross'
                    ? 26
                    : 24) + (defArch === 'acrobat' ? 12 : 0);
          this.addPressure(defender, dodgePsi);
          s.perfectDodges[defender.side] += 1;
          defBout.perfectDodges += 1;
          s.slowMoMs = 175;
          s.hitStopMs = 45;
          sound.playPerfectDodge();
          this.spawnBurst(impactX, impactY - 25, '#38BDF8', 14, 'star');
          this.spawnCallout(
            defArch === 'acrobat' ? 'ACROBAT DODGE!' : 'PERFECT DODGE!',
            grantsFlurry && !defender.isAi
              ? 'NEXT HIT UNDODGEABLE • JAB=FLURRY!'
              : 'NEXT HIT UNDODGEABLE!',
            defender.side === 0 ? 330 : 630,
            205,
            '#7DD3FC',
            '#0C4A6E',
            1.1,
          );
        } else {
          // Late dodge: still slips attacks & opens a counter window (Acrobats also get Slip Lock-On!)
          defender.whiffDodgeTimerMs = 480;
          if (defArch === 'acrobat') {
            defender.nextAttackUndodgeable = true;
          }
          defender.dodgeCooldownMs = getPostDodgeCooldownMs(defender.chassisId);
          this.addPressure(defender, 18);
          sound.playWhiff();
          if (kind !== 'flurry' || flurryHitIndex === 1) {
            this.spawnCallout(
              'WHIFF!',
              defArch === 'acrobat' ? 'LOCKED ON!' : 'COUNTER OPEN!',
              impactX,
              225,
              '#E2E8F0',
              '#334155',
              0.88,
            );
          }
        }
        return;
      }
    }

    // 2. Check BLOCK!
    let bypassedBlock = false;
    if (defender.action === 'block') {
      const parryWindowMs = getParryWindowMs(defender.chassisId, defender.isAi, this.state.mode);
      const canFortressHookParry =
        kind === 'hook' &&
        defArch === 'wall' &&
        parryWindowMs > 0 &&
        defender.blockHeldMs <= parryWindowMs &&
        defender.parryCooldownMs <= 0;

      if ((kind === 'hook' && !canFortressHookParry) || kind === 'flurry') {
        // Low Body Hook (unless Fortress-Parried by a Shield Wall!) and Piston Flurry bypass high Block!
        bypassedBlock = true;
      } else if (kind === 'jab' || kind === 'cross' || kind === 'sweep' || canFortressHookParry) {
        defBout.blocks += 1;
        this.commitPendingReaction(defender.side);
        defender.consecutiveHitsTaken = 0;

        // Perfect Block (Parry): tapping Block right before impact shuts down mashers!
        const isParry =
          canFortressHookParry ||
          (parryWindowMs > 0 &&
            defender.blockHeldMs <= parryWindowMs &&
            defender.parryCooldownMs <= 0);

        if (isParry) {
          defBout.parries += 1;
          defender.parryCooldownMs = getParryCooldownMs(defender.chassisId);
          const grantsParryFlurry = canParryFlurry(defender.chassisId);
          if (grantsParryFlurry) {
            this.grantFlurryWindow(defender, 600);
          }
          defender.repeatAttackCount = 0;
          defender.lastAttackKind = null;
          defender.repeatDecayMs = 0;
          defender.rapidSwingCount = 0;
          defender.rapidSwingDecayMs = 0;
          attacker.counterWindowMs = Math.max(attacker.counterWindowMs, grantsParryFlurry ? 540 : 520);
          attacker.extraRecoverMs = Math.max(attacker.extraRecoverMs, defArch === 'wall' ? 235 : 225);
          attacker.pressure = Math.max(0, attacker.pressure - 15);
          this.addPressure(defender, defArch === 'wall' ? 22 : 18);
          s.hitStopMs = 70;
          s.shakeMs = 110;
          s.shakeIntensity = 5.5;
          sound.playParry();
          this.spawnBurst(impactX, impactY, '#FDE047', 14, 'star');
          this.spawnCallout(
            defArch === 'wall' ? 'FORTRESS PARRY!' : 'PARRY!',
            grantsParryFlurry ? '0 CHIP • JAB=FLURRY!' : '0 CHIP • -15 PSI • COUNTER!',
            impactX,
            215,
            '#FEF08A',
            '#854D0E',
            1.08,
          );
          return;
        }

        // Normal Block Recoil: adds recovery to attacker so blocker gets the next turn
        const blockedOverheat = attacker.currentAttackOverheat > 0;
        attacker.extraRecoverMs = Math.max(
          attacker.extraRecoverMs,
          blockedOverheat ? Math.max(195, getBlockRecoilMs(defender.chassisId)) : getBlockRecoilMs(defender.chassisId),
        );
        if (defArch === 'wall') {
          attacker.counterWindowMs = Math.max(attacker.counterWindowMs, 380);
          attacker.pressure = Math.max(0, attacker.pressure - 6);
        } else if (blockedOverheat) {
          attacker.counterWindowMs = Math.max(attacker.counterWindowMs, 360);
          attacker.pressure = Math.max(0, attacker.pressure - 8);
        }

        const chipScale = kind === 'cross' ? 1.4 : 1;
        const chip =
          defStats.guardMitigation === 0
            ? 0
            : Math.max(1, Math.round(atkStats.jabDamage * chipScale * defStats.guardMitigation));
        if (chip > 0) {
          defender.hp = Math.max(1, defender.hp - chip);
          atkBout.damageDealt += chip;
        } else {
          defender.resistFlashMs = 200;
          defBout.resistedHits += 1;
        }
        this.addPressure(defender, defArch === 'wall' ? 15 : 9);
        this.addPressure(attacker, chip === 0 ? 1 : 2);
        s.hitStopMs = 36;
        s.shakeMs = 65;
        s.shakeIntensity = 3;
        if (chip === 0) {
          sound.playResistDeflect();
          this.spawnBurst(impactX, impactY, '#E2E8F0', 8, 'spark');
          this.spawnCallout(
            defArch === 'wall' ? 'FORTRESS GUARD!' : defTrait.resistCallout,
            defArch === 'wall' ? '0 CHIP • RECOIL!' : '0 CHIP!',
            impactX,
            230,
            '#E2E8F0',
            '#1E293B',
            0.9,
          );
        } else {
          sound.playBlockClank();
          this.spawnBurst(impactX, impactY, '#FDE047', 8, 'spark');
          this.spawnCallout('CLANK!', undefined, impactX, 235, '#CBD5E1', '#1E293B', 0.85);
        }
        return;
      } else {
        // Uppercut, Overhead Hammer Slam, or Hydro-Super CRACKS guard!
        const traitEval = evaluateBotTrait(defender, attacker, kind, false, true);
        const magmaGuardMult =
          attacker.chassisId === 'weird-guy-mech'
            ? this.isLavaRageActive(attacker)
              ? 1.35
              : 1.2
            : 1;
        const isCrusherBreak = atkArch === 'crusher';
        const rawGuardDmg =
          (kind === 'super'
            ? atkStats.superDamage * (isCrusherBreak ? 0.68 : 0.48)
            : kind === 'hammer'
              ? atkStats.hammerDamage * (isCrusherBreak ? 1.0 : 0.62)
              : atkStats.uppercutDamage * (isCrusherBreak ? 0.9 : 0.55)) * magmaGuardMult;
        const dmg = Math.max(4, Math.round(rawGuardDmg * traitEval.multiplier));

        atkBout.punchesLanded += 1;
        atkBout.landedByKind[kind] += 1;
        atkBout.damageDealt += dmg;
        atkBout.guardBreaks += 1;
        if (traitEval.outcome === 'weak') atkBout.weaknessHits += 1;
        if (kind === 'super') atkBout.supersLanded += 1;

        const prevDefHp = defender.hp;
        defender.hp = Math.max(0, defender.hp - dmg);
        if (isCrusherBreak) {
          const drained = Math.min(Math.round(defender.pressure), 18);
          defender.pressure = Math.max(0, defender.pressure - 18);
          atkBout.psiDrained += drained;
        }
        defender.action = 'guard_break';
        defender.actionTimerMs = 0;
        const wallStunResist = defArch === 'wall' && !isCrusherBreak ? -70 : 0;
        defender.actionDurationMs =
          (kind === 'super' ? 560 : kind === 'hammer' ? 480 : 410) +
          (traitEval.outcome === 'weak' ? 140 : 0) +
          (isCrusherBreak ? 140 : 0) +
          wallStunResist;
        defender.counterWindowMs =
          (kind === 'hammer' ? 600 : 540) + (isCrusherBreak ? 120 : 0);
        defender.currentAttackUndodgeable = false;
        defender.nextAttackUndodgeable = false;
        defender.perfectDodgeTimerMs = 0;
        defender.feintBaitTimerMs = 0;
        defender.consecutiveHitsTaken = 0;
        defender.hurtFlashMs = 240;
        if (kind !== 'super') this.addPressure(attacker, isCrusherBreak ? 20 : 14);
        s.hitStopMs = kind === 'hammer' ? 105 : 95;
        s.shakeMs = kind === 'hammer' ? 220 : 190;
        s.shakeIntensity = kind === 'hammer' ? 11 : 9;
        sound.playGuardBreak();
        if (kind === 'hammer') sound.playHammerHit(true);
        if (traitEval.outcome === 'weak') sound.playWeaknessCrit();
        this.spawnBurst(
          impactX,
          impactY,
          attacker.chassisId === 'weird-guy-mech'
            ? '#F97316'
            : kind === 'hammer'
              ? '#C084FC'
              : '#FB923C',
          16,
          'spark',
        );
        if (attacker.chassisId === 'weird-guy-mech') {
          this.spawnBurst(impactX, impactY, '#FACC15', 10, 'droplet');
        }
        this.checkLavaRageTrigger(defender, prevDefHp);
        this.spawnCallout(
          traitEval.outcome === 'weak' && traitEval.callout
            ? traitEval.callout
            : isCrusherBreak
              ? 'CRUSHER BREAK!'
              : kind === 'hammer'
                ? 'HAMMER CRUSH!'
                : 'GUARD CRACK!',
          isCrusherBreak ? `-${dmg} HP • -18 PSI` : `-${dmg} HP`,
          impactX,
          215,
          kind === 'hammer'
            ? '#E9D5FF'
            : traitEval.outcome === 'weak'
              ? '#FEF08A'
              : '#FDBA74',
          kind === 'hammer' ? '#4C1D95' : '#7C2D12',
          1.12,
        );
        if (defender.hp <= 0) {
          this.triggerHeadPop(attacker, defender, kind === 'super');
        }
        return;
      }
    }

    // 3. Clean Hit! Check Interrupt (Piston Cross), Undodgeable Lock-On, Counter, & Bot Trait!
    const defenderInWindup =
      defender.action === 'jab_windup' ||
      defender.action === 'hook_windup' ||
      defender.action === 'cross_windup' ||
      defender.action === 'sweep_windup' ||
      defender.action === 'uppercut_windup' ||
      defender.action === 'hammer_windup' ||
      defender.action === 'super_windup';
    const interrupted = kind === 'cross' && defenderInWindup;
    const isCleanInterrupt =
      interrupted && attacker.currentAttackOverheat === 0 && attacker.currentAttackStale === 0;
    if (interrupted) {
      this.commitPendingReaction(attacker.side);
    }

    const isPerfectDodgeCounter =
      undodgeableStrike ||
      attacker.currentAttackUndodgeable ||
      kind === 'flurry' ||
      attacker.perfectDodgeTimerMs > 0;
    const isCounter =
      interrupted ||
      isPerfectDodgeCounter ||
      defender.counterWindowMs > 0 ||
      defender.action === 'guard_break' ||
      defender.action === 'uppercut_windup' ||
      defender.action === 'hammer_windup' ||
      defender.action === 'super_windup';

    attacker.perfectDodgeTimerMs = 0;
    if (kind !== 'flurry' || flurryHitIndex === 3) {
      defender.counterWindowMs = 0;
    }

    const traitEval = evaluateBotTrait(defender, attacker, kind, isCounter, bypassedBlock);

    // Heavy windups (Uppercut, Hammer, Super) armor through light attacks!
    // Heavy Crushers also armor through Sweeps and cut armored-trade damage by 60%.
    const defenderInHeavyWindup =
      defender.action === 'uppercut_windup' ||
      defender.action === 'hammer_windup' ||
      defender.action === 'super_windup';
    const armoredThrough =
      defenderInHeavyWindup &&
      (kind === 'jab' || kind === 'hook' || (defArch === 'crusher' && kind === 'sweep')) &&
      !isPerfectDodgeCounter &&
      traitEval.outcome !== 'weak';

    let baseDmg: number;
    if (kind === 'super') {
      baseDmg = atkStats.superDamage;
    } else if (kind === 'hammer') {
      baseDmg = atkStats.hammerDamage;
    } else if (kind === 'uppercut') {
      baseDmg = atkStats.uppercutDamage;
    } else if (kind === 'hook') {
      baseDmg = atkStats.hookDamage * (bypassedBlock ? 1.15 : isCounter ? 1 : 0.9);
    } else if (kind === 'cross') {
      const sniperRawScale = atkArch === 'sniper' && !interrupted && !isCounter ? 0.82 : 1;
      baseDmg = atkStats.jabDamage * (interrupted ? 1.5 : 1.3) * sniperRawScale;
    } else if (kind === 'sweep') {
      baseDmg =
        atkStats.jabDamage *
        1.45 *
        (atkArch === 'blitzer' ? 1.1 : 1) *
        (dodgeCaught ? 1.35 : bypassedBlock ? 1.2 : 1);
    } else if (kind === 'flurry') {
      const stepMult = flurryHitIndex === 1 ? 0.8 : flurryHitIndex === 2 ? 0.92 : 1.28;
      const archFlurryScale = atkArch === 'crusher' ? 0.8 : atkArch === 'sniper' ? 0.95 : 1;
      baseDmg = atkStats.jabDamage * stepMult * archFlurryScale;
    } else {
      baseDmg = atkStats.jabDamage;
    }

    if (interrupted) {
      baseDmg *= isCleanInterrupt && atkArch === 'sniper' ? 1.5 * 1.34 : 1.5;
    } else if (isPerfectDodgeCounter) {
      baseDmg *= 1.55;
      if (atkArch === 'acrobat') baseDmg *= 1.22;
      if (atkArch === 'crusher' && (kind === 'uppercut' || kind === 'hammer')) {
        baseDmg *= 1.18;
      }
    } else if (isCounter) {
      baseDmg *= 1.45;
    }
    baseDmg *= traitEval.multiplier;

    if (armoredThrough && defArch === 'crusher') {
      baseDmg *= 0.4;
      this.addPressure(defender, 10);
    }
    if (defArch === 'wall' && traitEval.outcome !== 'weak' && !isPerfectDodgeCounter) {
      if (kind === 'jab' || kind === 'cross') {
        baseDmg *= 0.85;
      } else if (kind === 'hook' && bypassedBlock) {
        baseDmg *= 0.8;
      }
    }

    // Weird Guy Mech — Lava & Water Overdrive!
    // 🔥 Lava Tank: Heavy attacks (Uppercut, Hammer, Super) get +15% Magma bonus; below 40% HP ignites Lava Rage (+15% all hits)!
    const isWeirdMech = attacker.chassisId === 'weird-guy-mech';
    const isMagmaHeavy =
      isWeirdMech && (kind === 'uppercut' || kind === 'hammer' || kind === 'super');
    const isLavaRage = this.isLavaRageActive(attacker);
    if (isMagmaHeavy) baseDmg *= 1.15;
    if (isLavaRage) baseDmg *= 1.15;

    // Stale Move Scaling, Hydraulic Overheat & Mix-Up Reward
    const staleLevel = !isCounter && !bypassedBlock && !dodgeCaught ? attacker.currentAttackStale : 0;
    const overheatLevel = isPerfectDodgeCounter ? 0 : attacker.currentAttackOverheat;
    const staleMult = staleLevel >= 2 ? 0.68 : staleLevel === 1 ? 0.85 : 1;
    const overheatMult =
      overheatLevel >= 2
        ? attacker.pressure < 20
          ? 0.52
          : 0.58
        : overheatLevel === 1
          ? 0.76
          : 1;
    const isMixup =
      attacker.currentAttackMixup &&
      staleLevel === 0 &&
      overheatLevel === 0 &&
      traitEval.outcome !== 'resist';
    const isBlitzerMixupSurge = atkArch === 'blitzer' && isMixup;
    const mixupMult = isBlitzerMixupSurge ? 1.2 : isMixup ? 1.1 : 1;
    baseDmg *= staleMult * overheatMult * mixupMult;

    attacker.comboCount += 1;
    attacker.comboDecayMs = atkArch === 'blitzer' ? 1550 : 1350;

    if (staleLevel >= 2 || overheatLevel >= 1) {
      this.spawnPuff(attacker.side === 0 ? 355 : 605, 290, '#CBD5E1');
    }

    const finalDmg = Math.max(2, Math.round(baseDmg));

    const prevDefHp = defender.hp;
    defender.hp = Math.max(0, defender.hp - finalDmg);
    defender.hurtFlashMs = kind === 'jab' || (kind === 'flurry' && flurryHitIndex < 3) ? 160 : 280;
    defender.gagTimerMs = kind === 'jab' ? 280 : 520;
    if (traitEval.outcome === 'resist' || (armoredThrough && defArch === 'crusher')) {
      defender.resistFlashMs = 260;
    }
    this.checkLavaRageTrigger(defender, prevDefHp);

    // Prickly Thorns recoil damage (Cactus-Jack pokes raw jabbers!)
    if (traitEval.recoilDamage && traitEval.recoilDamage > 0) {
      attacker.hp = Math.max(1, attacker.hp - traitEval.recoilDamage);
      attacker.hurtFlashMs = 160;
    }

    // Body Hook (and Weird Guy Mech / Mix-Up Blitzer Hydro-Sweep & Mix-Up Surge!) drains opponent's PSI
    let pressureDrained = 0;
    if (kind === 'hook') {
      let drainAmt =
        atkStats.hookPressureDrain +
        (isWeirdMech ? 8 : 0) +
        (bypassedBlock ? 8 : 0) +
        (isCounter ? 6 : 0);
      if (traitEval.outcome === 'resist') {
        drainAmt = Math.round(drainAmt * 0.5);
      } else if (traitEval.outcome === 'weak') {
        drainAmt += 8;
      }
      if (defArch === 'wall' && bypassedBlock) {
        drainAmt = Math.round(drainAmt * 0.6);
      }
      pressureDrained = Math.min(Math.round(defender.pressure), drainAmt);
      defender.pressure = Math.max(0, defender.pressure - drainAmt);
    } else if ((isWeirdMech || atkArch === 'blitzer') && kind === 'sweep') {
      const drainAmt = 10 + (dodgeCaught || bypassedBlock ? 4 : 0);
      pressureDrained = Math.min(Math.round(defender.pressure), drainAmt);
      defender.pressure = Math.max(0, defender.pressure - drainAmt);
    }
    if (isBlitzerMixupSurge) {
      const surgeDrain = Math.min(Math.round(defender.pressure), 6);
      defender.pressure = Math.max(0, defender.pressure - 6);
      pressureDrained += surgeDrain;
      this.spawnBurst(impactX, impactY, '#38BDF8', 10, 'star');
      this.spawnCallout('⚡ MIX-UP SURGE!', `-${finalDmg} • -6 PSI`, impactX, 190, '#7DD3FC', '#0C4A6E', 0.92);
    }

    // Record clean-hit bout stats
    atkBout.punchesLanded += 1;
    atkBout.landedByKind[kind] += 1;
    atkBout.damageDealt += finalDmg;
    if (attacker.comboCount > atkBout.maxCombo) {
      atkBout.maxCombo = attacker.comboCount;
    }
    if (isCounter) atkBout.countersLanded += 1;
    if (interrupted) atkBout.crossInterrupts += 1;
    if (dodgeCaught) atkBout.dodgeCatches += 1;
    if (traitEval.outcome === 'weak') atkBout.weaknessHits += 1;
    if (traitEval.outcome === 'resist') defBout.resistedHits += 1;
    if (bypassedBlock) atkBout.guardBypasses += 1;
    if (pressureDrained > 0) atkBout.psiDrained += pressureDrained;
    if (kind === 'super') atkBout.supersLanded += 1;

    // Hydraulic pressure gains: reward dodges, counters, mix-ups, and heavies over raw fast-poke mashing
    if (kind !== 'super') {
      const baseGain =
        (kind === 'uppercut' || kind === 'hammer'
          ? 18
          : kind === 'sweep'
            ? 12
            : kind === 'cross'
              ? 10
              : kind === 'hook'
                ? 9
                : kind === 'flurry'
                  ? 8
                  : 7) +
        (isBlitzerMixupSurge ? 4 : 0);
      const counterBonus =
        kind === 'flurry'
          ? 0
          : isCounter
            ? 11 + (isCleanInterrupt && atkArch === 'sniper' ? 12 : 0)
            : 0;
      const gainMod =
        traitEval.outcome === 'resist' ? 0.55 : traitEval.outcome === 'weak' ? 1.25 : 1;
      const stalePsiMod = staleLevel >= 2 ? 0.68 : staleLevel === 1 ? 0.85 : 1;
      const overheatPsiMod = overheatLevel >= 2 ? 0.2 : overheatLevel === 1 ? 0.4 : 1;
      this.addPressure(
        attacker,
        Math.round((baseGain + counterBonus) * gainMod * stalePsiMod * overheatPsiMod),
      );
    } else {
      s.supersLanded[attacker.side] += 1;
    }

    if (kind !== 'hook') {
      this.addPressure(defender, kind === 'flurry' ? 4 : 7);
    }

    // Visual impact & head-specific bonus particles (Green/Purple in Practice; Blue/Orange elsewhere!)
    const palettes = getCornerPalettes(s.mode);
    const fluidColor = palettes[attacker.side].fluid;
    const defFluidColor = palettes[defender.side].fluid;
    this.spawnBurst(
      impactX,
      impactY,
      kind === 'hook' ? defFluidColor : fluidColor,
      kind === 'jab' ? 10 : kind === 'hammer' ? 22 : kind === 'hook' ? 18 : 16,
      'droplet',
    );
    if (isMagmaHeavy || isLavaRage) {
      this.spawnBurst(impactX, impactY, '#F97316', isMagmaHeavy ? 14 : 8, 'spark');
      this.spawnBurst(impactX, impactY, '#FACC15', isMagmaHeavy ? 8 : 5, 'droplet');
    } else if (isWeirdMech && (kind === 'hook' || kind === 'sweep')) {
      this.spawnBurst(impactX, impactY, '#22D3EE', 14, 'droplet');
      this.spawnBurst(impactX, impactY, '#67E8F9', 8, 'spark');
    }
    this.spawnBurst(
      impactX,
      impactY,
      kind === 'hammer'
        ? '#C084FC'
        : kind === 'cross'
          ? '#22D3EE'
          : kind === 'sweep'
            ? '#F472B6'
            : kind === 'flurry'
              ? '#38BDF8'
              : traitEval.outcome === 'resist'
                ? '#94A3B8'
                : '#FEF08A',
      kind === 'jab' ? 8 : kind === 'hammer' ? 20 : 14,
      interrupted || bypassedBlock || dodgeCaught || (kind === 'flurry' && flurryHitIndex === 3)
        ? 'star'
        : 'spark',
    );

    const defHeadX = defender.side === 0 ? 355 : 605;
    if (defender.headId === 'toast-o-tron' && (kind !== 'jab' || isCounter)) {
      this.spawnToastSlices(defHeadX, 225, 1);
    } else if (
      defender.headId === 'sponge-slinger' &&
      (kind !== 'jab' || traitEval.outcome !== 'normal')
    ) {
      this.spawnBubbles(defHeadX, 225, 8);
    } else if (defender.headId === 'cactus-jack' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 215, '#F472B6', 7, 'star');
    } else if (defender.headId === 'lamp-champ' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 215, '#FEF08A', 9, 'spark');
    } else if (defender.headId === 'microwave-mike' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnPuff(defHeadX, 210, '#FEF9C3');
    } else if (defender.headId === 'fan-fury' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnPuff(defHeadX, 215, '#E0F2FE');
      this.spawnBurst(defHeadX, 215, '#38BDF8', 7, 'spark');
    } else if (defender.headId === 'clock-knocker' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBolts(defHeadX, 215, 5);
      this.spawnBurst(defHeadX, 210, '#FACC15', 8, 'star');
    } else if (defender.headId === 'fridge-freezer' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 215, '#BAE6FD', 10, 'droplet');
      this.spawnPuff(defHeadX, 205, '#E0F2FE');
    } else if (defender.headId === 'vacuum-vortex' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnPuff(defHeadX, 215, '#CBD5E1');
      this.spawnBurst(defHeadX, 215, '#94A3B8', 7, 'spark');
    } else if (defender.headId === 'popcorn-popper' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 210, '#FEF08A', 9, 'star');
      this.spawnBurst(defHeadX, 215, '#FFFFFF', 6, 'droplet');
    } else if (defender.headId === 'arcade-cabinet' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 215, '#22D3EE', 8, 'spark');
      this.spawnBurst(defHeadX, 210, '#FACC15', 6, 'star');
    } else if (defender.headId === 'washing-whirl' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBubbles(defHeadX, 220, 9);
    } else if (defender.headId === 'anvil-tron' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 215, '#F97316', 11, 'spark');
      this.spawnBurst(defHeadX, 210, '#FACC15', 6, 'star');
    } else if (
      defender.headId === 'mega-hydron' &&
      (traitEval.outcome === 'weak' || kind === 'hammer' || kind === 'sweep')
    ) {
      this.spawnBurst(defHeadX, 210, '#FACC15', 9, 'spark');
      this.spawnBurst(defHeadX, 215, '#22D3EE', 8, 'droplet');
      this.spawnPuff(defHeadX, 205, '#FEF08A');
    } else if (defender.headId === 'drill-bit' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnBurst(defHeadX, 225, '#F97316', 10, 'spark');
    } else if (defender.headId === 'magnet-head' && traitEval.outcome !== 'normal') {
      this.spawnBolts(defHeadX, 225, 6);
    } else if (defender.headId === 'espresso-bot' && (kind !== 'jab' || traitEval.outcome !== 'normal')) {
      this.spawnPuff(defHeadX, 210, '#F8FAFC');
    } else if (defender.headId === 'gumball-bot' && (kind !== 'jab' || traitEval.outcome === 'weak')) {
      this.spawnGumballs(defHeadX, 225, traitEval.outcome === 'weak' ? 6 : 3);
    } else if (
      defender.headId === 'weird-guy-mech' &&
      (traitEval.outcome === 'weak' || kind === 'hook' || kind === 'hammer')
    ) {
      this.spawnBurst(defHeadX, 215, '#F97316', 7, 'droplet');
      this.spawnBurst(defHeadX, 215, '#22D3EE', 7, 'droplet');
    } else if (defender.chassisId === 'pressure-king' && (traitEval.outcome === 'weak' || kind === 'hammer')) {
      this.spawnPuff(defHeadX, 215, '#F8FAFC');
    }

    // Check for HEAD-POP! (Unblocked Hydro-Super unless Sponge-Slinger/Microwave-Mike absorbs it, OR HP depleted)
    const superTriggersInstantPop = kind === 'super' && !traitEval.blockInstantSuperPop;
    if (superTriggersInstantPop || defender.hp <= 0) {
      sound.playSuperHit();
      this.triggerHeadPop(attacker, defender, kind === 'super');
      return;
    }

    // Sponge-Slinger or Microwave-Mike absorbed an unblocked Hydro-Super!
    if (kind === 'super' && traitEval.blockInstantSuperPop) {
      defender.action = 'hitstun';
      defender.actionTimerMs = 0;
      defender.actionDurationMs = 380;
      defender.currentAttackUndodgeable = false;
      defender.nextAttackUndodgeable = false;
      defender.perfectDodgeTimerMs = 0;
      defender.feintBaitTimerMs = 0;
      defender.telegraphKind = 'none';
      s.hitStopMs = 110;
      s.shakeMs = 220;
      s.shakeIntensity = 9;
      sound.playResistDeflect();
      if (defender.chassisId === 'sponge-slinger') {
        this.spawnBubbles(impactX, impactY - 20, 14);
      } else {
        this.spawnBurst(impactX, impactY - 15, '#38BDF8', 14, 'spark');
      }
      this.spawnCallout(
        traitEval.callout ?? 'SUPER RESISTED!',
        `SUPER DAMPENED (-${finalDmg})`,
        impactX,
        195,
        '#BAE6FD',
        '#0369A1',
        1.15,
      );
      return;
    }

    if (!armoredThrough) {
      // Standard hitstun & specialty feedback (with gentle hitstun decay after 3+ hits to prevent stunlock!)
      defender.action = 'hitstun';
      defender.actionTimerMs = 0;
      defender.currentAttackUndodgeable = false;
      defender.nextAttackUndodgeable = false;
      defender.perfectDodgeTimerMs = 0;
      defender.feintBaitTimerMs = 0;
      defender.hitstunDecayMs = 1500;
      if (kind !== 'flurry' || flurryHitIndex === 1) {
        defender.consecutiveHitsTaken += 1;
      }
      const baseHitstunMs =
        (traitEval.outcome === 'resist'
          ? 125
          : interrupted
            ? atkArch === 'sniper'
              ? 440
              : 340
            : undodgeableStrike
              ? 330
              : kind === 'hammer'
                ? 400
                : kind === 'uppercut'
                  ? 350
                  : kind === 'sweep'
                    ? dodgeCaught || bypassedBlock
                      ? 310
                      : 240
                    : kind === 'cross'
                      ? isCounter
                        ? 240
                        : 175
                      : kind === 'hook'
                        ? bypassedBlock
                          ? 285
                          : isCounter
                            ? 230
                            : 170
                        : kind === 'flurry'
                          ? flurryHitIndex === 3
                            ? 330
                            : 220
                          : isCounter
                            ? 260
                            : 130) + (isBlitzerMixupSurge ? 50 : 0);
      const hitstunDecayScale =
        kind === 'flurry' && flurryHitIndex < 3
          ? 1
          : defender.consecutiveHitsTaken >= 4
            ? 0.55
            : defender.consecutiveHitsTaken === 3
              ? 0.78
              : 1;
      defender.actionDurationMs = Math.max(105, Math.round(baseHitstunMs * hitstunDecayScale));
      if (defender.consecutiveHitsTaken >= 4 && kind !== 'flurry') {
        this.spawnPuff(impactX, 260, '#E2E8F0');
      }
      if (interrupted) {
        defender.counterWindowMs = isCleanInterrupt && atkArch === 'sniper' ? 460 : 360;
        if (isCleanInterrupt && canCrossInterruptFlurry(attacker.chassisId)) {
          attacker.extraRecoverMs = Math.min(attacker.extraRecoverMs, -100);
          this.grantFlurryWindow(attacker, 680);
        }
      } else if (dodgeCaught && canSweepCatchFlurry(attacker.chassisId)) {
        defender.counterWindowMs = Math.max(defender.counterWindowMs, 420);
        attacker.extraRecoverMs = Math.min(attacker.extraRecoverMs, -65);
        this.grantFlurryWindow(attacker, 620);
      }
      defender.telegraphKind = 'none';
    } else if (defArch === 'crusher') {
      this.spawnBurst(impactX, impactY, '#E2E8F0', 8, 'spark');
      this.spawnCallout('CRUSHER ARMOR!', `-${finalDmg} • +10 PSI`, impactX, 228, '#E2E8F0', '#1E293B', 0.85);
    }
    defender.headSpringVel =
      kind === 'hammer'
        ? 0.014
        : kind === 'uppercut' ||
            interrupted ||
            undodgeableStrike ||
            (kind === 'sweep' && (dodgeCaught || bypassedBlock))
          ? 0.011
          : kind === 'flurry' && flurryHitIndex === 3
            ? 0.011
            : 0.006;

    if (undodgeableStrike) {
      this.spawnBurst(impactX, impactY - 10, '#38BDF8', 14, 'star');
      this.spawnCallout(
        'UNDODGEABLE!',
        'LOCKED ON!',
        impactX,
        172,
        '#7DD3FC',
        '#0C4A6E',
        1.02,
      );
    }

    if (traitEval.outcome === 'resist') {
      if (kind === 'hook') {
        sound.playHookHit(false);
      } else {
        sound.playResistDeflect();
      }
      s.hitStopMs = 45;
      s.shakeMs = 90;
      s.shakeIntensity = 4;
      const extraTag = traitEval.recoilDamage
        ? ` • -${traitEval.recoilDamage} RECOIL!`
        : pressureDrained > 0
          ? ` • -${pressureDrained} PSI`
          : ' (STRONG VS)';
      this.spawnCallout(
        traitEval.callout ?? 'RESISTED!',
        `-${finalDmg}${extraTag}`,
        impactX,
        215,
        '#E2E8F0',
        '#334155',
        0.96,
      );
      return;
    }

    // Layered specialty audio accents (weakness crit, counter ping, combo milestone chime!)
    if (traitEval.outcome === 'weak') {
      sound.playWeaknessCrit();
    } else if (isCounter && (kind !== 'flurry' || flurryHitIndex === 3)) {
      sound.playCounterPing();
    }
    if (attacker.comboCount >= 3 && kind !== 'flurry') {
      sound.playComboChime(attacker.comboCount);
    }

    if (kind === 'cross') {
      sound.playCrossHit(interrupted);
      s.hitStopMs = interrupted || traitEval.outcome === 'weak' ? 105 : 65;
      s.shakeMs = interrupted || traitEval.outcome === 'weak' ? 190 : 120;
      s.shakeIntensity = interrupted || traitEval.outcome === 'weak' ? 9.5 : 6;
      const title = interrupted
        ? isCleanInterrupt && canCrossInterruptFlurry(attacker.chassisId)
          ? 'DEAD-EYE INTERRUPT!'
          : 'INTERRUPT!'
        : traitEval.outcome === 'weak' && traitEval.callout
          ? traitEval.callout
          : isCounter
            ? 'COUNTER CROSS!'
            : 'PISTON CROSS!';
      const subParts = [`-${finalDmg} HP`];
      if (isCleanInterrupt && canCrossInterruptFlurry(attacker.chassisId)) {
        subParts.push('JAB=FLURRY!');
      } else if (interrupted) {
        subParts.push('WINDUP BROKEN!');
      }
      if (traitEval.outcome === 'weak') subParts.push('WEAKNESS!');
      if (isMixup && !isBlitzerMixupSurge) subParts.push('MIX-UP +10%!');
      else if (staleLevel >= 2) subParts.push('STALE');
      this.spawnCallout(
        title,
        subParts.join(' • '),
        impactX,
        205,
        interrupted || traitEval.outcome === 'weak' ? '#67E8F9' : '#A5F3FC',
        '#0E7490',
        interrupted || traitEval.outcome === 'weak' ? 1.18 : 1.04,
      );
    } else if (kind === 'sweep') {
      sound.playSweepHit(bypassedBlock || dodgeCaught);
      s.hitStopMs = bypassedBlock || dodgeCaught || traitEval.outcome === 'weak' ? 105 : 65;
      s.shakeMs = bypassedBlock || dodgeCaught || traitEval.outcome === 'weak' ? 195 : 125;
      s.shakeIntensity = bypassedBlock || dodgeCaught || traitEval.outcome === 'weak' ? 9.5 : 6.5;
      const title = dodgeCaught
        ? canSweepCatchFlurry(attacker.chassisId)
          ? '⚡ SWEEP LOCK-ON!'
          : 'DODGE CATCH!'
        : bypassedBlock
          ? 'GUARD SWEEP!'
          : traitEval.outcome === 'weak' && traitEval.callout
            ? traitEval.callout
            : isCounter
              ? 'COUNTER SWEEP!'
              : isWeirdMech
                ? '💧 WATER SWEEP!'
                : 'HYDRO-SWEEP!';
      const subParts = [`-${finalDmg} HP`];
      if (pressureDrained > 0) subParts.push(`-${pressureDrained} PSI`);
      if (dodgeCaught) {
        subParts.push(canSweepCatchFlurry(attacker.chassisId) ? 'JAB=FLURRY!' : 'SLIP CAUGHT!');
      }
      if (bypassedBlock) subParts.push('BLOCK BYPASSED!');
      if (traitEval.outcome === 'weak') subParts.push('WEAKNESS!');
      if (isMixup && !isBlitzerMixupSurge) subParts.push('MIX-UP +10%!');
      else if (staleLevel >= 2) subParts.push('STALE');
      this.spawnCallout(
        title,
        subParts.join(' • '),
        impactX,
        215,
        dodgeCaught ? '#FDE047' : isWeirdMech ? '#67E8F9' : bypassedBlock || traitEval.outcome === 'weak' ? '#F9A8D4' : '#FBCFE8',
        dodgeCaught ? '#854D0E' : isWeirdMech ? '#0E7490' : '#831843',
        dodgeCaught || bypassedBlock || traitEval.outcome === 'weak' ? 1.18 : 1.04,
      );
    } else if (kind === 'hammer') {
      sound.playHammerHit(Boolean(traitEval.pierced));
      s.hitStopMs = isCounter || traitEval.outcome === 'weak' ? 125 : 105;
      s.shakeMs = 250;
      s.shakeIntensity = isCounter || traitEval.outcome === 'weak' ? 13 : 10;
      const title = isCounter
        ? 'COUNTER SLAM!'
        : traitEval.outcome === 'weak' && traitEval.callout
          ? traitEval.callout
          : isMagmaHeavy
            ? '🔥 LAVA SLAM!'
            : 'HAMMER SLAM!';
      const subParts = [`-${finalDmg} HP`];
      if (traitEval.outcome === 'weak') subParts.push('WEAKNESS!');
      else if (isMagmaHeavy) subParts.push('LAVA +15%!');
      else if (isMixup) subParts.push('MIX-UP +10%!');
      else if (staleLevel >= 2) subParts.push('STALE');
      else subParts.push('HAMMER!');
      this.spawnCallout(
        title,
        subParts.join(' • '),
        impactX,
        198,
        isMagmaHeavy ? '#FED7AA' : traitEval.outcome === 'weak' ? '#FEF08A' : '#E9D5FF',
        isMagmaHeavy ? '#9A3412' : '#4C1D95',
        traitEval.outcome === 'weak' || isMagmaHeavy ? 1.22 : 1.14,
      );
    } else if (kind === 'hook') {
      sound.playHookHit(bypassedBlock);
      s.hitStopMs = bypassedBlock || isCounter || traitEval.outcome === 'weak' ? 85 : 62;
      s.shakeMs = bypassedBlock || traitEval.outcome === 'weak' ? 175 : 130;
      s.shakeIntensity = bypassedBlock || traitEval.outcome === 'weak' ? 8.5 : 6.5;
      const subParts = [`-${finalDmg} HP`];
      if (pressureDrained > 0) subParts.push(`-${pressureDrained} PSI`);
      if (traitEval.outcome === 'weak') subParts.push('WEAKNESS!');
      if (isMixup) subParts.push('MIX-UP +10%!');
      else if (staleLevel >= 2) subParts.push('STALE');
      this.spawnCallout(
        bypassedBlock
          ? 'GUARD BYPASS!'
          : traitEval.outcome === 'weak' && traitEval.callout
            ? traitEval.callout
            : isCounter
              ? 'COUNTER HOOK!'
              : pressureDrained > 0
                ? 'PSI DRAIN!'
                : 'BODY HOOK!',
        subParts.join(' • '),
        impactX,
        248,
        traitEval.outcome === 'weak' ? '#FEF08A' : '#5EEAD4',
        '#115E59',
        bypassedBlock || traitEval.outcome === 'weak' ? 1.14 : 1.02,
      );
    } else if (kind === 'flurry') {
      const stepNum = (flurryHitIndex || 1) as 1 | 2 | 3;
      sound.playFlurryHit(stepNum);
      s.hitStopMs = stepNum === 3 ? 95 : 32;
      s.shakeMs = stepNum === 3 ? 190 : 75;
      s.shakeIntensity = stepNum === 3 ? 10 : 5;
      if (stepNum === 3) {
        this.spawnCallout(
          traitEval.callout ?? '3-HIT FINISH!',
          `-${finalDmg} COUNTER!`,
          impactX,
          205,
          '#7DD3FC',
          '#0C4A6E',
          1.16,
        );
      } else {
        this.spawnCallout(
          stepNum === 1 ? 'HIT 1!' : 'HIT 2!',
          `-${finalDmg}`,
          impactX + (stepNum === 1 ? -18 : 18),
          235 - stepNum * 12,
          '#BAE6FD',
          '#0369A1',
          0.92,
        );
      }
    } else if (kind === 'uppercut') {
      sound.playUppercutHit();
      s.hitStopMs = isCounter || traitEval.outcome === 'weak' ? 115 : 85;
      s.shakeMs = 210;
      s.shakeIntensity = isCounter || traitEval.outcome === 'weak' ? 11 : 8;
      const upperTag =
        traitEval.outcome === 'weak'
          ? ' WEAKNESS!'
          : isMixup
            ? ' • MIX-UP +10%!'
            : staleLevel >= 2
              ? ' • STALE'
              : '';
      this.spawnCallout(
        traitEval.callout ?? (isCounter ? 'COUNTER CRUSH!' : 'UPPERCUT!'),
        `-${finalDmg}${upperTag}`,
        impactX,
        205,
        traitEval.outcome === 'weak' || isCounter ? '#FEF08A' : '#FB923C',
        '#7C2D12',
        traitEval.outcome === 'weak' ? 1.18 : 1.04,
      );
    } else {
      sound.playJabHit();
      s.hitStopMs = isCounter ? 75 : 45;
      s.shakeMs = isCounter ? 130 : 85;
      s.shakeIntensity = isCounter ? 7 : 4.5;
      if (traitEval.callout) {
        this.spawnCallout(
          traitEval.callout,
          `-${finalDmg} WEAKNESS!`,
          impactX,
          215,
          '#86EFAC',
          '#14532D',
          1.08,
        );
      } else if (isCounter) {
        this.spawnCallout('COUNTER!', `-${finalDmg}`, impactX, 220, '#FDE047', '#854D0E', 1.05);
      } else if (staleLevel >= 2) {
        this.spawnCallout(
          'STALE JAB',
          `-${finalDmg} • MIX IT UP!`,
          impactX,
          228,
          '#CBD5E1',
          '#334155',
          0.86,
        );
      } else if (isMixup) {
        this.spawnCallout(
          'MIX-UP!',
          `-${finalDmg} (+10%)`,
          impactX,
          222,
          '#86EFAC',
          '#14532D',
          0.96,
        );
      } else if (attacker.comboCount >= 3) {
        this.spawnCallout(
          `${attacker.comboCount}x COMBO!`,
          undefined,
          impactX,
          225,
          '#86EFAC',
          '#14532D',
          0.95,
        );
      }
    }
  }

  private triggerHeadPop(attacker: FighterState, defender: FighterState, viaSuper: boolean): void {
    const s = this.state;
    attacker.headPopsScored += 1;
    defender.action = 'head_popped';
    defender.actionTimerMs = 0;
    defender.actionDurationMs = 1750;
    defender.headTilt = 1;
    defender.headSpringVel = 0.018;
    defender.gagTimerMs = 1750;
    defender.telegraphKind = 'none';

    s.scoreboardFlipTimerMs[attacker.side] = 520;
    s.hitStopMs = 155;
    s.slowMoMs = 340;
    s.shakeMs = 360;
    s.shakeIntensity = 15;
    s.flashAlpha = 0.45;
    s.flashColor = viaSuper ? '#FEF08A' : '#FFFFFF';

    sound.playHeadPop(defender.headId);

    const popX = defender.side === 0 ? 355 : 605;
    this.spawnBurst(popX, 210, '#FDE047', 24, 'star');
    const palettes = getCornerPalettes(s.mode);
    this.spawnBurst(popX, 225, palettes[defender.side].fluid, 18, 'droplet');
    if (defender.headId === 'toast-o-tron') {
      this.spawnToastSlices(popX, 200, 2);
    } else if (defender.headId === 'sponge-slinger') {
      this.spawnBubbles(popX, 195, 18);
    } else if (defender.headId === 'cactus-jack') {
      this.spawnBurst(popX, 195, '#F472B6', 18, 'star');
      this.spawnBurst(popX, 210, '#16A34A', 12, 'droplet');
    } else if (defender.headId === 'lamp-champ') {
      this.spawnBurst(popX, 195, '#FEF08A', 24, 'star');
      this.spawnPuff(popX, 185, '#FFFFFF');
    } else if (defender.headId === 'microwave-mike') {
      this.spawnPuff(popX, 180, '#FEF9C3');
      this.spawnPuff(popX, 165, '#FDE047');
      this.spawnBurst(popX, 200, '#FEF08A', 20, 'spark');
    } else if (defender.headId === 'drill-bit') {
      this.spawnBurst(popX, 195, '#F97316', 22, 'spark');
      this.spawnBolts(popX, 205, 8);
    } else if (defender.headId === 'blender-bruiser') {
      this.spawnBurst(popX, 195, '#EC4899', 24, 'droplet');
    } else if (defender.headId === 'magnet-head') {
      this.spawnBolts(popX, 200, 12);
    } else if (defender.headId === 'espresso-bot') {
      this.spawnPuff(popX, 185, '#F8FAFC');
      this.spawnPuff(popX, 165, '#FDE68A');
      this.spawnBurst(popX, 205, '#78350F', 18, 'droplet');
    } else if (defender.headId === 'gumball-bot') {
      this.spawnGumballs(popX, 195, 18);
    } else if (defender.headId === 'weird-guy-mech') {
      this.spawnBurst(popX, 195, '#F97316', 16, 'droplet');
      this.spawnBurst(popX, 195, '#22D3EE', 16, 'droplet');
      this.spawnBurst(popX, 185, '#DC2626', 12, 'star');
      this.spawnPuff(popX, 185, '#FFFFFF');
    } else if (defender.headId === 'pressure-king') {
      this.spawnPuff(popX, 180, '#F8FAFC');
      this.spawnPuff(popX, 165, '#FEF08A');
    } else if (defender.headId === 'fan-fury') {
      this.spawnPuff(popX, 185, '#E0F2FE');
      this.spawnPuff(popX, 165, '#BAE6FD');
      this.spawnBurst(popX, 195, '#38BDF8', 22, 'spark');
    } else if (defender.headId === 'clock-knocker') {
      this.spawnBolts(popX, 195, 14);
      this.spawnBurst(popX, 190, '#FACC15', 24, 'star');
    } else if (defender.headId === 'fridge-freezer') {
      this.spawnBurst(popX, 195, '#E0F2FE', 26, 'droplet');
      this.spawnBurst(popX, 185, '#38BDF8', 18, 'star');
      this.spawnPuff(popX, 175, '#FFFFFF');
    } else if (defender.headId === 'vacuum-vortex') {
      this.spawnPuff(popX, 180, '#CBD5E1');
      this.spawnPuff(popX, 165, '#94A3B8');
      this.spawnBurst(popX, 195, '#E2E8F0', 22, 'star');
    } else if (defender.headId === 'popcorn-popper') {
      this.spawnBurst(popX, 190, '#FEF08A', 26, 'star');
      this.spawnBurst(popX, 185, '#FFFFFF', 20, 'droplet');
      this.spawnPuff(popX, 170, '#FEF9C3');
    } else if (defender.headId === 'arcade-cabinet') {
      this.spawnBurst(popX, 190, '#FACC15', 24, 'star');
      this.spawnBurst(popX, 195, '#22D3EE', 18, 'spark');
      this.spawnBurst(popX, 195, '#F472B6', 16, 'spark');
    } else if (defender.headId === 'washing-whirl') {
      this.spawnBubbles(popX, 195, 24);
      this.spawnBurst(popX, 190, '#E0F2FE', 20, 'droplet');
      this.spawnPuff(popX, 175, '#FFFFFF');
    } else if (defender.headId === 'anvil-tron') {
      this.spawnBurst(popX, 190, '#F97316', 28, 'spark');
      this.spawnBurst(popX, 185, '#FACC15', 20, 'star');
      this.spawnPuff(popX, 175, '#475569');
    } else if (defender.headId === 'mega-hydron') {
      this.spawnPuff(popX, 180, '#FEF08A');
      this.spawnPuff(popX, 160, '#E0F2FE');
      this.spawnBolts(popX, 195, 14);
      this.spawnBurst(popX, 190, '#FACC15', 26, 'star');
      this.spawnBurst(popX, 195, '#22D3EE', 20, 'droplet');
      this.spawnBurst(popX, 200, '#F97316', 20, 'spark');
    }

    this.spawnCallout(
      viaSuper ? 'HYDRO HEAD-POP!!' : 'HEAD-POP!!',
      '+1 SCOREBOARD POINT',
      480,
      165,
      '#FEF08A',
      '#991B1B',
      1.35,
    );

    if (attacker.headPopsScored >= HEAD_POPS_FOR_TKO || s.suddenDeath) {
      s.phase = 'head_pop_pause';
      s.phaseTimerMs = 1850;
      return;
    }

    s.phase = 'head_pop_pause';
    s.phaseTimerMs = 1550;
  }

  private recoverFromHeadPop(): void {
    const s = this.state;
    const p1 = s.fighters[0];
    const p2 = s.fighters[1];

    if (
      p1.headPopsScored >= HEAD_POPS_FOR_TKO ||
      p2.headPopsScored >= HEAD_POPS_FOR_TKO ||
      s.suddenDeath
    ) {
      const winnerSide: 0 | 1 = p1.headPopsScored >= p2.headPopsScored ? 0 : 1;
      this.finishMatch(winnerSide, s.suddenDeath ? 'SUDDEN DEATH' : 'TKO');
      return;
    }

    this.feintNeedsBlockRelease = [false, false];
    this.lockOnElapsedMs = [0, 0];
    this.pendingReactionMs = [0, 0];
    for (const f of s.fighters) {
      if (f.action === 'head_popped') {
        f.hp = Math.round(f.maxHp * 0.78);
        f.headTilt = 0;
        f.headSpringVel = -0.01;
      }
      f.action = 'idle';
      f.actionTimerMs = 0;
      f.actionDurationMs = 0;
      f.flurryHitsApplied = 0;
      f.flurryStep = 0;
      f.counterWindowMs = 0;
      f.perfectDodgeTimerMs = 0;
      f.whiffDodgeTimerMs = 0;
      f.feintBaitTimerMs = 0;
      f.nextAttackUndodgeable = false;
      f.currentAttackUndodgeable = false;
      f.comboCount = 0;
      f.comboDecayMs = 0;
      f.lastAttackKind = null;
      f.repeatAttackCount = 0;
      f.repeatDecayMs = 0;
      f.currentAttackStale = 0;
      f.currentAttackMixup = false;
      f.rapidSwingCount = 0;
      f.rapidSwingDecayMs = 0;
      f.currentAttackOverheat = 0;
      f.blockHeldMs = 0;
      f.dodgeCooldownMs = 0;
      f.parryCooldownMs = 0;
      f.telegraphKind = 'none';
      f.telegraphFlashMs = 0;
      f.extraRecoverMs = 0;
      f.consecutiveHitsTaken = 0;
      f.hitstunDecayMs = 0;
    }

    s.phase = 'fighting';
    sound.playBell(1);

    if (p1.headPopsScored >= HEAD_POPS_FOR_TKO - 1 || p2.headPopsScored >= HEAD_POPS_FOR_TKO - 1) {
      sound.startMusic('intense');
    }
  }

  private handleRoundTimeUp(): void {
    const s = this.state;
    sound.playBell(3);

    if (s.suddenDeath) {
      const p1Pct = s.fighters[0].hp / s.fighters[0].maxHp;
      const p2Pct = s.fighters[1].hp / s.fighters[1].maxHp;
      this.finishMatch(p1Pct >= p2Pct ? 0 : 1, 'DECISION');
      return;
    }

    if (s.round >= s.maxRounds) {
      const s0 = s.fighters[0].headPopsScored;
      const s1 = s.fighters[1].headPopsScored;
      if (s0 !== s1) {
        this.finishMatch(s0 > s1 ? 0 : 1, 'DECISION');
        return;
      }
      s.phase = 'round_end';
      this.onRoundBreak?.(s);
      return;
    }

    s.phase = 'round_end';
    this.onRoundBreak?.(s);
  }

  private finishMatch(winnerSide: 0 | 1, method: 'TKO' | 'DECISION' | 'SUDDEN DEATH'): void {
    const s = this.state;
    s.phase = 'match_end';
    s.result = {
      winnerSide,
      method,
      scores: [s.fighters[0].headPopsScored, s.fighters[1].headPopsScored],
      roundsFought: s.round,
      elapsedSec: Math.max(1, Math.round(s.totalElapsedMs / 1000)),
      perfectDodges: [...s.perfectDodges] as [number, number],
      supersLanded: [...s.supersLanded] as [number, number],
      boutStats: [
        {
          ...s.boutStats[0],
          thrownByKind: { ...s.boutStats[0].thrownByKind },
          landedByKind: { ...s.boutStats[0].landedByKind },
        },
        {
          ...s.boutStats[1],
          thrownByKind: { ...s.boutStats[1].thrownByKind },
          landedByKind: { ...s.boutStats[1].landedByKind },
        },
      ],
    };
    sound.stopMusic();
    if (winnerSide === 0 || s.mode === 'versus' || s.mode === 'online') {
      sound.playVictoryFanfare();
    } else {
      sound.playDefeatJingle();
    }
    this.onMatchEnd?.(s);
  }

  private updateFighterVisuals(f: FighterState, dt: number): void {
    f.bobPhase += dt * (f.chassisId === 'kangaroo-bot' ? 0.0085 : 0.0055);
    f.fluidPulse = Math.max(0, f.fluidPulse - dt * 0.0032);

    let targetLean = 0;
    let targetGuard = 0;
    let targetJab = 0;
    let targetHook = 0;
    let targetCross = 0;
    let targetSweep = 0;
    let targetUpper = 0;
    let targetHammer = 0;

    switch (f.action) {
      case 'dodge':
        targetLean = -1;
        break;
      case 'block':
        targetLean = -0.22;
        targetGuard = 1;
        break;
      case 'jab_windup':
        targetLean = -0.28;
        targetJab = -0.25;
        break;
      case 'jab_active':
        targetLean = 0.85;
        targetJab = 1.05;
        break;
      case 'jab_recover':
        targetLean = 0.25;
        targetJab = 0.25;
        break;
      case 'hook_windup':
        targetLean = -0.36;
        targetHook = -0.45;
        break;
      case 'hook_active':
        targetLean = 0.92;
        targetHook = 1.15;
        break;
      case 'hook_recover':
        targetLean = 0.28;
        targetHook = 0.25;
        break;
      case 'cross_windup':
        targetLean = -0.35;
        targetCross = -0.38;
        break;
      case 'cross_active':
        targetLean = 1.08;
        targetCross = 1.25;
        break;
      case 'cross_recover':
        targetLean = 0.3;
        targetCross = 0.28;
        break;
      case 'sweep_windup':
        targetLean = -0.45;
        targetSweep = -0.55;
        break;
      case 'sweep_active':
        targetLean = 0.96;
        targetSweep = 1.2;
        break;
      case 'sweep_recover':
        targetLean = 0.32;
        targetSweep = 0.25;
        break;
      case 'uppercut_windup':
        targetLean = -0.45;
        targetUpper = -0.35;
        break;
      case 'uppercut_active':
        targetLean = 1.0;
        targetUpper = 1.1;
        break;
      case 'uppercut_recover':
        targetLean = 0.35;
        targetUpper = 0.3;
        break;
      case 'hammer_windup':
        targetLean = -0.6;
        targetHammer = -1.0;
        break;
      case 'hammer_active':
        targetLean = 1.15;
        targetHammer = 1.15;
        break;
      case 'hammer_recover':
        targetLean = 0.45;
        targetHammer = 0.32;
        break;
      case 'flurry_windup':
        targetLean = -0.25;
        targetJab = -0.25;
        targetUpper = -0.2;
        break;
      case 'flurry_active':
        if (f.flurryStep === 1) {
          targetLean = 0.88;
          targetJab = 1.18;
          targetUpper = -0.15;
        } else if (f.flurryStep === 2) {
          targetLean = 0.94;
          targetJab = -0.15;
          targetUpper = 1.05;
        } else {
          targetLean = 1.12;
          targetJab = 1.32;
          targetUpper = 0.2;
        }
        break;
      case 'flurry_recover':
        targetLean = 0.3;
        targetJab = 0.25;
        break;
      case 'super_windup':
        targetLean = -0.68;
        targetUpper = -0.5;
        break;
      case 'super_active':
        targetLean = 1.2;
        targetUpper = 1.25;
        break;
      case 'super_recover':
        targetLean = 0.45;
        targetUpper = 0.35;
        break;
      case 'hitstun':
      case 'guard_break':
        targetLean = -0.55;
        break;
      case 'head_popped':
        targetLean = -0.7;
        break;
      default:
        break;
    }

    const lerp = Math.min(1, dt * 0.022);
    const punchLerp = Math.min(1, dt * (f.action === 'flurry_active' ? 0.06 : 0.032));
    f.waistLean += (targetLean - f.waistLean) * lerp;
    f.guardRaise += (targetGuard - f.guardRaise) * lerp;
    f.armJabExt += (targetJab - f.armJabExt) * punchLerp;
    f.armHookExt += (targetHook - f.armHookExt) * Math.min(1, dt * 0.032);
    f.armCrossExt += (targetCross - f.armCrossExt) * Math.min(1, dt * 0.042);
    f.armSweepExt += (targetSweep - f.armSweepExt) * Math.min(1, dt * 0.032);
    f.armUpperExt += (targetUpper - f.armUpperExt) * punchLerp;
    f.armHammerExt += (targetHammer - f.armHammerExt) * Math.min(1, dt * 0.028);

    const targetHead = f.action === 'head_popped' ? 1.0 : 0.0;
    const force = (targetHead - f.headTilt) * 0.00055;
    f.headSpringVel = (f.headSpringVel + force * dt) * Math.pow(0.86, dt / 16);
    f.headTilt = Math.max(-0.2, Math.min(1.25, f.headTilt + f.headSpringVel * dt));
  }

  public replayVfxEvent(ev: VfxEvent): void {
    const prevTap = this.onVfx;
    this.onVfx = undefined;
    try {
      switch (ev[0]) {
        case 'b':
          this.spawnBurst(ev[1], ev[2], ev[3], ev[4], ev[5]);
          break;
        case 'p':
          this.spawnPuff(ev[1], ev[2], ev[3]);
          break;
        case 'u':
          this.spawnBubbles(ev[1], ev[2], ev[3]);
          break;
        case 'l':
          this.spawnBolts(ev[1], ev[2], ev[3]);
          break;
        case 't':
          this.spawnToastSlices(ev[1], ev[2], ev[3]);
          break;
        case 'g':
          this.spawnGumballs(ev[1], ev[2], ev[3]);
          break;
        case 'c':
          this.spawnCallout(ev[1], ev[2], ev[3], ev[4], ev[5], ev[6], ev[7]);
          break;
      }
      if (this.state.particles.length > 64) {
        this.state.particles.splice(0, this.state.particles.length - 64);
      }
      if (this.state.callouts.length > 10) {
        this.state.callouts.splice(0, this.state.callouts.length - 10);
      }
    } finally {
      this.onVfx = prevTap;
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    kind: 'spark' | 'droplet' | 'star',
  ): void {
    this.onVfx?.(['b', Math.round(x), Math.round(y), color, count, kind]);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const speed = (kind === 'droplet' ? 0.14 : 0.22) + Math.random() * 0.24;
      const maxLife = 320 + Math.random() * 280;
      this.state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (kind === 'droplet' ? 0.12 : 0.06),
        size: kind === 'star' ? 7 + Math.random() * 6 : 4 + Math.random() * 4.5,
        color,
        alpha: 1,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.015,
      });
    }
  }

  private spawnPuff(x: number, y: number, color: string): void {
    this.onVfx?.(['p', Math.round(x), Math.round(y), color]);
    for (let i = 0; i < 6; i++) {
      const maxLife = 320 + Math.random() * 180;
      this.state.particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.07 - Math.random() * 0.1,
        size: 7 + Math.random() * 7,
        color,
        alpha: 0.88,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'puff',
        rotation: 0,
        vRot: 0,
      });
    }
  }

  private spawnBubbles(x: number, y: number, count: number): void {
    this.onVfx?.(['u', Math.round(x), Math.round(y), count]);
    for (let i = 0; i < count; i++) {
      const maxLife = 650 + Math.random() * 350;
      this.state.particles.push({
        x: x + (Math.random() - 0.5) * 34,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 0.16,
        vy: -0.14 - Math.random() * 0.16,
        size: 6 + Math.random() * 8,
        color: '#E0F2FE',
        alpha: 0.9,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'bubble',
        rotation: 0,
        vRot: 0,
      });
    }
  }

  private spawnBolts(x: number, y: number, count: number): void {
    this.onVfx?.(['l', Math.round(x), Math.round(y), count]);
    for (let i = 0; i < count; i++) {
      const maxLife = 420 + Math.random() * 240;
      const a = Math.random() * Math.PI * 2;
      this.state.particles.push({
        x,
        y,
        vx: Math.cos(a) * (0.2 + Math.random() * 0.18),
        vy: Math.sin(a) * (0.2 + Math.random() * 0.18) - 0.12,
        size: 9 + Math.random() * 5,
        color: '#38BDF8',
        alpha: 1,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'bolt',
        rotation: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.02,
      });
    }
  }

  private spawnToastSlices(x: number, y: number, count: number): void {
    this.onVfx?.(['t', Math.round(x), Math.round(y), count]);
    for (let i = 0; i < count; i++) {
      const maxLife = 950;
      this.state.particles.push({
        x: x + (i === 0 ? -10 : 10),
        y,
        vx: (Math.random() - 0.5) * 0.22,
        vy: -0.42 - Math.random() * 0.14,
        size: 22,
        color: '#D97706',
        alpha: 1,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'toast',
        rotation: (Math.random() - 0.5) * 0.6,
        vRot: (Math.random() - 0.5) * 0.012,
      });
    }
  }

  private spawnGumballs(x: number, y: number, count: number): void {
    this.onVfx?.(['g', Math.round(x), Math.round(y), count]);
    const colors = ['#EF4444', '#3B82F6', '#FACC15', '#22C55E', '#EC4899', '#A855F7', '#F97316'];
    for (let i = 0; i < count; i++) {
      const maxLife = 1050 + Math.random() * 450;
      this.state.particles.push({
        x: x + (Math.random() - 0.5) * 28,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 0.42,
        vy: -0.22 - Math.random() * 0.3,
        size: 7.5 + Math.random() * 3.5,
        color: colors[i % colors.length],
        alpha: 1,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'gumball',
        rotation: 0,
        vRot: 0,
      });
    }
  }

  private spawnCallout(
    text: string,
    subtext: string | undefined,
    x: number,
    y: number,
    color: string,
    stroke: string,
    scale = 1,
  ): void {
    this.onVfx?.([
      'c',
      text,
      subtext,
      Math.round(x),
      Math.round(y),
      color,
      stroke,
      Math.round(scale * 100) / 100,
    ]);
    this.state.callouts.push({
      text,
      subtext,
      x,
      y,
      color,
      stroke,
      lifeMs: 880,
      maxLifeMs: 880,
      scale,
    });
  }

  private updateParticles(dt: number): void {
    const list = this.state.particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.lifeMs -= dt;
      if (p.lifeMs <= 0) {
        list.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'droplet' || p.kind === 'toast') {
        p.vy += 0.00095 * dt;
      } else if (p.kind === 'gumball') {
        p.vy += 0.0011 * dt;
        if (p.y > 404) {
          p.y = 404;
          p.vy = -Math.abs(p.vy) * 0.62;
          p.vx *= 0.86;
        }
      } else if (p.kind === 'bubble') {
        p.vx += Math.sin(p.lifeMs * 0.02) * 0.0004 * dt;
      } else if (p.kind === 'puff') {
        p.size += dt * 0.02;
      }
      p.rotation += p.vRot * dt;
      p.alpha = Math.min(1, p.lifeMs / (p.maxLifeMs * 0.45));
    }
  }

  private updateCallouts(dt: number): void {
    const list = this.state.callouts;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      c.lifeMs -= dt;
      c.y -= dt * 0.038;
      if (c.lifeMs <= 0) {
        list.splice(i, 1);
      }
    }
  }
}
