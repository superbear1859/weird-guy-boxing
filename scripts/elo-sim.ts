import { PunchOutAI } from '../src/ai';
import {
  getBotArchetype,
  getCrossRecoverMs,
  getCrossWindupMs,
  getEffectiveStats,
  getFeintParams,
  getParryWindowMs,
  getSweepRecoverMs,
  getSweepWindupMs,
} from '../src/archetypes';
import { createMatch, MatchEngine } from '../src/engine';
import { ALL_BOT_IDS, BOT_ROSTER } from '../src/roster';
import type {
  BotId,
  BotTraitId,
  FighterInput,
  FighterState,
  GameMode,
  MatchResult,
  MatchState,
  PunchKind,
} from '../src/types';

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) so runs are reproducible across iterations
// ---------------------------------------------------------------------------
function installSeededRandom(seed: number): () => void {
  const orig = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    Math.random = orig;
  };
}

function emptyInput(): FighterInput {
  return {
    jabPressed: false,
    hookPressed: false,
    crossPressed: false,
    sweepPressed: false,
    uppercutPressed: false,
    hammerPressed: false,
    dodgePressed: false,
    blockHeld: false,
  };
}

// ---------------------------------------------------------------------------
// Trait Multiplier Helper (mirrors evaluateBotTrait in src/engine.ts for AI)
// ---------------------------------------------------------------------------
type AttackButton = 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer';

function estimateTraitMultiplier(
  traitId: BotTraitId,
  kind: PunchKind,
  isCounter: boolean,
  wasGuarding: boolean,
  defenderHpRatio: number,
  _attackerCombo: number,
): number {
  switch (traitId) {
    case 'chrome-shell':
      if (kind === 'jab' && !isCounter) return 0.6;
      if (kind === 'uppercut' || kind === 'hammer') return 1.3;
      return 1;
    case 'rubber-bounce':
      if ((kind === 'uppercut' || kind === 'hammer') && !isCounter && !wasGuarding) return 0.58;
      if (kind === 'hook') return 1.3;
      if (kind === 'jab' || kind === 'flurry') return 1.25;
      return 1;
    case 'hydro-sponge':
      if (kind === 'super') return defenderHpRatio > 0.45 ? 0.5 : 1;
      if (kind === 'hammer' && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'hook') return 1.3;
      if (kind === 'uppercut') return 1.25;
      return 1;
    case 'torque-clutch':
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) return 0.62;
      if (kind === 'uppercut' || isCounter) return 1.3;
      return 1;
    case 'whirl-blades':
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) return 0.58;
      if (kind === 'hammer') return 1.3;
      if (isCounter) return 1.35;
      return 1;
    case 'iron-carapace':
      if (kind === 'hammer') return 1.35;
      if (kind === 'hook') return 1.3;
      if (wasGuarding && (kind === 'uppercut' || kind === 'super')) return 1.35;
      if (kind === 'jab' && !isCounter) return 0.65;
      return 1;
    case 'polarity-repel':
      if ((kind === 'uppercut' || kind === 'hammer') && !isCounter && !wasGuarding) return 0.55;
      if (kind === 'hook') return 1.3;
      if (kind === 'jab' || kind === 'flurry') return 1.25;
      if (kind === 'super') return 1.15;
      return 1;
    case 'caffeine-rush':
      if ((kind === 'uppercut' || kind === 'hook') && !isCounter && !wasGuarding) return 0.62;
      if (kind === 'hammer') return 1.3;
      if (kind === 'jab' || kind === 'flurry') return 1.25;
      return 1;
    case 'sugar-shell':
      if ((kind === 'jab' || kind === 'hammer') && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'hook') return 1.3;
      if (isCounter) return 1.35;
      return 1;
    case 'mech-overdrive':
      if ((kind === 'jab' || kind === 'uppercut') && !isCounter && !wasGuarding) return 0.52;
      if (kind === 'hammer') return 1.25;
      if (kind === 'hook') return 1.22;
      if (isCounter) return 1.3;
      return 1;
    case 'precision-brace':
      if ((kind === 'uppercut' || kind === 'hook') && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'jab' || kind === 'flurry' || isCounter) return 1.25;
      return 1;
    case 'spring-tail':
      if (kind === 'uppercut') return 1.3;
      if (kind === 'hammer') return 1.25;
      if ((kind === 'jab' || kind === 'hook') && !isCounter && !wasGuarding) return 0.62;
      return 1;
    case 'titan-pressure':
      if (kind === 'hammer') return 1.25;
      if (!isCounter && kind !== 'super' && !((kind === 'hook' || kind === 'sweep') && wasGuarding)) {
        return 0.62;
      }
      if (isCounter) return 1.4;
      if (kind === 'super') return 1.1;
      return 1;
    case 'prickly-thorns':
      if (kind === 'jab' && !isCounter && !wasGuarding) return 0.5; // includes 2-HP recoil penalty
      if (kind === 'hook' || kind === 'sweep') return 1.3;
      return 1;
    case 'blinding-flash':
      if (kind === 'hammer' && !isCounter && !wasGuarding) return 0.55;
      if (kind === 'cross' || kind === 'hook') return 1.3;
      return 1;
    case 'radiation-shield':
      if (kind === 'super') return defenderHpRatio > 0.45 ? 0.55 : 1;
      if (kind === 'hook' && !isCounter) return 0.55;
      if (kind === 'hammer' || kind === 'cross') return 1.35;
      return 1;
    case 'turbo-draft':
      if ((kind === 'cross' || kind === 'sweep') && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'uppercut' || kind === 'hammer') return 1.3;
      return 1;
    case 'clockwork-spring':
      if ((kind === 'jab' || kind === 'sweep') && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'cross' || isCounter) return 1.35;
      return 1;
    case 'cryo-armor':
      if ((kind === 'hook' || kind === 'uppercut') && !isCounter && !wasGuarding) return 0.58;
      if (kind === 'sweep' || kind === 'hammer' || kind === 'super') return 1.32;
      return 1;
    case 'suction-vortex':
      if ((kind === 'jab' || kind === 'cross') && !isCounter && !wasGuarding) return 0.68;
      if (kind === 'hook' || kind === 'uppercut') return 1.28;
      return 1;
    case 'kernel-pop':
      if ((kind === 'hammer' || kind === 'uppercut') && !isCounter && !wasGuarding) return 0.66;
      if (kind === 'sweep' || kind === 'jab') return 1.26;
      return 1;
    case 'pixel-read':
      if ((kind === 'hook' || kind === 'sweep') && !isCounter && !wasGuarding) return 0.64;
      if (kind === 'cross' || isCounter || kind === 'flurry') return 1.28;
      return 1;
    case 'spin-drum':
      if ((kind === 'jab' || kind === 'cross' || kind === 'flurry') && !isCounter && !wasGuarding) return 0.65;
      if (kind === 'hook' || kind === 'hammer' || kind === 'super') return 1.28;
      return 1;
    case 'forged-iron':
      if ((kind === 'jab' || kind === 'sweep' || kind === 'hook') && !isCounter && !wasGuarding) return 0.62;
      if (isCounter || kind === 'cross' || kind === 'uppercut') return 1.3;
      return 1;
    case 'apex-overdrive':
      if (kind === 'super') return defenderHpRatio > 0.35 ? 0.65 : 1.15;
      if (isCounter) return 1.4;
      if (kind === 'hammer' || kind === 'sweep') return 1.3;
      if ((kind === 'jab' || kind === 'cross' || kind === 'hook') && !wasGuarding) return 0.52;
      return 1;
  }
}

