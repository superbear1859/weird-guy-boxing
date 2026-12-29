import { BOT_ROSTER } from './roster';
import type {
  BotTraitId,
  FighterInput,
  FighterState,
  MatchState,
  PunchKind,
} from './types';

export interface AiController {
  reset(): void;
  update(dtMs: number, me: FighterState, opp: FighterState, match: MatchState): FighterInput;
}

export type AttackButton = 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer';

export type StyleKey = 'rushdown' | 'counter' | 'slugger' | 'turtle' | 'sniper';
export type PracticeStyleId = StyleKey | 'default';
export type PracticeSkillId = 'rookie' | 'everyday' | 'pro';

export interface PlaystyleConfig {
  key: StyleKey;
  label: string;
  reactionMs: number;
  defenseRate: number;
  perfectDodgeSkill: number;
  preferBlockRate: number;
  interruptRate: number;
  perfectPunishRate: number;
  traitAwareness: number;
  neutralCooldownMs: [number, number];
  neutralBlockRate: number;
  neutralBlockDurMs: [number, number];
  moveBias: Record<AttackButton, number>;
  temperature: number;
  /** Probability of proactively arming a Block-Cancel Feint on Hook/Sweep/Uppercut/Hammer windups */
  feintRate?: number;
  /** Probability of attempting a late-timed Parry vs a safe early Block when blocking fast moves */
  parrySkill?: number;
  /** Baseline rate (per second) of nervous/anticipation dodges in open neutral */
  neutralDodgeRate?: number;
}

export interface PracticeStyleMeta {
  id: PracticeStyleId;
  name: string;
  shortName: string;
  emoji: string;
  blurb: string;
  counterTip: string;
}

export interface PracticeSkillMeta {
  id: PracticeSkillId;
  name: string;
  emoji: string;
  reactionMs: number;
  defenseScale: number;
  perfectDodgeScale: number;
  interruptScale: number;
  perfectPunishScale: number;
  cooldownScale: number;
  traitAwarenessScale: number;
}

export const ALL_STYLES: StyleKey[] = ['rushdown', 'counter', 'slugger', 'turtle', 'sniper'];

export const PRACTICE_STYLE_ORDER: readonly PracticeStyleId[] = [
  'counter',
  'rushdown',
  'sniper',
  'turtle',
  'slugger',
  'default',
];

export const PRACTICE_SKILL_ORDER: readonly PracticeSkillId[] = ['rookie', 'everyday', 'pro'];

export const PRACTICE_STYLE_INFO: Record<PracticeStyleId, PracticeStyleMeta> = {
  counter: {
    id: 'counter',
    name: 'Dodge Ninja',
    shortName: 'Ninja',
    emoji: '💨',
    blurb: 'Patient dodger that waits to slip your punches and rip 3-Hit Flurries.',
    counterTip:
      'Catch their slips with a fresh Hydro-Sweep (F), or FEINT with Block (S) to BAIT their Dodge and tap Jab (D) for a 3-Hit Flurry!',
  },
  rushdown: {
    id: 'rushdown',
    name: 'Speed Masher',
    shortName: 'Masher',
    emoji: '⚡',
    blurb: 'Nonstop fast Jabs and Hooks trying to rush you down up close.',
    counterTip:
      'Let them overheat on 3+ nonstop swings, or tap Block (S) to PARRY / Dodge (A) and tap Jab (D) for a 3-Hit Flurry!',
  },
  sniper: {
    id: 'sniper',
    name: 'Punch Stopper',
    shortName: 'Stopper',
    emoji: '🎯',
    blurb: 'Snipes slow windups with Piston Cross interrupts and PSI-draining Hooks.',
    counterTip:
      'Don’t spam slow windups—mix fast Jabs/Hooks and dodge their Piston Crosses!',
  },
  turtle: {
    id: 'turtle',
    name: 'Shield Turtle',
    shortName: 'Turtle',
    emoji: '🛡️',
    blurb: 'Holds a stubborn high guard wall and punishes blocked swings.',
    counterTip:
      'Crack their high Block with Body Hooks (E) or Hammer Slams (Q) — Jabs, Crosses & Sweeps get blocked!',
  },
  slugger: {
    id: 'slugger',
    name: 'Big Smasher',
    shortName: 'Smasher',
    emoji: '🔨',
    blurb: 'Loads up armored Uppercuts and Hammer Slams for huge Head-Pop hits.',
    counterTip:
      'Plain Jabs bounce off heavy windups—use Piston Cross (R) to INTERRUPT, and watch out for Feints before dodging!',
  },
  default: {
    id: 'default',
    name: 'Bot Default',
    shortName: 'Default',
    emoji: '🤖',
    blurb: 'Uses this fighter’s signature Arcade Circuit patterns and timing.',
    counterTip: '',
  },
};