function canOppSurviveSuperPop(opp: FighterState): boolean {
  const traitId = BOT_ROSTER[opp.chassisId].trait.id;
  const hpRatio = opp.hp / opp.maxHp;
  if (traitId === 'hydro-sponge' || traitId === 'radiation-shield') return hpRatio > 0.45;
  if (traitId === 'apex-overdrive') return hpRatio > 0.35;
  return false;
}

// ---------------------------------------------------------------------------
// Standardized AI Player Interface + Profiles (Option B & Option A baseline)
// ---------------------------------------------------------------------------
interface BotController {
  reset(): void;
  update(dtMs: number, me: FighterState, opp: FighterState, match: MatchState): FighterInput;
}

interface StandardizedPlayerConfig {
  name: string;
  /** Minimum ms elapsed in opponent windup before this player reacts */
  reactionMs: number;
  /** Probability of reacting to an incoming attack when able */
  defenseRate: number;
  /** Probability of timing a dodge cleanly for Perfect Dodge vs slightly early/late */
  perfectDodgeSkill: number;
  /** Probability of going for a Piston Cross interrupt when window permits */
  interruptRate: number;
  /** Probability of converting a Perfect Dodge / Parry / Baited Dodge into a Flurry */
  perfectPunishRate: number;
  /** How strongly the player weights opponent trait weaknesses/resistances (0 = blind, 1 = full) */
  traitAwareness: number;
  /** Neutral attack cooldown range [min, max] ms */
  neutralCooldownMs: [number, number];
  /** Probability of holding a brief neutral guard */
  neutralBlockRate: number;
  /** Softmax temperature (lower = greedier optimal pick, higher = more varied mix) */
  temperature: number;
  /** Probability of proactively arming a Block-Cancel Feint on Hook/Sweep/Uppercut/Hammer */
  feintRate: number;
  /** Probability of attempting a late-timed Parry vs safe early Block */
  parrySkill: number;
  /** Baseline rate (per second) of nervous/anticipation dodges in open neutral */
  neutralDodgeRate: number;
}

const STANDARD_PROFILES: Record<'competitive' | 'intermediate', StandardizedPlayerConfig> = {
  competitive: {
    name: 'Competitive (Trait-Aware)',
    reactionMs: 120,
    defenseRate: 0.72,
    perfectDodgeSkill: 0.76,
    interruptRate: 0.3,
    perfectPunishRate: 0.9,
    traitAwareness: 1.0,
    neutralCooldownMs: [140, 310],
    neutralBlockRate: 0.14,
    temperature: 0.35,
    feintRate: 0.2,
    parrySkill: 0.48,
    neutralDodgeRate: 0.12,
  },
  intermediate: {
    name: 'Intermediate (Generalist)',
    reactionMs: 185,
    defenseRate: 0.48,
    perfectDodgeSkill: 0.46,
    interruptRate: 0.14,
    perfectPunishRate: 0.72,
    traitAwareness: 0.4,
    neutralCooldownMs: [210, 440],
    neutralBlockRate: 0.18,
    temperature: 0.72,
    feintRate: 0.12,
    parrySkill: 0.28,
    neutralDodgeRate: 0.28,
  },
};

class StandardizedAIPlayer implements BotController {
  private cfg: StandardizedPlayerConfig;
  private neutralCooldownMs = 0;
  private holdBlockMs = 0;
  private plannedReaction: 'none' | 'dodge' | 'block' | 'cross' | 'ignore' = 'none';
  private plannedDodgeAtRemainingMs = 0;
  private plannedDodgeFireInMs = 0;
  private plannedBlockAtRemainingMs = 999;
  private lastTrackedOppAction = '';
  private lastTrackedOppTimer = -1;
  private feintArmed = false;
  private feintTargetFrac = 0.64;
  private timeSinceOppFeintMs = 9999;
  private lastOppFeintTimerMs = 0;
  private lastPerfectTimerMs = 0;
  private flurryPlan: 'none' | 'wait' | 'skip' = 'none';
  private flurryDelayMs = 0;

  constructor(cfg: StandardizedPlayerConfig) {
    this.cfg = cfg;
    this.reset();
  }

  public reset(): void {
    this.neutralCooldownMs = 120 + Math.random() * 180;
    this.holdBlockMs = 0;
    this.plannedReaction = 'none';
    this.plannedDodgeAtRemainingMs = 0;
    this.plannedDodgeFireInMs = 0;
    this.plannedBlockAtRemainingMs = 999;
    this.lastTrackedOppAction = '';
    this.lastTrackedOppTimer = -1;
    this.feintArmed = false;
    this.feintTargetFrac = 0.64;
    this.timeSinceOppFeintMs = 9999;
    this.lastOppFeintTimerMs = 0;
    this.lastPerfectTimerMs = 0;
    this.flurryPlan = 'none';
    this.flurryDelayMs = 0;
  }

  private getSkillFactor(): number {
    return Math.max(0.35, Math.min(1, 1 - (this.cfg.reactionMs - 120) / 200));
  }

  public update(
    dtMs: number,
    me: FighterState,
    opp: FighterState,
    match: MatchState,
  ): FighterInput {
    const input = emptyInput();
    if (match.phase !== 'fighting') return input;

    this.neutralCooldownMs = Math.max(0, this.neutralCooldownMs - dtMs);
    this.holdBlockMs = Math.max(0, this.holdBlockMs - dtMs);
    const skillFactor = this.getSkillFactor();

    const myStats = getEffectiveStats(me.chassisId);
    const myArch = getBotArchetype(me.chassisId);
    const oppTrait = BOT_ROSTER[opp.chassisId].trait.id;
    const myCrossWindup = getCrossWindupMs(me.chassisId);
    const feintCost = getFeintParams(me.chassisId).costPsi;
    const adapt = this.cfg.traitAwareness;

    // Track opponent Feint onset via feintBaitTimerMs (persists past the 115ms taunt recovery!)
    if (opp.feintBaitTimerMs > this.lastOppFeintTimerMs + 50) {
      this.timeSinceOppFeintMs = 0;
    } else if (opp.feintBaitTimerMs > 0) {
      this.timeSinceOppFeintMs += dtMs;
    } else {
      this.timeSinceOppFeintMs = 9999;
    }
    this.lastOppFeintTimerMs = opp.feintBaitTimerMs;

    // 0. Proactive Block-Cancel Feint on medium/heavy windups (64%–78%)
    const inFeintableWindup =
      me.action === 'hook_windup' ||
      me.action === 'sweep_windup' ||
      me.action === 'uppercut_windup' ||
      me.action === 'hammer_windup';
    if (inFeintableWindup && this.feintArmed) {
      const targetMs = Math.max(60, me.actionDurationMs * this.feintTargetFrac);
      const reachedProactiveCancel =
        me.actionTimerMs >= targetMs && me.actionTimerMs <= me.actionDurationMs * 0.8;
      const spottedEarlyDodge =
        opp.action === 'dodge' &&
        opp.actionTimerMs >= this.cfg.reactionMs * 0.65 &&
        me.actionTimerMs >= 55 &&
        me.actionTimerMs <= me.actionDurationMs * 0.8;
      if ((reachedProactiveCancel || spottedEarlyDodge) && me.pressure >= feintCost + 8) {
        input.blockHeld = true;
        this.feintArmed = false;
        this.neutralCooldownMs = 220;
        return input;
      }
    } else if (!inFeintableWindup) {
      this.feintArmed = false;
    }

    // Track new opponent attack windup so we commit to one human-like decision per attack
    const oppInWindup = opp.action.endsWith('_windup');
    const oppRecentlyFeinted = opp.feintBaitTimerMs > 0 && this.timeSinceOppFeintMs <= this.cfg.reactionMs;
    const isNewOppAttack =
      oppInWindup &&
      (opp.action !== this.lastTrackedOppAction || opp.actionTimerMs < this.lastTrackedOppTimer);

    if (isNewOppAttack) {
      this.planDefense(me, opp, myCrossWindup, match.mode);
    }
    if (oppInWindup && this.plannedReaction === 'dodge') {
      const remainingToHit = Math.max(0, opp.actionDurationMs - opp.actionTimerMs) + 16;
      this.plannedDodgeFireInMs = Math.max(0, remainingToHit - this.plannedDodgeAtRemainingMs);
    } else if (oppRecentlyFeinted && this.plannedReaction === 'dodge') {
      // Human Feint-Commit Lag: defenders can't abort a planned dodge until reactionMs after the Feint!
      this.plannedDodgeFireInMs = Math.max(0, this.plannedDodgeFireInMs - dtMs);
    } else if (!oppInWindup) {
      this.plannedReaction = 'none';
    }
    this.lastTrackedOppAction = opp.action;
    this.lastTrackedOppTimer = opp.actionTimerMs;

    // 1. Perfect-Dodge / Parry / Baited-Dodge Flurry Punish (single roll + human confirmation delay)
    if (me.perfectDodgeTimerMs > 0) {
      if (me.perfectDodgeTimerMs > this.lastPerfectTimerMs + 40) {
        if (Math.random() < this.cfg.perfectPunishRate) {
          this.flurryPlan = 'wait';
          this.flurryDelayMs =
            this.cfg.reactionMs * 0.55 + Math.random() * (this.cfg.reactionMs * 0.5);
        } else {
          this.flurryPlan = 'skip';
          this.flurryDelayMs = 0;
        }
      }
      this.lastPerfectTimerMs = me.perfectDodgeTimerMs;
      if (this.flurryPlan === 'wait') {
        this.flurryDelayMs = Math.max(0, this.flurryDelayMs - dtMs);
        if (
          this.flurryDelayMs <= 0 &&
          (me.action === 'dodge' || me.action === 'idle' || me.action === 'block')
        ) {
          this.flurryPlan = 'none';
          const oppRemainingBusy =
            opp.action.endsWith('_active') || opp.action.endsWith('_recover')
              ? Math.max(0, opp.actionDurationMs - opp.actionTimerMs)
              : 0;
          if (me.pressure >= 100 && !canOppSurviveSuperPop(opp) && oppRemainingBusy >= 260) {
            input.uppercutPressed = true;
            this.neutralCooldownMs = 240;
            return input;
          }
          const flurryMult = estimateTraitMultiplier(
            oppTrait,
            'flurry',
            true,
            false,
            opp.hp / opp.maxHp,
            me.comboCount,
          );
          const flurryExpected =
            myStats.jabDamage *
            3.0 *
            1.55 *
            (myArch === 'crusher' ? 0.8 : myArch === 'acrobat' ? 1.12 : 1) *
            flurryMult;
          const hammerMult = estimateTraitMultiplier(
            oppTrait,
            'hammer',
            true,
            false,
            opp.hp / opp.maxHp,
            me.comboCount,
          );
          const hookMult = estimateTraitMultiplier(
            oppTrait,
            'hook',
            true,
            false,
            opp.hp / opp.maxHp,
            me.comboCount,
          );
          const hookExpected = myStats.hookDamage * 1.55 * hookMult;

          if (myArch === 'crusher') {
            const upperMult = estimateTraitMultiplier(
              oppTrait,
              'uppercut',
              true,
              false,
              opp.hp / opp.maxHp,
              me.comboCount,
            );
            if (upperMult > hammerMult && me.pressure < 100) {
              input.uppercutPressed = true;
            } else {
              input.hammerPressed = true;
            }
          } else if (hookExpected > flurryExpected * 1.05 && opp.pressure >= 45) {
            input.hookPressed = true;
          } else {
            input.jabPressed = true;
          }
          this.neutralCooldownMs = 200;
          return input;
        }
      }
    } else {
      this.lastPerfectTimerMs = 0;
      this.flurryPlan = 'none';
      this.flurryDelayMs = 0;
    }

    // Cannot act while committed to an animation (except counter-canceling out of a normal dodge)
    if (
      me.action !== 'idle' &&
      me.action !== 'block' &&
      !(me.action === 'dodge' && me.whiffDodgeTimerMs > 0)
    ) {
      return input;
    }

    // 1b. Biting on an opponent Feint within human reaction lag -> triggers BAITED!
    if (
      oppRecentlyFeinted &&
      this.plannedReaction === 'dodge' &&
      me.dodgeCooldownMs <= 0 &&
      this.plannedDodgeFireInMs <= 0
    ) {
      input.dodgePressed = true;
      this.plannedReaction = 'none';
      this.neutralCooldownMs = 150;
      return input;
    }

    // 2. Execute planned defense against incoming windup
    if (oppInWindup && opp.actionTimerMs >= this.cfg.reactionMs) {
      const remainingToHit = Math.max(0, opp.actionDurationMs - opp.actionTimerMs) + 16;

      if (this.plannedReaction === 'cross') {
        if (remainingToHit > myCrossWindup + 12) {
          input.crossPressed = true;
          this.plannedReaction = 'none';
          this.neutralCooldownMs = 220;
          return input;
        }
      } else if (this.plannedReaction === 'dodge') {
        if (me.dodgeCooldownMs <= 0 && remainingToHit <= this.plannedDodgeAtRemainingMs) {
          input.dodgePressed = true;
          this.plannedReaction = 'none';
          this.neutralCooldownMs = 150;
          return input;
        }
        if (remainingToHit <= myStats.dodgeMs + 140) {
          return input;
        }
      } else if (this.plannedReaction === 'block') {
        if (remainingToHit <= this.plannedBlockAtRemainingMs) {
          input.blockHeld = true;
        }
        return input;
      }
    }

    // 2b. Post-Feint Bait Patience: if opponent bit on our Feint and is mid-dodge, WAIT for BAITED!
    if (me.feintBaitTimerMs > 0 && opp.action === 'dodge') {
      return input;
    }

    // 3. Punish Guard Break or Open Counter Window
    const oppDodgesSoFar = match.boutStats[opp.side].dodges;
    if (opp.action === 'guard_break' || opp.counterWindowMs > 0) {
      const oppOpenMs =
        opp.action === 'guard_break'
          ? Math.max(0, opp.actionDurationMs - opp.actionTimerMs)
          : opp.counterWindowMs;
      if (me.pressure >= 100 && !canOppSurviveSuperPop(opp) && oppOpenMs >= 320) {
        input.uppercutPressed = true;
        this.neutralCooldownMs = 260;
        return input;
      }
      const punish = this.pickBestAttack(me, opp, true, oppOpenMs, oppDodgesSoFar);
      this.pressAttack(input, punish);
      this.neutralCooldownMs = 180;
      return input;
    }

    // 4. Neutral Guard Hold (Block stops Jabs, Crosses & Hydro-Sweeps!)
    if (this.holdBlockMs > 0) {
      if (
        opp.action === 'hook_windup' ||
        opp.action === 'uppercut_windup' ||
        opp.action === 'hammer_windup' ||
        opp.action === 'super_windup'
      ) {
        this.holdBlockMs = 0;
      } else {
        input.blockHeld = true;
        return input;
      }
    }

    // 5. Super opportunity in neutral
    if (me.pressure >= 100 && this.neutralCooldownMs <= 0) {
      const superSafe = !canOppSurviveSuperPop(opp) && opp.action !== 'block';
      if (superSafe && Math.random() < 0.72) {
        input.uppercutPressed = true;
        this.neutralCooldownMs = this.rollNeutralCooldown(myArch, adapt);
        return input;
      }
    }

    // 5b. Occasional human anticipation / nervous dodge in neutral or end of opp recovery (-> WHIFF DODGE!)
    const oppOpenForAnticipation =
      opp.action === 'idle' ||
      opp.action === 'block' ||
      (opp.action.endsWith('_recover') && opp.actionDurationMs - opp.actionTimerMs <= 160);
    const neutralDodgeScale =
      myArch === 'wall' ? 1 - 0.55 * adapt : myArch === 'acrobat' ? 1 + 0.35 * adapt : 1;
    const neutralDodgePerSec =
      this.cfg.neutralDodgeRate * neutralDodgeScale * (1 + (1 - skillFactor) * 1.8);
    if (
      me.action === 'idle' &&
      oppOpenForAnticipation &&
      me.dodgeCooldownMs <= 0 &&
      Math.random() < (neutralDodgePerSec * dtMs) / 1000
    ) {
      input.dodgePressed = true;
      this.neutralCooldownMs = 180;
      return input;
    }

    // 6. Neutral Offense / Guard Mix
    if (this.neutralCooldownMs <= 0) {
      const neutralBlockRate =
        myArch === 'wall'
          ? this.cfg.neutralBlockRate + 0.16 * adapt
          : myArch === 'acrobat'
            ? this.cfg.neutralBlockRate * (1 - 0.55 * adapt)
            : this.cfg.neutralBlockRate;
      if (opp.action !== 'block' && Math.random() < neutralBlockRate) {
        this.holdBlockMs = (myArch === 'wall' ? 280 : 200) + Math.random() * 180;
        this.neutralCooldownMs = 120;
        input.blockHeld = true;
        return input;
      }

      const move = this.pickBestAttack(me, opp, false, 999, oppDodgesSoFar);
      this.pressAttack(input, move);
      // Humans feint more when facing a dodgy opponent and on Sniper/Crusher cheap-feint bots
      const archFeintBonus =
        myArch === 'sniper' || myArch === 'crusher' ? 1 + 0.45 * adapt : 1;
      const adaptiveFeint =
        opp.action === 'block'
          ? this.cfg.feintRate * 0.2
          : oppDodgesSoFar >= 2
            ? Math.min(0.5, this.cfg.feintRate * 1.55 * archFeintBonus)
            : this.cfg.feintRate * 0.6 * archFeintBonus;
      this.feintArmed =
        (move === 'hook' || move === 'sweep' || move === 'uppercut' || move === 'hammer') &&
        me.pressure >= feintCost + 10 &&
        Math.random() < adaptiveFeint;
      if (this.feintArmed) {
        this.feintTargetFrac = 0.64 + Math.random() * 0.14;
      }
      this.neutralCooldownMs = this.rollNeutralCooldown(myArch, adapt);
      return input;
    }

    return input;
  }