export const PRACTICE_SKILL_INFO: Record<PracticeSkillId, PracticeSkillMeta> = {
  rookie: {
    id: 'rookie',
    name: 'Rookie',
    emoji: '🌱',
    reactionMs: 240,
    defenseScale: 0.48,
    perfectDodgeScale: 0.45,
    interruptScale: 0.45,
    perfectPunishScale: 0.55,
    cooldownScale: 1.45,
    traitAwarenessScale: 0.5,
  },
  everyday: {
    id: 'everyday',
    name: 'Everyday',
    emoji: '🥊',
    reactionMs: 185,
    defenseScale: 0.78,
    perfectDodgeScale: 0.72,
    interruptScale: 0.72,
    perfectPunishScale: 0.8,
    cooldownScale: 1.15,
    traitAwarenessScale: 0.8,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    emoji: '🔥',
    reactionMs: 125,
    defenseScale: 1.0,
    perfectDodgeScale: 1.0,
    interruptScale: 1.0,
    perfectPunishScale: 1.0,
    cooldownScale: 1.0,
    traitAwarenessScale: 1.0,
  },
};

// All 5 base playstyles share the same pro reaction window (125ms) so benchmarks
// test pure strategic differences and Practice skill presets scale cleanly from them.
export const PLAYSTYLES: Record<StyleKey, PlaystyleConfig> = {
  rushdown: {
    key: 'rushdown',
    label: 'Rushdown (Fast Pressure)',
    reactionMs: 125,
    defenseRate: 0.48,
    perfectDodgeSkill: 0.62,
    preferBlockRate: 0.35,
    interruptRate: 0.25,
    perfectPunishRate: 0.85,
    traitAwareness: 0.75,
    neutralCooldownMs: [40, 140],
    neutralBlockRate: 0.04,
    neutralBlockDurMs: [120, 180],
    moveBias: { jab: 1.45, hook: 1.25, cross: 1.15, sweep: 0.9, uppercut: 0.6, hammer: 0.45 },
    temperature: 0.4,
    feintRate: 0,
    parrySkill: 0.22,
    neutralDodgeRate: 0.16,
  },
  counter: {
    key: 'counter',
    label: 'Counter-Puncher (Dodge/Flurry)',
    reactionMs: 125,
    defenseRate: 0.82,
    perfectDodgeSkill: 0.82,
    preferBlockRate: 0.15,
    interruptRate: 0.18,
    perfectPunishRate: 0.94,
    traitAwareness: 0.9,
    neutralCooldownMs: [280, 520],
    neutralBlockRate: 0.08,
    neutralBlockDurMs: [180, 260],
    moveBias: { jab: 1.0, hook: 1.1, cross: 1.05, sweep: 1.0, uppercut: 0.9, hammer: 0.85 },
    temperature: 0.38,
    feintRate: 0.06,
    parrySkill: 0.38,
    neutralDodgeRate: 0.44,
  },
  slugger: {
    key: 'slugger',
    label: 'Heavy Slugger (Big Hits)',
    reactionMs: 125,
    defenseRate: 0.42,
    perfectDodgeSkill: 0.55,
    preferBlockRate: 0.45,
    interruptRate: 0.12,
    perfectPunishRate: 0.82,
    traitAwareness: 0.75,
    neutralCooldownMs: [110, 240],
    neutralBlockRate: 0.1,
    neutralBlockDurMs: [180, 280],
    moveBias: { jab: 0.55, hook: 1.1, cross: 0.85, sweep: 1.25, uppercut: 1.4, hammer: 1.55 },
    temperature: 0.45,
    feintRate: 0.24,
    parrySkill: 0.26,
    neutralDodgeRate: 0.12,
  },
  turtle: {
    key: 'turtle',
    label: 'Turtle (Guard Wall)',
    reactionMs: 125,
    defenseRate: 0.78,
    perfectDodgeSkill: 0.65,
    preferBlockRate: 0.8,
    interruptRate: 0.15,
    perfectPunishRate: 0.88,
    traitAwareness: 0.8,
    neutralCooldownMs: [200, 380],
    neutralBlockRate: 0.55,
    neutralBlockDurMs: [320, 560],
    moveBias: { jab: 1.05, hook: 1.15, cross: 1.0, sweep: 1.0, uppercut: 1.0, hammer: 0.95 },
    temperature: 0.42,
    feintRate: 0.1,
    parrySkill: 0.62,
    neutralDodgeRate: 0.1,
  },
  sniper: {
    key: 'sniper',
    label: 'Cross-Sniper (Interrupt & Drain)',
    reactionMs: 125,
    defenseRate: 0.72,
    perfectDodgeSkill: 0.7,
    preferBlockRate: 0.35,
    interruptRate: 0.68,
    perfectPunishRate: 0.9,
    traitAwareness: 0.9,
    neutralCooldownMs: [160, 320],
    neutralBlockRate: 0.15,
    neutralBlockDurMs: [180, 300],
    moveBias: { jab: 0.9, hook: 1.4, cross: 1.45, sweep: 1.25, uppercut: 0.75, hammer: 0.7 },
    temperature: 0.38,
    feintRate: 0.2,
    parrySkill: 0.42,
    neutralDodgeRate: 0.18,
  },
};