  private planBlockTiming(me: FighterState, mode: GameMode, forceParry = false): void {
    const skillFactor = this.getSkillFactor();
    const myArch = getBotArchetype(me.chassisId);
    const adapt = this.cfg.traitAwareness;
    const parryWin = getParryWindowMs(me.chassisId, me.isAi, mode);
    const windowScale = parryWin > 0 ? parryWin / 180 : 0;
    const baseParrySkill = this.cfg.parrySkill + (myArch === 'wall' ? 0.14 * adapt : 0);
    const effectiveParrySkill = Math.min(0.95, baseParrySkill * windowScale);
    if (parryWin > 0 && (forceParry || Math.random() < effectiveParrySkill)) {
      const lateMissChance = Math.min(
        0.42,
        (0.06 + (1 - skillFactor) * 0.16) * (180 / Math.max(90, parryWin)),
      );
      const hi = Math.max(60, parryWin - 20);
      this.plannedBlockAtRemainingMs =
        Math.random() < lateMissChance ? 8 : 48 + Math.random() * Math.max(12, hi - 48);
    } else {
      this.plannedBlockAtRemainingMs = 999;
    }
  }

  private planDefense(me: FighterState, opp: FighterState, myCrossWindup: number, mode: GameMode): void {
    const myStats = getEffectiveStats(me.chassisId);
    const myArch = getBotArchetype(me.chassisId);
    const adapt = this.cfg.traitAwareness;
    const totalToHit = opp.actionDurationMs + 16;

    // If attack is too fast to react to, ignore
    if (totalToHit <= this.cfg.reactionMs + 16) {
      this.plannedReaction = 'ignore';
      return;
    }

    const effectiveDefenseRate = Math.min(
      0.92,
      this.cfg.defenseRate + (myArch === 'acrobat' ? 0.12 * adapt : myArch === 'wall' ? 0.08 * adapt : 0),
    );
    if (Math.random() > effectiveDefenseRate) {
      this.plannedReaction = 'ignore';
      return;
    }

    const isFastBlockable =
      opp.action === 'jab_windup' ||
      opp.action === 'cross_windup' ||
      opp.action === 'flurry_windup' ||
      opp.action === 'sweep_windup';
    const isWallHookParryable = myArch === 'wall' && opp.action === 'hook_windup';
    const isSuper = opp.action === 'super_windup';
    const isFreshSweep =
      opp.action === 'sweep_windup' &&
      opp.currentAttackOverheat === 0 &&
      opp.currentAttackStale === 0;
    const effectiveInterruptRate = Math.min(
      0.8,
      this.cfg.interruptRate + (myArch === 'sniper' ? 0.16 * adapt : 0),
    );

    // Undodgeable attack or fresh Dodge-Catching Hydro-Sweep: Block or Cross-interrupt!
    if (opp.currentAttackUndodgeable || isFreshSweep) {
      if (
        isFreshSweep &&
        totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
        Math.random() < effectiveInterruptRate
      ) {
        this.plannedReaction = 'cross';
        return;
      }
      if (isFastBlockable || isSuper) {
        const sweepDodgeMistake =
          myArch === 'wall'
            ? 0.06
            : 0.2 + (1 - this.getSkillFactor()) * 0.28;
        if (
          isFreshSweep &&
          me.dodgeCooldownMs <= 0 &&
          Math.random() < sweepDodgeMistake
        ) {
          // Occasional human mistake: reflexively trying to dodge a fresh Hydro-Sweep!
          this.plannedReaction = 'dodge';
          this.plannedDodgeAtRemainingMs = 55 + Math.random() * 75;
          return;
        }
        this.plannedReaction = 'block';
        this.planBlockTiming(me, mode);
        return;
      }
      if (
        totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
        Math.random() < effectiveInterruptRate * 1.4
      ) {
        this.plannedReaction = 'cross';
        return;
      }
      this.plannedReaction = 'ignore';
      return;
    }

    // Can we interrupt slow windups with a Piston Cross?
    const canCrossInterrupt =
      totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
      opp.action !== 'jab_windup' &&
      opp.action !== 'flurry_windup';

    if (canCrossInterrupt && Math.random() < effectiveInterruptRate) {
      this.plannedReaction = 'cross';
      return;
    }

    // Against fast jabs/crosses/sweeps (and Hooks for Shield Walls!), mix block and dodge
    if (isFastBlockable || isWallHookParryable) {
      const baseBlockPref =
        myArch === 'wall'
          ? isWallHookParryable
            ? 0.65 * adapt
            : 0.55 + 0.32 * adapt
          : myArch === 'acrobat'
            ? 0.55 - 0.38 * adapt
            : myStats.guardMitigation === 0
              ? 0.72
              : 0.55;
      const preferBlock = (isFastBlockable && me.dodgeCooldownMs > 0) || Math.random() < baseBlockPref;
      if (preferBlock) {
        this.plannedReaction = 'block';
        this.planBlockTiming(me, mode, isWallHookParryable);
        return;
      }
    }

    // Otherwise plan a timed dodge targeting the Perfect Dodge window (scaled by real window!)
    if (me.dodgeCooldownMs <= 0) {
      this.plannedReaction = 'dodge';
      const perfectWinRatio = myStats.perfectWindowMs / 175;
      const baseDodgeSkill = this.cfg.perfectDodgeSkill + (myArch === 'acrobat' ? 0.1 * adapt : 0);
      const effectivePerfectSkill = Math.min(0.95, baseDodgeSkill * perfectWinRatio);
      if (Math.random() < effectivePerfectSkill) {
        const maxWin = Math.max(58, myStats.perfectWindowMs - 15);
        this.plannedDodgeAtRemainingMs = 48 + Math.random() * Math.max(10, maxWin - 48);
      } else {
        const earlyMissChance = Math.min(
          0.65,
          (0.1 + (1 - this.getSkillFactor()) * 0.28) * (175 / Math.max(100, myStats.perfectWindowMs)),
        );
        if (Math.random() < earlyMissChance) {
          // Too early -> dodge expires before hit (realistic human miss!)
          this.plannedDodgeAtRemainingMs = myStats.dodgeMs + 35 + Math.random() * 55;
        } else {
          this.plannedDodgeAtRemainingMs =
            myStats.perfectWindowMs +
            10 +
            Math.random() * Math.max(20, myStats.dodgeMs - myStats.perfectWindowMs - 20);
        }
      }
      return;
    }

    this.plannedReaction = isFastBlockable || isSuper ? 'block' : 'ignore';
    if (this.plannedReaction === 'block') this.planBlockTiming(me, mode);
  }