export function emptyFighterInput(): FighterInput {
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

export function buildStyleConfig(style: StyleKey, skill: PracticeSkillId): PlaystyleConfig {
  const base = PLAYSTYLES[style];
  const preset = PRACTICE_SKILL_INFO[skill];
  return {
    ...base,
    reactionMs: preset.reactionMs,
    defenseRate: Math.min(0.95, base.defenseRate * preset.defenseScale),
    perfectDodgeSkill: Math.min(0.95, base.perfectDodgeSkill * preset.perfectDodgeScale),
    interruptRate: Math.min(0.95, base.interruptRate * preset.interruptScale),
    perfectPunishRate: Math.min(0.98, base.perfectPunishRate * preset.perfectPunishScale),
    traitAwareness: Math.min(1, base.traitAwareness * preset.traitAwarenessScale),
    neutralCooldownMs: [
      Math.round(base.neutralCooldownMs[0] * preset.cooldownScale),
      Math.round(base.neutralCooldownMs[1] * preset.cooldownScale),
    ],
  };
}

export function createPracticeAi(
  style: PracticeStyleId,
  skill: PracticeSkillId,
): AiController | undefined {
  if (style === 'default') return undefined;
  return new StyleAIController(buildStyleConfig(style, skill));
}

export function estimateTraitMultiplier(
  traitId: BotTraitId,
  kind: PunchKind,
  isCounter: boolean,
  wasGuarding: boolean,
  defenderHpRatio: number,
  attackerCombo: number,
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
      if (kind === 'hammer') return 1.25;
      if (kind === 'hook' && !isCounter && !wasGuarding) return 0.6;
      if (kind === 'jab' && !isCounter && attackerCombo >= 2) return 0.55;
      if (isCounter) return 1.25;
      return 1;
    case 'spring-tail':
      if (kind === 'hammer') return 1.25;
      if ((kind === 'uppercut' || kind === 'hook') && !isCounter && !wasGuarding) return 0.62;
      if (kind === 'jab' || kind === 'flurry') return 1.25;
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
      if (kind === 'jab' && !isCounter && !wasGuarding) return 0.5;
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
    case 'apex-overdrive':
      if (kind === 'super') return defenderHpRatio > 0.35 ? 0.65 : 1.15;
      if (isCounter) return 1.4;
      if (kind === 'hammer' || kind === 'sweep') return 1.3;
      if ((kind === 'jab' || kind === 'cross' || kind === 'hook') && !wasGuarding) return 0.52;
      return 1;
  }
}