  private pickBestAttack(
    me: FighterState,
    opp: FighterState,
    isCounterWindow: boolean,
    maxWindupMs: number,
    oppDodgesSoFar = 0,
  ): AttackButton {
    const stats = getEffectiveStats(me.chassisId);
    const myArch = getBotArchetype(me.chassisId);
    const adapt = this.cfg.traitAwareness;
    const oppTrait = BOT_ROSTER[opp.chassisId].trait.id;
    const oppBlocking = opp.action === 'block';
    const oppHpRatio = opp.hp / opp.maxHp;

    const crossWindup = getCrossWindupMs(me.chassisId);
    const crossRecover = getCrossRecoverMs(me.chassisId);
    const sweepWindup = getSweepWindupMs(me.chassisId);
    const sweepRecover = getSweepRecoverMs(me.chassisId);

    const candidates: Array<{ btn: AttackButton; windup: number; totalCycle: number; baseDmg: number }> = [
      {
        btn: 'jab',
        windup: stats.jabWindupMs,
        totalCycle: stats.jabWindupMs + stats.jabActiveMs + stats.jabRecoverMs,
        baseDmg: stats.jabDamage,
      },
      {
        btn: 'hook',
        windup: stats.hookWindupMs,
        totalCycle: stats.hookWindupMs + stats.hookActiveMs + stats.hookRecoverMs,
        baseDmg: stats.hookDamage * (oppBlocking ? 1.15 : 1),
      },
      {
        btn: 'cross',
        windup: crossWindup,
        totalCycle: crossWindup + 115 + crossRecover,
        baseDmg: stats.jabDamage * 1.5,
      },
      {
        btn: 'sweep',
        windup: sweepWindup,
        totalCycle: sweepWindup + 130 + sweepRecover,
        baseDmg: stats.jabDamage * 1.45 * (myArch === 'blitzer' ? 1.1 : 1),
      },
      {
        btn: 'uppercut',
        windup: stats.uppercutWindupMs,
        totalCycle: stats.uppercutWindupMs + stats.uppercutActiveMs + stats.uppercutRecoverMs,
        baseDmg: stats.uppercutDamage,
      },
      {
        btn: 'hammer',
        windup: stats.hammerWindupMs,
        totalCycle: stats.hammerWindupMs + stats.hammerActiveMs + stats.hammerRecoverMs,
        baseDmg: stats.hammerDamage,
      },
    ];

    const scores: number[] = candidates.map((c) => {
      // Avoid wasting Super accidentally when we just want an uppercut in a bad spot
      if (c.btn === 'uppercut' && me.pressure >= 100 && canOppSurviveSuperPop(opp)) {
        return -5;
      }

      const rawMult = estimateTraitMultiplier(
        oppTrait,
        c.btn,
        isCounterWindow,
        oppBlocking,
        oppHpRatio,
        me.comboCount,
      );
      // Blend trait awareness between 1.0 (blind) and true multiplier
      const perceivedMult = 1 + (rawMult - 1) * this.cfg.traitAwareness;

      let value = c.baseDmg * perceivedMult;

      // Archetype offensive synergy preferences (scaled by player skill/traitAwareness)
      if (myArch === 'crusher' && (c.btn === 'uppercut' || c.btn === 'hammer')) {
        value *= 1 + 0.25 * adapt;
      } else if (myArch === 'blitzer') {
        if (c.btn === 'hook' || c.btn === 'sweep') value *= 1 + 0.2 * adapt;
        if (me.rapidSwingCount < 2 && me.lastAttackKind !== null && me.lastAttackKind !== c.btn) {
          value *= 1 + 0.22 * adapt;
        }
      } else if (myArch === 'sniper' && c.btn === 'cross' && !isCounterWindow) {
        value *= 0.88; // Save Snipers' Cross for reactive Interrupts rather than raw neutral spam
      }

      // Factor in current Block / Dodge interaction
      if (oppBlocking) {
        if (c.btn === 'jab' || c.btn === 'cross' || c.btn === 'sweep') {
          value *= 0.15; // blocked for chip (or Parried!)
        } else if (c.btn === 'hook') {
          value *= 1.4; // clean low bypass!
        } else if (c.btn === 'uppercut' || c.btn === 'hammer') {
          value *= myArch === 'crusher' ? 1.65 : 1.25; // guard break + free follow-up!
        }
      } else if (c.btn === 'sweep' && opp.action === 'dodge') {
        value *= 1.6; // fresh Hydro-Sweep catches Dodges!
      } else if (
        c.btn === 'sweep' &&
        !isCounterWindow &&
        oppDodgesSoFar >= 2 &&
        me.lastAttackKind !== 'sweep'
      ) {
        // Real players mix in fresh Hydro-Sweeps more often against dodgy opponents
        value *= oppDodgesSoFar >= 4 ? 1.9 : 1.65;
      }

      // Hook PSI drain utility when opponent has meaningful meter
      if (c.btn === 'hook' && opp.pressure >= 40) {
        value += stats.hookPressureDrain * 0.22 * perceivedMult;
      }

      // Speed/risk adjustment: slower windups are much easier for opponent to dodge/interrupt in neutral
      if (!isCounterWindow) {
        const dodgeRiskPenalty = Math.max(0.42, 1 - (c.windup - 150) / 560);
        const dpsFactor = 460 / c.totalCycle;
        value = value * dodgeRiskPenalty * Math.sqrt(dpsFactor);
      } else {
        // In a counter/guard-break window, penalize moves that won't land before window ends
        if (c.windup + 16 > maxWindupMs) {
          value *= 0.25;
        }
      }

      return value;
    });

    // Softmax sampling for realistic move variety
    const maxS = Math.max(...scores);
    const scale = Math.max(1, maxS * this.cfg.temperature);
    const weights = scores.map((s) => Math.exp((s - maxS) / scale));
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i].btn;
    }
    return candidates[0].btn;
  }

  private pressAttack(input: FighterInput, btn: AttackButton): void {
    if (btn === 'jab') input.jabPressed = true;
    else if (btn === 'hook') input.hookPressed = true;
    else if (btn === 'cross') input.crossPressed = true;
    else if (btn === 'sweep') input.sweepPressed = true;
    else if (btn === 'uppercut') input.uppercutPressed = true;
    else if (btn === 'hammer') input.hammerPressed = true;
  }

  private rollNeutralCooldown(arch = 'boss', adapt = 0): number {
    const [lo, hi] = this.cfg.neutralCooldownMs;
    const scale = arch === 'acrobat' ? 1 + 0.12 * adapt : 1;
    return (lo + Math.random() * (hi - lo)) * scale;
  }
}