export function canOppSurviveSuperPop(opp: FighterState): boolean {
  const traitId = BOT_ROSTER[opp.chassisId].trait.id;
  const hpRatio = opp.hp / opp.maxHp;
  if (traitId === 'hydro-sponge' || traitId === 'radiation-shield') return hpRatio > 0.45;
  if (traitId === 'apex-overdrive') return hpRatio > 0.35;
  return false;
}

export class StyleAIController implements AiController {
  private cfg: PlaystyleConfig;
  private neutralCooldownMs = 0;
  private holdBlockMs = 0;
  private plannedReaction: 'none' | 'dodge' | 'block' | 'cross' | 'ignore' = 'none';
  private plannedDodgeAtRemainingMs = 0;
  private plannedDodgeFireInMs = 0;
  private plannedBlockAtRemainingMs = 0;
  private lastTrackedOppAction = '';
  private lastTrackedOppTimer = -1;
  private feintArmed = false;
  private feintTargetFrac = 0.64;
  private timeSinceOppFeintMs = 9999;
  private lastOppFeintTimerMs = 0;
  private lastPerfectTimerMs = 0;
  private flurryPlan: 'none' | 'wait' | 'skip' = 'none';
  private flurryDelayMs = 0;

  constructor(cfg: PlaystyleConfig) {
    this.cfg = cfg;
    this.reset();
  }

  public reset(): void {
    const [lo, hi] = this.cfg.neutralCooldownMs;
    this.neutralCooldownMs = lo + Math.random() * (hi - lo);
    this.holdBlockMs = 0;
    this.plannedReaction = 'none';
    this.plannedDodgeAtRemainingMs = 0;
    this.plannedDodgeFireInMs = 0;
    this.plannedBlockAtRemainingMs = 0;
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
    return Math.max(0.35, Math.min(1, 1 - (this.cfg.reactionMs - 125) / 220));
  }

  public update(dtMs: number, me: FighterState, opp: FighterState, match: MatchState): FighterInput {
    const input = emptyFighterInput();
    if (match.phase !== 'fighting') return input;

    this.neutralCooldownMs = Math.max(0, this.neutralCooldownMs - dtMs);
    this.holdBlockMs = Math.max(0, this.holdBlockMs - dtMs);
    const skillFactor = this.getSkillFactor();

    const myStats = BOT_ROSTER[me.chassisId].stats;
    const myCrossWindup = Math.max(175, Math.round(myStats.jabWindupMs * 1.18));

    // Track opponent Feint onset using feintBaitTimerMs (persists past the 115ms taunt recovery!)
    if (opp.feintBaitTimerMs > this.lastOppFeintTimerMs + 50) {
      this.timeSinceOppFeintMs = 0;
    } else if (opp.feintBaitTimerMs > 0) {
      this.timeSinceOppFeintMs += dtMs;
    } else {
      this.timeSinceOppFeintMs = 9999;
    }
    this.lastOppFeintTimerMs = opp.feintBaitTimerMs;

    // 0. Proactive Block-Cancel Feint: real humans feint partway/late through a
    // medium/heavy windup (56%–76%) to fool a defender's dodge timing, risking -6 PSI.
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
      if ((reachedProactiveCancel || spottedEarlyDodge) && me.pressure >= 14) {
        input.blockHeld = true;
        this.feintArmed = false;
        // Brief bait watch pause (real humans wait to see if opponent bites instead of punching into their dodge!)
        this.neutralCooldownMs = 220;
        return input;
      }
    } else if (!inFeintableWindup) {
      this.feintArmed = false;
    }

    const oppInWindup = opp.action.endsWith('_windup');
    const oppRecentlyFeinted = opp.feintBaitTimerMs > 0 && this.timeSinceOppFeintMs <= this.cfg.reactionMs;
    const isNewOppAttack =
      oppInWindup &&
      (opp.action !== this.lastTrackedOppAction || opp.actionTimerMs < this.lastTrackedOppTimer);