// ---------------------------------------------------------------------------
// Headless Single-Match Runner
// ---------------------------------------------------------------------------
const SIM_DT_MS = 1000 / 60; // 60 Hz fixed timestep

function simulateMatch(
  botA: BotId,
  botB: BotId,
  ctrlA: BotController,
  ctrlB: BotController,
): MatchResult {
  // Use 'versus' mode so MatchEngine leaves both fighters under our controllers
  const state = createMatch('versus', botA, botA, botB, botB, 'hydro-lab');
  state.phase = 'fighting';
  state.phaseTimerMs = 0;

  const engine = new MatchEngine(state);
  ctrlA.reset();
  ctrlB.reset();

  engine.onRoundBreak = () => {
    engine.startNextRound();
    // Skip the 1.45s ready banner in headless sim
    engine.state.phase = 'fighting';
    engine.state.phaseTimerMs = 0;
    ctrlA.reset();
    ctrlB.reset();
  };

  let guardTicks = 0;
  const maxTicks = 60 * 400; // safety cap (400s game time)
  while (engine.state.phase !== 'match_end' && guardTicks < maxTicks) {
    const s = engine.state;
    let in0: FighterInput;
    let in1: FighterInput;
    if (s.phase === 'fighting' && s.hitStopMs <= 0) {
      in0 = ctrlA.update(SIM_DT_MS, s.fighters[0], s.fighters[1], s);
      in1 = ctrlB.update(SIM_DT_MS, s.fighters[1], s.fighters[0], s);
    } else {
      in0 = emptyInput();
      in1 = emptyInput();
    }
    engine.step(SIM_DT_MS, in0, in1);
    guardTicks++;
  }

  if (!engine.state.result) {
    throw new Error(`Match ${botA} vs ${botB} failed to terminate`);
  }
  return engine.state.result;
}

// ---------------------------------------------------------------------------
// Bradley-Terry Maximum-Likelihood ELO (Order-Independent)
// ---------------------------------------------------------------------------
function computeBradleyTerryElo(bots: BotId[], wins: number[][], games: number[][]): number[] {
  const n = bots.length;
  const p = new Array<number>(n).fill(1);
  // Tiny Laplace smoothing prevents infinite ratings if a bot goes 100% or 0%
  const eps = 0.05;

  for (let iter = 0; iter < 500; iter++) {
    let maxDelta = 0;
    for (let i = 0; i < n; i++) {
      let wSum = 0;
      let denom = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const nij = games[i][j];
        if (nij === 0) continue;
        wSum += wins[i][j] + eps;
        denom += (nij + 2 * eps) / (p[i] + p[j]);
      }
      const next = denom > 0 ? wSum / denom : p[i];
      maxDelta = Math.max(maxDelta, Math.abs(next - p[i]));
      p[i] = next;
    }
    // Normalize geometric mean to 1
    const logMean = p.reduce((acc, v) => acc + Math.log(v), 0) / n;
    const scale = Math.exp(logMean);
    for (let i = 0; i < n; i++) p[i] /= scale;
    if (maxDelta < 1e-9) break;
  }

  const raw = p.map((v) => 1500 + 400 * Math.log10(v));
  const mean = raw.reduce((a, b) => a + b, 0) / n;
  return raw.map((v) => v - mean + 1500);
}

// ---------------------------------------------------------------------------
// Tournament Aggregator & Reporting
// ---------------------------------------------------------------------------
interface BotAggStats {
  games: number;
  wins: number;
  tkoWins: number;
  decisionWins: number;
  sdWins: number;
  headPopsFor: number;
  headPopsAgainst: number;
  damageDealt: number;
  damageTaken: number;
  weaknessHitsFor: number;
  weaknessHitsAgainst: number;
  resistedByMe: number;
  perfectDodges: number;
  countersLanded: number;
  supersLanded: number;
  totalSec: number;
}

interface TournamentSummary {
  profileKey: string;
  profileLabel: string;
  totalMatches: number;
  side0WinRate: number;
  elapsedWallMs: number;
  elos: Map<BotId, number>;
  stats: Map<BotId, BotAggStats>;
  winsMatrix: number[][];
  gamesMatrix: number[][];
}

function runTournament(
  profileKey: 'competitive' | 'intermediate' | 'builtin',
  mirroredPairsPerMatchup: number,
  seed: number,
): TournamentSummary {
  const restoreRandom = installSeededRandom(seed);
  const t0 = performance.now();

  const bots = ALL_BOT_IDS;
  const n = bots.length;
  const winsMatrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const gamesMatrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));

  const stats = new Map<BotId, BotAggStats>();
  for (const id of bots) {
    stats.set(id, {
      games: 0,
      wins: 0,
      tkoWins: 0,
      decisionWins: 0,
      sdWins: 0,
      headPopsFor: 0,
      headPopsAgainst: 0,
      damageDealt: 0,
      damageTaken: 0,
      weaknessHitsFor: 0,
      weaknessHitsAgainst: 0,
      resistedByMe: 0,
      perfectDodges: 0,
      countersLanded: 0,
      supersLanded: 0,
      totalSec: 0,
    });
  }

  const makeCtrl = (): BotController =>
    profileKey === 'builtin'
      ? new PunchOutAI()
      : new StandardizedAIPlayer(STANDARD_PROFILES[profileKey]);

  const ctrlA = makeCtrl();
  const ctrlB = makeCtrl();

  let totalMatches = 0;
  let side0Wins = 0;

  const recordResult = (i0: number, i1: number, res: MatchResult) => {
    totalMatches++;
    if (res.winnerSide === 0) side0Wins++;

    const id0 = bots[i0];
    const id1 = bots[i1];
    const s0 = stats.get(id0)!;
    const s1 = stats.get(id1)!;

    gamesMatrix[i0][i1] += 1;
    gamesMatrix[i1][i0] += 1;
    if (res.winnerSide === 0) {
      winsMatrix[i0][i1] += 1;
      s0.wins += 1;
      if (res.method === 'TKO') s0.tkoWins += 1;
      else if (res.method === 'DECISION') s0.decisionWins += 1;
      else s0.sdWins += 1;
    } else {
      winsMatrix[i1][i0] += 1;
      s1.wins += 1;
      if (res.method === 'TKO') s1.tkoWins += 1;
      else if (res.method === 'DECISION') s1.decisionWins += 1;
      else s1.sdWins += 1;
    }

    s0.games += 1;
    s1.games += 1;
    s0.headPopsFor += res.scores[0];
    s0.headPopsAgainst += res.scores[1];
    s1.headPopsFor += res.scores[1];
    s1.headPopsAgainst += res.scores[0];

    const b0 = res.boutStats[0];
    const b1 = res.boutStats[1];
    s0.damageDealt += b0.damageDealt;
    s0.damageTaken += b1.damageDealt;
    s1.damageDealt += b1.damageDealt;
    s1.damageTaken += b0.damageDealt;

    s0.weaknessHitsFor += b0.weaknessHits;
    s0.weaknessHitsAgainst += b1.weaknessHits;
    s1.weaknessHitsFor += b1.weaknessHits;
    s1.weaknessHitsAgainst += b0.weaknessHits;

    s0.resistedByMe += b0.resistedHits;
    s1.resistedByMe += b1.resistedHits;

    s0.perfectDodges += b0.perfectDodges;
    s1.perfectDodges += b1.perfectDodges;
    s0.countersLanded += b0.countersLanded;
    s1.countersLanded += b1.countersLanded;
    s0.supersLanded += b0.supersLanded;
    s1.supersLanded += b1.supersLanded;

    s0.totalSec += res.elapsedSec;
    s1.totalSec += res.elapsedSec;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = 0; k < mirroredPairsPerMatchup; k++) {
        // Mirrored sides to cancel Side-0 tick-order & tie-break bias
        recordResult(i, j, simulateMatch(bots[i], bots[j], ctrlA, ctrlB));
        recordResult(j, i, simulateMatch(bots[j], bots[i], ctrlA, ctrlB));
      }
    }
  }

  const eloArr = computeBradleyTerryElo(bots, winsMatrix, gamesMatrix);
  const elos = new Map<BotId, number>();
  bots.forEach((id, idx) => elos.set(id, eloArr[idx]));

  restoreRandom();

  const label =
    profileKey === 'builtin'
      ? 'Built-in PunchOutAI (Boss Baseline)'
      : STANDARD_PROFILES[profileKey].name;

  return {
    profileKey,
    profileLabel: label,
    totalMatches,
    side0WinRate: side0Wins / totalMatches,
    elapsedWallMs: performance.now() - t0,
    elos,
    stats,
    winsMatrix,
    gamesMatrix,
  };
}

function pad(str: string, len: number, right = false): string {
  return right ? str.padStart(len) : str.padEnd(len);
}

function printSummary(summary: TournamentSummary): void {
  const bots = ALL_BOT_IDS;
  const idxMap = new Map<BotId, number>();
  bots.forEach((id, i) => idxMap.set(id, i));

  const ranked = [...bots].sort(
    (a, b) => (summary.elos.get(b) ?? 0) - (summary.elos.get(a) ?? 0),
  );

  console.log(`\n================================================================================`);
  console.log(
    `PROFILE: ${summary.profileLabel} | Matches: ${summary.totalMatches} | Side-0 WR: ${(
      summary.side0WinRate * 100
    ).toFixed(2)}% | Time: ${(summary.elapsedWallMs / 1000).toFixed(2)}s`,
  );
  console.log(`================================================================================`);
  console.log(
    `${pad('#', 3)} ${pad('Bot', 17)} ${pad('Tier', 6)} ${pad('HP', 4, true)} ${pad('ELO', 6, true)} ${pad('Win%', 7, true)} ${pad('TKO%', 6, true)} ${pad('Dmg/G', 6, true)} ${pad('Weak+', 6, true)} ${pad('Weak-', 6, true)} ${pad('Res/G', 6, true)} ${pad('PD/G', 5, true)} ${pad('Best Matchup', 19)} ${pad('Worst Matchup', 19)}`,
  );
  console.log('-'.repeat(134));

  ranked.forEach((id, rankIdx) => {
    const profile = BOT_ROSTER[id];
    const st = summary.stats.get(id)!;
    const elo = summary.elos.get(id)!;
    const i = idxMap.get(id)!;

    let bestOpp = '';
    let bestWr = -1;
    let worstOpp = '';
    let worstWr = 2;

    for (let j = 0; j < bots.length; j++) {
      if (i === j) continue;
      const g = summary.gamesMatrix[i][j];
      const wr = summary.winsMatrix[i][j] / g;
      if (wr > bestWr) {
        bestWr = wr;
        bestOpp = `${bots[j].slice(0, 12)}(${Math.round(wr * 100)}%)`;
      }
      if (wr < worstWr) {
        worstWr = wr;
        worstOpp = `${bots[j].slice(0, 12)}(${Math.round(wr * 100)}%)`;
      }
    }

    const winPct = (st.wins / st.games) * 100;
    const tkoPct = st.wins > 0 ? (st.tkoWins / st.wins) * 100 : 0;

    console.log(
      `${pad(String(rankIdx + 1), 3)} ${pad(profile.name, 17)} ${pad(profile.tier, 6)} ${pad(String(profile.stats.maxHp), 4, true)} ${pad(elo.toFixed(0), 6, true)} ${pad(winPct.toFixed(1) + '%', 7, true)} ${pad(tkoPct.toFixed(0) + '%', 6, true)} ${pad((st.damageDealt / st.games).toFixed(0), 6, true)} ${pad((st.weaknessHitsFor / st.games).toFixed(1), 6, true)} ${pad((st.weaknessHitsAgainst / st.games).toFixed(1), 6, true)} ${pad((st.resistedByMe / st.games).toFixed(1), 6, true)} ${pad((st.perfectDodges / st.games).toFixed(1), 5, true)} ${pad(bestOpp, 19)} ${pad(worstOpp, 19)}`,
    );
  });

  // Tier summary
  console.log('\nTier Averages:');
  for (const tier of ['minor', 'major', 'world'] as const) {
    const members = ranked.filter((id) => BOT_ROSTER[id].tier === tier);
    const avgElo =
      members.reduce((sum, id) => sum + (summary.elos.get(id) ?? 0), 0) / members.length;
    const minElo = Math.min(...members.map((id) => summary.elos.get(id) ?? 0));
    const maxElo = Math.max(...members.map((id) => summary.elos.get(id) ?? 0));
    console.log(
      `  ${pad(tier.toUpperCase(), 6)} (${members.length} bots): avg ELO ${avgElo.toFixed(0)} | range ${minElo.toFixed(0)}..${maxElo.toFixed(0)} (spread ${(maxElo - minElo).toFixed(0)})`,
    );
  }
}