    if (isNewOppAttack) {
      this.planDefense(me, opp, myCrossWindup);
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

    // 1. Perfect-Dodge / Parry / Baited-Dodge Flurry Punish
    // Roll ONCE per fresh Flurry window + realistic human confirmation delay (no 60Hz re-rolls!).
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
            this.neutralCooldownMs = 220;
            return input;
          }
          // Sluggers occasionally slam an undodgeable Hammer after Perfect Dodge
          if (this.cfg.key === 'slugger' && Math.random() < 0.35) {
            input.hammerPressed = true;
          } else {
            input.jabPressed = true; // 3-hit undodgeable Piston Flurry
          }
          this.neutralCooldownMs = 180;
          return input;
        }
      }
    } else {
      this.lastPerfectTimerMs = 0;
      this.flurryPlan = 'none';
      this.flurryDelayMs = 0;
    }

    const inLateHitstun =
      me.action === 'hitstun' && me.actionDurationMs - me.actionTimerMs <= 45;
    if (
      me.action !== 'idle' &&
      me.action !== 'block' &&
      !inLateHitstun &&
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

    // 2. Reactive Defense
    if (oppInWindup && opp.actionTimerMs >= this.cfg.reactionMs) {
      const remainingToHit = Math.max(0, opp.actionDurationMs - opp.actionTimerMs) + 16;

      if (this.plannedReaction === 'cross') {
        if (remainingToHit > myCrossWindup + 12) {
          input.crossPressed = true;
          this.plannedReaction = 'none';
          this.neutralCooldownMs = 200;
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
        // Safe early block (plannedBlockAtRemainingMs === 999) OR late-timed Parry attempt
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
        this.neutralCooldownMs = 240;
        return input;
      }
      const punish = this.pickBestAttack(me, opp, true, oppOpenMs, oppDodgesSoFar);
      this.pressAttack(input, punish);
      this.neutralCooldownMs = 160;
      return input;
    }

    // 4. Neutral Guard Hold (Turtle holds block longer; Block stops Jabs, Crosses & Sweeps!)
    if (this.holdBlockMs > 0) {
      const incomingBreakOrBypass =
        opp.action === 'hook_windup' ||
        opp.action === 'uppercut_windup' ||
        opp.action === 'hammer_windup' ||
        opp.action === 'super_windup';
      if (
        incomingBreakOrBypass &&
        opp.actionTimerMs >= this.cfg.reactionMs &&
        this.plannedReaction !== 'ignore'
      ) {
        this.holdBlockMs = 0;
      } else {
        input.blockHeld = true;
        return input;
      }
    }

    // 5. Super in neutral
    if (me.pressure >= 100 && this.neutralCooldownMs <= 0) {
      if (!canOppSurviveSuperPop(opp) && opp.action !== 'block' && Math.random() < 0.72) {
        input.uppercutPressed = true;
        this.neutralCooldownMs = this.rollCooldown();
        return input;
      }
    }

    // 5b. Occasional human anticipation / nervous dodge in neutral or end of opp recovery (-> WHIFF DODGE!)
    const oppOpenForAnticipation =
      opp.action === 'idle' ||
      opp.action === 'block' ||
      (opp.action.endsWith('_recover') && opp.actionDurationMs - opp.actionTimerMs <= 160);
    const neutralDodgePerSec =
      (this.cfg.neutralDodgeRate ?? 0.14) * (1 + (1 - skillFactor) * 2.2);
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
      if (opp.action !== 'block' && Math.random() < this.cfg.neutralBlockRate) {
        const [blo, bhi] = this.cfg.neutralBlockDurMs;
        this.holdBlockMs = blo + Math.random() * (bhi - blo);
        this.neutralCooldownMs = 100;
        input.blockHeld = true;
        return input;
      }
      const move = this.pickBestAttack(me, opp, false, 999, oppDodgesSoFar);
      this.pressAttack(input, move);
      // Humans feint more when facing a dodgy opponent and skip feinting against pure blockers
      const baseFeint = this.cfg.feintRate ?? 0;
      const adaptiveFeint =
        opp.action === 'block'
          ? baseFeint * 0.2
          : oppDodgesSoFar >= 2
            ? Math.min(0.45, baseFeint * 1.55)
            : baseFeint * 0.6;
      this.feintArmed =
        (move === 'hook' || move === 'sweep' || move === 'uppercut' || move === 'hammer') &&
        me.pressure >= 18 &&
        Math.random() < adaptiveFeint;
      if (this.feintArmed) {
        this.feintTargetFrac = 0.64 + Math.random() * 0.14;
      }
      this.neutralCooldownMs = this.rollCooldown();
      return input;
    }

    return input;
  }

  private planBlockTiming(): void {
    const skillFactor = this.getSkillFactor();
    const effectiveParrySkill =
      (this.cfg.parrySkill ?? 0.35) * (0.45 + 0.55 * skillFactor);
    if (Math.random() < effectiveParrySkill) {
      // Intentional late-timed Parry attempt (with a small realistic chance of being too late!)
      const lateMissChance = 0.06 + (1 - skillFactor) * 0.16;
      if (Math.random() < lateMissChance) {
        this.plannedBlockAtRemainingMs = 8; // Slightly late -> eats the hit
      } else {
        this.plannedBlockAtRemainingMs = 45 + Math.random() * 110;
      }
    } else {
      // Safe early Block (raises guard immediately -> normal block on slow moves, fewer accidental Parries)
      this.plannedBlockAtRemainingMs = 999;
    }
  }

  private planDefense(me: FighterState, opp: FighterState, myCrossWindup: number): void {
    const myStats = BOT_ROSTER[me.chassisId].stats;
    const skillFactor = this.getSkillFactor();
    const totalToHit = opp.actionDurationMs + 16;

    if (totalToHit <= this.cfg.reactionMs + 16) {
      this.plannedReaction = 'ignore';
      return;
    }

    if (Math.random() > this.cfg.defenseRate) {
      this.plannedReaction = 'ignore';
      return;
    }

    const isFastBlockable =
      opp.action === 'jab_windup' ||
      opp.action === 'cross_windup' ||
      opp.action === 'flurry_windup' ||
      opp.action === 'sweep_windup';
    const isSuper = opp.action === 'super_windup';
    const isFreshSweep =
      opp.action === 'sweep_windup' &&
      opp.currentAttackOverheat === 0 &&
      opp.currentAttackStale === 0;

    if (opp.currentAttackUndodgeable || isFreshSweep) {
      if (
        isFreshSweep &&
        totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
        Math.random() < this.cfg.interruptRate
      ) {
        this.plannedReaction = 'cross';
        return;
      }
      if (isFastBlockable || isSuper) {
        // Dodge-heavy human players often reflexively try to dodge a fresh Sweep and get DODGE CAUGHT!
        const sweepDodgeMistake =
          (1 - this.cfg.preferBlockRate) * (0.42 + (1 - skillFactor) * 0.35);
        if (isFreshSweep && me.dodgeCooldownMs <= 0 && Math.random() < sweepDodgeMistake) {
          this.plannedReaction = 'dodge';
          this.plannedDodgeAtRemainingMs = 55 + Math.random() * 75;
          return;
        }
        this.plannedReaction = 'block';
        this.planBlockTiming();
        return;
      }
      if (
        totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
        Math.random() < this.cfg.interruptRate
      ) {
        this.plannedReaction = 'cross';
        return;
      }
      this.plannedReaction = 'ignore';
      return;
    }

    const canCrossInterrupt =
      totalToHit - this.cfg.reactionMs > myCrossWindup + 20 &&
      opp.action !== 'jab_windup' &&
      opp.action !== 'flurry_windup';

    if (canCrossInterrupt && Math.random() < this.cfg.interruptRate) {
      this.plannedReaction = 'cross';
      return;
    }

    if (isFastBlockable) {
      const blockProb =
        myStats.guardMitigation === 0
          ? Math.min(0.9, this.cfg.preferBlockRate + 0.25)
          : this.cfg.preferBlockRate;
      if (me.dodgeCooldownMs > 0 || Math.random() < blockProb) {
        this.plannedReaction = 'block';
        this.planBlockTiming();
        return;
      }
    }

    if (me.dodgeCooldownMs <= 0) {
      this.plannedReaction = 'dodge';
      if (Math.random() < this.cfg.perfectDodgeSkill) {
        const maxWin = Math.max(45, myStats.perfectWindowMs - 15);
        this.plannedDodgeAtRemainingMs = 35 + Math.random() * (maxWin - 35);
      } else {
        // Realistic human timing error: sometimes dodges slightly early -> WHIFF DODGE!
        const earlyMissChance = 0.09 + (1 - skillFactor) * 0.3;
        if (Math.random() < earlyMissChance) {
          this.plannedDodgeAtRemainingMs = myStats.dodgeMs + 30 + Math.random() * 65;
        } else {
          this.plannedDodgeAtRemainingMs =
            myStats.perfectWindowMs +
            10 +
            Math.random() * Math.max(20, myStats.dodgeMs - myStats.perfectWindowMs - 15);
        }
      }
      return;
    }

    this.plannedReaction = isFastBlockable || isSuper ? 'block' : 'ignore';
    if (this.plannedReaction === 'block') this.planBlockTiming();
  }

  private pickBestAttack(
    me: FighterState,
    opp: FighterState,
    isCounterWindow: boolean,
    maxWindupMs: number,
    oppDodgesSoFar = 0,
  ): AttackButton {
    const stats = BOT_ROSTER[me.chassisId].stats;
    const oppTrait = BOT_ROSTER[opp.chassisId].trait.id;
    const oppBlocking = opp.action === 'block';
    const oppHpRatio = opp.hp / opp.maxHp;

    const candidates: Array<{
      btn: AttackButton;
      windup: number;
      totalCycle: number;
      baseDmg: number;
    }> = [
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
        windup: Math.max(175, Math.round(stats.jabWindupMs * 1.18)),
        totalCycle: Math.max(175, Math.round(stats.jabWindupMs * 1.18)) + 335,
        baseDmg: stats.jabDamage * 1.5,
      },
      {
        btn: 'sweep',
        windup: Math.max(255, Math.round(stats.hookWindupMs * 1.15)),
        totalCycle: Math.max(255, Math.round(stats.hookWindupMs * 1.15)) + 385,
        baseDmg: stats.jabDamage * 1.45,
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

    const scores = candidates.map((c) => {
      if (c.btn === 'uppercut' && me.pressure >= 100 && canOppSurviveSuperPop(opp)) return -5;
      const rawMult = estimateTraitMultiplier(
        oppTrait,
        c.btn,
        isCounterWindow,
        oppBlocking,
        oppHpRatio,
        me.comboCount,
      );
      const perceivedMult = 1 + (rawMult - 1) * this.cfg.traitAwareness;
      let val = c.baseDmg * perceivedMult * this.cfg.moveBias[c.btn];

      if (oppBlocking) {
        if (c.btn === 'jab' || c.btn === 'cross' || c.btn === 'sweep') val *= 0.15;
        else if (c.btn === 'hook') val *= 1.45;
        else val *= 1.3;
      } else if (c.btn === 'sweep' && opp.action === 'dodge') {
        val *= 1.65;
      } else if (c.btn === 'sweep' && !isCounterWindow && oppDodgesSoFar >= 2 && me.lastAttackKind !== 'sweep') {
        // Real players mix in fresh Hydro-Sweeps more often once they notice a dodgy opponent!
        val *= oppDodgesSoFar >= 4 ? 1.9 : 1.65;
      }
      if (c.btn === 'hook' && opp.pressure >= 40) {
        val += stats.hookPressureDrain * 0.22 * perceivedMult;
      }
      if (!isCounterWindow) {
        const risk = Math.max(0.45, 1 - (c.windup - 150) / 580);
        val = val * risk * Math.sqrt(460 / c.totalCycle);
      } else if (c.windup + 16 > maxWindupMs) {
        val *= 0.25;
      }
      return val;
    });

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

  private rollCooldown(): number {
    const [lo, hi] = this.cfg.neutralCooldownMs;
    return lo + Math.random() * (hi - lo);
  }
}