// ---------------------------------------------------------------------------
// Main CLI Entry
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const pairsArg = args.find((a) => a.startsWith('--pairs='));
const mirroredPairs = pairsArg ? Math.max(1, Number(pairsArg.split('=')[1])) : 10;
const seedArg = args.find((a) => a.startsWith('--seed='));
const seed = seedArg ? Number(seedArg.split('=')[1]) : 20261226;
const jsonOutArg = args.find((a) => a.startsWith('--json='));
const diagMirror = args.includes('--diag-mirror');

if (diagMirror) {
  const restore = installSeededRandom(seed);
  for (const key of ['competitive', 'intermediate', 'builtin'] as const) {
    const ctrlA: BotController =
      key === 'builtin' ? new PunchOutAI() : new StandardizedAIPlayer(STANDARD_PROFILES[key]);
    const ctrlB: BotController =
      key === 'builtin' ? new PunchOutAI() : new StandardizedAIPlayer(STANDARD_PROFILES[key]);
    let w0 = 0;
    const sum = [
      { dmg: 0, land: 0, blk: 0, ddg: 0, pd: 0, ctr: 0, gb: 0, sup: 0 },
      { dmg: 0, land: 0, blk: 0, ddg: 0, pd: 0, ctr: 0, gb: 0, sup: 0 },
    ];
    const N = 200;
    for (let m = 0; m < N; m++) {
      const bot = ALL_BOT_IDS[m % ALL_BOT_IDS.length];
      const r = simulateMatch(bot, bot, ctrlA, ctrlB);
      if (r.winnerSide === 0) w0++;
      for (const s of [0, 1] as const) {
        sum[s].dmg += r.boutStats[s].damageDealt;
        sum[s].land += r.boutStats[s].punchesLanded;
        sum[s].blk += r.boutStats[s].blocks;
        sum[s].ddg += r.boutStats[s].dodges;
        sum[s].pd += r.boutStats[s].perfectDodges;
        sum[s].ctr += r.boutStats[s].countersLanded;
        sum[s].gb += r.boutStats[s].guardBreaks;
        sum[s].sup += r.boutStats[s].supersLanded;
      }
    }
    console.log(`\nMIRROR DIAG [${key}] (N=${N}): Side-0 WR = ${((w0 / N) * 100).toFixed(1)}%`);
    console.log('  Side 0:', Object.fromEntries(Object.entries(sum[0]).map(([k, v]) => [k, (v / N).toFixed(2)])));
    console.log('  Side 1:', Object.fromEntries(Object.entries(sum[1]).map(([k, v]) => [k, (v / N).toFixed(2)])));
  }
  restore();
  process.exit(0);
}

const summaries = [
  runTournament('competitive', mirroredPairs, seed),
  runTournament('intermediate', mirroredPairs, seed + 1),
  runTournament('builtin', mirroredPairs, seed + 2),
];

for (const s of summaries) {
  printSummary(s);
}

// Cross-profile comparison table
console.log(`\n================================================================================`);
console.log(`CROSS-PROFILE ELO COMPARISON (Mirrored pairs/matchup = ${mirroredPairs}, ${mirroredPairs * 2} games/pair)`);
console.log(`================================================================================`);
console.log(
  `${pad('Bot', 17)} ${pad('Tier', 6)} ${pad('Diff', 4, true)} ${pad('HP', 4, true)} ${pad('Comp ELO', 9, true)} ${pad('Interm ELO', 11, true)} ${pad('BuiltIn ELO', 12, true)} ${pad('Comp-Interm', 12, true)}`,
);
console.log('-'.repeat(85));

const comp = summaries[0];
const interm = summaries[1];
const builtin = summaries[2];

const sortedByComp = [...ALL_BOT_IDS].sort(
  (a, b) => (comp.elos.get(b) ?? 0) - (comp.elos.get(a) ?? 0),
);
for (const id of sortedByComp) {
  const p = BOT_ROSTER[id];
  const eC = comp.elos.get(id)!;
  const eI = interm.elos.get(id)!;
  const eB = builtin.elos.get(id)!;
  const delta = eC - eI;
  console.log(
    `${pad(p.name, 17)} ${pad(p.tier, 6)} ${pad(String(p.difficulty), 4, true)} ${pad(String(p.stats.maxHp), 4, true)} ${pad(eC.toFixed(0), 9, true)} ${pad(eI.toFixed(0), 11, true)} ${pad(eB.toFixed(0), 12, true)} ${pad((delta >= 0 ? '+' : '') + delta.toFixed(0), 12, true)}`,
  );
}

if (jsonOutArg) {
  const outPath = jsonOutArg.split('=')[1];
  const fs = await import('node:fs');
  const payload = summaries.map((s) => ({
    profileKey: s.profileKey,
    profileLabel: s.profileLabel,
    totalMatches: s.totalMatches,
    side0WinRate: s.side0WinRate,
    bots: ALL_BOT_IDS.map((id, i) => ({
      id,
      name: BOT_ROSTER[id].name,
      tier: BOT_ROSTER[id].tier,
      difficulty: BOT_ROSTER[id].difficulty,
      hp: BOT_ROSTER[id].stats.maxHp,
      elo: s.elos.get(id),
      stats: s.stats.get(id),
      matchups: Object.fromEntries(
        ALL_BOT_IDS.map((opp, j) => [
          opp,
          i === j ? null : { wins: s.winsMatrix[i][j], games: s.gamesMatrix[i][j] },
        ]),
      ),
    })),
  }));
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`\nSaved full JSON results to ${outPath}`);
}
