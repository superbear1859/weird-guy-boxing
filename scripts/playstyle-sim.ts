import { createMatch, MatchEngine } from '../src/engine';
import { ALL_BOT_IDS, BOT_ROSTER } from '../src/roster';
import type {
  BotId,
  BotTraitId,
  FighterInput,
  FighterState,
  MatchResult,
  MatchState,
  PunchKind,
} from '../src/types';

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

type AttackButton = 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer';

function estimateTraitMultiplier(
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

function canOppSurviveSuperPop(opp: FighterState): boolean {
  const traitId = BOT_ROSTER[opp.chassisId].trait.id;
  const hpRatio = opp.hp / opp.maxHp;
  if (traitId === 'hydro-sponge' || traitId === 'radiation-shield') return hpRatio > 0.45;
  if (traitId === 'apex-overdrive') return hpRatio > 0.35;
  return false;
}

type StyleKey = 'rushdown' | 'counter' | 'slugger' | 'turtle' | 'sniper';

interface PlaystyleConfig {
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
}

// All 5 playstyles share the SAME human reaction window (125ms) so we test
// pure strategic differences rather than unfair reflex disparities!
const PLAYSTYLES: Record<StyleKey, PlaystyleConfig> = {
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
  },
  counter: {
    key: 'counter',
    label: 'Counter-Puncher (Dodge/Flurry)',
    reactionMs: 125,
    defenseRate: 0.82,
    perfectDodgeSkill: 0.82,
    preferBlockRate: 0.15,
    interruptRate: 0.18,
    perfectPunishRate: 0.96,
    traitAwareness: 0.9,
    neutralCooldownMs: [280, 520],
    neutralBlockRate: 0.08,
    neutralBlockDurMs: [180, 260],
    moveBias: { jab: 1.0, hook: 1.1, cross: 1.05, sweep: 1.0, uppercut: 0.9, hammer: 0.85 },
    temperature: 0.38,
  },
  slugger: {
    key: 'slugger',
    label: 'Heavy Slugger (Big Hits)',
    reactionMs: 125,
    defenseRate: 0.42,
    perfectDodgeSkill: 0.55,
    preferBlockRate: 0.45,
    interruptRate: 0.12,
    perfectPunishRate: 0.85,
    traitAwareness: 0.75,
    neutralCooldownMs: [110, 240],
    neutralBlockRate: 0.10,
    neutralBlockDurMs: [180, 280],
    moveBias: { jab: 0.55, hook: 1.1, cross: 0.85, sweep: 1.25, uppercut: 1.4, hammer: 1.55 },
    temperature: 0.45,
  },
  turtle: {
    key: 'turtle',
    label: 'Turtle (Guard Wall)',
    reactionMs: 125,
    defenseRate: 0.78,
    perfectDodgeSkill: 0.65,
    preferBlockRate: 0.80,
    interruptRate: 0.15,
    perfectPunishRate: 0.88,
    traitAwareness: 0.8,
    neutralCooldownMs: [200, 380],
    neutralBlockRate: 0.55,
    neutralBlockDurMs: [320, 560],
    moveBias: { jab: 1.05, hook: 1.15, cross: 1.0, sweep: 1.0, uppercut: 1.0, hammer: 0.95 },
    temperature: 0.42,
  },
  sniper: {
    key: 'sniper',
    label: 'Cross-Sniper (Interrupt & Drain)',
    reactionMs: 125,
    defenseRate: 0.72,
    perfectDodgeSkill: 0.70,
    preferBlockRate: 0.35,
    interruptRate: 0.68,
    perfectPunishRate: 0.90,
    traitAwareness: 0.9,
    neutralCooldownMs: [160, 320],
    neutralBlockRate: 0.15,
    neutralBlockDurMs: [180, 300],
    moveBias: { jab: 0.9, hook: 1.4, cross: 1.45, sweep: 1.25, uppercut: 0.75, hammer: 0.7 },
    temperature: 0.38,
  },
};

const ALL_STYLES: StyleKey[] = ['rushdown', 'counter', 'slugger', 'turtle', 'sniper'];

class StylePlayer {
  private cfg: PlaystyleConfig;
  private neutralCooldownMs = 0;
  private holdBlockMs = 0;
  private plannedReaction: 'none' | 'dodge' | 'block' | 'cross' | 'ignore' = 'none';
  private plannedDodgeAtRemainingMs = 0;
  private lastTrackedOppAction = '';
  private lastTrackedOppTimer = -1;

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
    this.lastTrackedOppAction = '';
    this.lastTrackedOppTimer = -1;
  }

  public update(dtMs: number, me: FighterState, opp: FighterState, match: MatchState): FighterInput {
    const input = emptyInput();
    if (match.phase !== 'fighting') return input;

    this.neutralCooldownMs = Math.max(0, this.neutralCooldownMs - dtMs);
    this.holdBlockMs = Math.max(0, this.holdBlockMs - dtMs);

    const myStats = BOT_ROSTER[me.chassisId].stats;
    const oppTrait = BOT_ROSTER[opp.chassisId].trait.id;
    const myCrossWindup = Math.max(175, Math.round(myStats.jabWindupMs * 1.18));

    const oppInWindup = opp.action.endsWith('_windup');
    const isNewOppAttack =
      oppInWindup &&
      (opp.action !== this.lastTrackedOppAction || opp.actionTimerMs < this.lastTrackedOppTimer);

    if (isNewOppAttack) {
      this.planDefense(me, opp, myCrossWindup);
    }
    if (!oppInWindup) {
      this.plannedReaction = 'none';
    }
    this.lastTrackedOppAction = opp.action;
    this.lastTrackedOppTimer = opp.actionTimerMs;

    // 1. Perfect-Dodge Cancel Punish
    if (me.perfectDodgeTimerMs > 0 && (me.action === 'dodge' || me.action === 'idle')) {
      if (Math.random() < this.cfg.perfectPunishRate) {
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
        input.blockHeld = true;
        return input;
      }
    }

    // 3. Punish Guard Break or Open Counter Window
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
      const punish = this.pickBestAttack(me, opp, true, oppOpenMs);
      this.pressAttack(input, punish);
      this.neutralCooldownMs = 160;
      return input;
    }

    // 4. Neutral Guard Hold (Turtle holds block longer and doesn't always drop instantly)
    if (this.holdBlockMs > 0) {
      const incomingBreakOrBypass =
        opp.action === 'hook_windup' ||
        opp.action === 'sweep_windup' ||
        opp.action === 'uppercut_windup' ||
        opp.action === 'hammer_windup' ||
        opp.action === 'super_windup';
      if (incomingBreakOrBypass && opp.actionTimerMs >= this.cfg.reactionMs && this.plannedReaction !== 'ignore') {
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

    // 6. Neutral Offense / Guard Mix
    if (this.neutralCooldownMs <= 0) {
      if (opp.action !== 'block' && Math.random() < this.cfg.neutralBlockRate) {
        const [blo, bhi] = this.cfg.neutralBlockDurMs;
        this.holdBlockMs = blo + Math.random() * (bhi - blo);
        this.neutralCooldownMs = 100;
        input.blockHeld = true;
        return input;
      }
      const move = this.pickBestAttack(me, opp, false, 999);
      this.pressAttack(input, move);
      this.neutralCooldownMs = this.rollCooldown();
      return input;
    }

    return input;
  }

  private planDefense(me: FighterState, opp: FighterState, myCrossWindup: number): void {
    const myStats = BOT_ROSTER[me.chassisId].stats;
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
      opp.action === 'flurry_windup';
    const isSuper = opp.action === 'super_windup';

    if (opp.currentAttackUndodgeable) {
      if (isFastBlockable || isSuper) {
        this.plannedReaction = 'block';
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
        return;
      }
    }

    if (me.dodgeCooldownMs <= 0) {
      this.plannedReaction = 'dodge';
      if (Math.random() < this.cfg.perfectDodgeSkill) {
        const maxWin = Math.max(45, myStats.perfectWindowMs - 15);
        this.plannedDodgeAtRemainingMs = 35 + Math.random() * (maxWin - 35);
      } else {
        this.plannedDodgeAtRemainingMs =
          myStats.perfectWindowMs +
          10 +
          Math.random() * Math.max(20, myStats.dodgeMs - myStats.perfectWindowMs - 15);
      }
      return;
    }

    this.plannedReaction = isFastBlockable || isSuper ? 'block' : 'ignore';
  }

  private pickBestAttack(
    me: FighterState,
    opp: FighterState,
    isCounterWindow: boolean,
    maxWindupMs: number,
  ): AttackButton {
    const stats = BOT_ROSTER[me.chassisId].stats;
    const oppTrait = BOT_ROSTER[opp.chassisId].trait.id;
    const oppBlocking = opp.action === 'block';
    const oppHpRatio = opp.hp / opp.maxHp;

    const candidates: Array<{ btn: AttackButton; windup: number; totalCycle: number; baseDmg: number }> = [
      { btn: 'jab', windup: stats.jabWindupMs, totalCycle: stats.jabWindupMs + stats.jabActiveMs + stats.jabRecoverMs, baseDmg: stats.jabDamage },
      { btn: 'hook', windup: stats.hookWindupMs, totalCycle: stats.hookWindupMs + stats.hookActiveMs + stats.hookRecoverMs, baseDmg: stats.hookDamage * (oppBlocking ? 1.15 : 1) },
      { btn: 'cross', windup: Math.max(175, Math.round(stats.jabWindupMs * 1.18)), totalCycle: Math.max(175, Math.round(stats.jabWindupMs * 1.18)) + 335, baseDmg: stats.jabDamage * 1.5 },
      { btn: 'sweep', windup: Math.max(255, Math.round(stats.hookWindupMs * 1.15)), totalCycle: Math.max(255, Math.round(stats.hookWindupMs * 1.15)) + 385, baseDmg: stats.jabDamage * 1.45 * (oppBlocking ? 1.2 : 1) },
      { btn: 'uppercut', windup: stats.uppercutWindupMs, totalCycle: stats.uppercutWindupMs + stats.uppercutActiveMs + stats.uppercutRecoverMs, baseDmg: stats.uppercutDamage },
      { btn: 'hammer', windup: stats.hammerWindupMs, totalCycle: stats.hammerWindupMs + stats.hammerActiveMs + stats.hammerRecoverMs, baseDmg: stats.hammerDamage },
    ];

    const scores = candidates.map((c) => {
      if (c.btn === 'uppercut' && me.pressure >= 100 && canOppSurviveSuperPop(opp)) return -5;
      const rawMult = estimateTraitMultiplier(oppTrait, c.btn, isCounterWindow, oppBlocking, oppHpRatio, me.comboCount);
      const perceivedMult = 1 + (rawMult - 1) * this.cfg.traitAwareness;
      let val = c.baseDmg * perceivedMult * this.cfg.moveBias[c.btn];

      if (oppBlocking) {
        if (c.btn === 'jab' || c.btn === 'cross') val *= 0.15;
        else if (c.btn === 'hook' || c.btn === 'sweep') val *= 1.4;
        else val *= 1.3;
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

const SIM_DT_MS = 1000 / 60;

function simulateMatch(botA: BotId, botB: BotId, ctrlA: StylePlayer, ctrlB: StylePlayer): MatchResult {
  const state = createMatch('versus', botA, botA, botB, botB, 'hydro-lab');
  state.phase = 'fighting';
  state.phaseTimerMs = 0;
  const engine = new MatchEngine(state);
  ctrlA.reset();
  ctrlB.reset();
  engine.onRoundBreak = () => {
    engine.startNextRound();
    engine.state.phase = 'fighting';
    engine.state.phaseTimerMs = 0;
    ctrlA.reset();
    ctrlB.reset();
  };
  let ticks = 0;
  while (engine.state.phase !== 'match_end' && ticks < 60 * 400) {
    const s = engine.state;
    const in0 = s.phase === 'fighting' && s.hitStopMs <= 0 ? ctrlA.update(SIM_DT_MS, s.fighters[0], s.fighters[1], s) : emptyInput();
    const in1 = s.phase === 'fighting' && s.hitStopMs <= 0 ? ctrlB.update(SIM_DT_MS, s.fighters[1], s.fighters[0], s) : emptyInput();
    engine.step(SIM_DT_MS, in0, in1);
    ticks++;
  }
  return engine.state.result!;
}

// ---------------------------------------------------------------------------
// CLI Arguments
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const reactionArg = args.find((a) => a.startsWith('--reaction='));
const reactionMs = reactionArg ? Math.max(50, Number(reactionArg.split('=')[1])) : 125;
const repsArg = args.find((a) => a.startsWith('--reps='));
const MIRROR_REPS = repsArg ? Math.max(1, Number(repsArg.split('=')[1])) : 2;
const seedArg = args.find((a) => a.startsWith('--seed='));
const seed = seedArg ? Number(seedArg.split('=')[1]) : 20261227;
const skipBots = args.includes('--skip-bots');
const jsonOutArg = args.find((a) => a.startsWith('--json='));

const activeStyles: Record<StyleKey, PlaystyleConfig> = Object.fromEntries(
  ALL_STYLES.map((k) => [k, { ...PLAYSTYLES[k], reactionMs }]),
) as Record<StyleKey, PlaystyleConfig>;

// ---------------------------------------------------------------------------
// Experiment 1: Playstyle vs Playstyle (Mirror bots so ONLY playstyle differs!)
// ---------------------------------------------------------------------------
const restore = installSeededRandom(seed);
const t0 = performance.now();

const styleWins: Record<StyleKey, Record<StyleKey, number>> = {} as never;
const styleGames: Record<StyleKey, Record<StyleKey, number>> = {} as never;
const styleMoveCounts: Record<StyleKey, Record<PunchKind, number>> = {} as never;
const styleTelemetry: Record<StyleKey, { games: number; wins: number; dmg: number; pd: number; blk: number; ctr: number; gb: number; bypass: number; psiDrain: number; sup: number }> = {} as never;

for (const s of ALL_STYLES) {
  styleWins[s] = {} as never;
  styleGames[s] = {} as never;
  styleMoveCounts[s] = { jab: 0, hook: 0, cross: 0, sweep: 0, uppercut: 0, hammer: 0, flurry: 0, super: 0 };
  styleTelemetry[s] = { games: 0, wins: 0, dmg: 0, pd: 0, blk: 0, ctr: 0, gb: 0, bypass: 0, psiDrain: 0, sup: 0 };
  for (const s2 of ALL_STYLES) {
    styleWins[s][s2] = 0;
    styleGames[s][s2] = 0;
  }
}

let exp1Matches = 0;
for (let i = 0; i < ALL_STYLES.length; i++) {
  for (let j = i + 1; j < ALL_STYLES.length; j++) {
    const sA = ALL_STYLES[i];
    const sB = ALL_STYLES[j];
    const pA = new StylePlayer(activeStyles[sA]);
    const pB = new StylePlayer(activeStyles[sB]);

    for (const bot of ALL_BOT_IDS) {
      for (let r = 0; r < MIRROR_REPS; r++) {
        const r1 = simulateMatch(bot, bot, pA, pB);
        const r2 = simulateMatch(bot, bot, pB, pA);
        exp1Matches += 2;

        for (const [res, sideA, sideB] of [[r1, 0, 1], [r2, 1, 0]] as const) {
          styleGames[sA][sB]++;
          styleGames[sB][sA]++;
          if (res.winnerSide === sideA) {
            styleWins[sA][sB]++;
            styleTelemetry[sA].wins++;
          } else {
            styleWins[sB][sA]++;
            styleTelemetry[sB].wins++;
          }
          for (const [st, sd] of [[sA, sideA], [sB, sideB]] as const) {
            const b = res.boutStats[sd];
            const t = styleTelemetry[st];
            t.games++;
            t.dmg += b.damageDealt;
            t.pd += b.perfectDodges;
            t.blk += b.blocks;
            t.ctr += b.countersLanded;
            t.gb += b.guardBreaks;
            t.bypass += b.guardBypasses;
            t.psiDrain += b.psiDrained;
            t.sup += b.supersLanded;
            for (const k of Object.keys(b.landedByKind) as PunchKind[]) {
              styleMoveCounts[st][k] += b.landedByKind[k];
            }
          }
        }
      }
    }
  }
}

console.log('================================================================================');
console.log(`EXPERIMENT 1: PLAYSTYLE VS PLAYSTYLE (reaction=${reactionMs}ms, matches=${exp1Matches})`);
console.log('================================================================================');
const pad = (s: string, n: number, right = false) => (right ? s.padStart(n) : s.padEnd(n));

const sortedStyles = [...ALL_STYLES].sort(
  (a, b) => styleTelemetry[b].wins / styleTelemetry[b].games - styleTelemetry[a].wins / styleTelemetry[a].games,
);

console.log(
  `${pad('Playstyle', 34)} ${pad('Win%', 7, true)} ${pad('Dmg/G', 6, true)} ${pad('PD/G', 5, true)} ${pad('Blk/G', 6, true)} ${pad('Ctr/G', 6, true)} ${pad('GB/G', 5, true)} ${pad('Byp/G', 6, true)} ${pad('PSI-', 5, true)} ${pad('Sup/G', 6, true)}`,
);
console.log('-'.repeat(102));
for (const s of sortedStyles) {
  const t = styleTelemetry[s];
  console.log(
    `${pad(activeStyles[s].label, 34)} ${pad(((t.wins / t.games) * 100).toFixed(1) + '%', 7, true)} ${pad((t.dmg / t.games).toFixed(0), 6, true)} ${pad((t.pd / t.games).toFixed(2), 5, true)} ${pad((t.blk / t.games).toFixed(2), 6, true)} ${pad((t.ctr / t.games).toFixed(2), 6, true)} ${pad((t.gb / t.games).toFixed(2), 5, true)} ${pad((t.bypass / t.games).toFixed(2), 6, true)} ${pad((t.psiDrain / t.games).toFixed(0), 5, true)} ${pad((t.sup / t.games).toFixed(2), 6, true)}`,
  );
}

console.log('\nHead-to-Head Playstyle Matrix (Row Win% vs Column):');
console.log(`${pad('', 14)} ` + sortedStyles.map((s) => pad(s.toUpperCase(), 10, true)).join(''));
for (const sA of sortedStyles) {
  const row = sortedStyles
    .map((sB) => {
      if (sA === sB) return pad('--', 10, true);
      const wr = (styleWins[sA][sB] / styleGames[sA][sB]) * 100;
      return pad(wr.toFixed(0) + '%', 10, true);
    })
    .join('');
  console.log(`${pad(sA.toUpperCase(), 14)} ${row}`);
}

console.log('\nLanded Moves Mix per Style (% of all landed punches):');
const kinds: PunchKind[] = ['jab', 'hook', 'cross', 'sweep', 'uppercut', 'hammer', 'flurry', 'super'];
console.log(`${pad('Style', 12)} ` + kinds.map((k) => pad(k, 9, true)).join(''));
for (const s of sortedStyles) {
  const total = kinds.reduce((a, k) => a + styleMoveCounts[s][k], 0);
  const row = kinds.map((k) => pad(((styleMoveCounts[s][k] / total) * 100).toFixed(1) + '%', 9, true)).join('');
  console.log(`${pad(s, 12)} ${row}`);
}

// ---------------------------------------------------------------------------
// Experiment 2: Best Playstyle for Each Bot!
// ---------------------------------------------------------------------------
let exp2Matches = 0;
let botRowsOut: Array<{
  id: BotId;
  winRates: Record<StyleKey, number>;
  avgWinRate: number;
  bestStyle: StyleKey;
  bestSynergy: StyleKey;
}> = [];

if (!skipBots) {
  const FIELD_BOTS: BotId[] = [
    'robo-boxer', 'kangaroo-bot', 'espresso-bot', 'claw-cruncher', 'blender-bruiser',
    'fridge-freezer', 'microwave-mike', 'pressure-king', 'fan-fury', 'gumball-bot',
  ];

  const botStyleWins: Record<BotId, Record<StyleKey, number>> = {} as never;
  const botStyleGames: Record<BotId, Record<StyleKey, number>> = {} as never;

  for (const bot of ALL_BOT_IDS) {
    botStyleWins[bot] = { rushdown: 0, counter: 0, slugger: 0, turtle: 0, sniper: 0 };
    botStyleGames[bot] = { rushdown: 0, counter: 0, slugger: 0, turtle: 0, sniper: 0 };

    for (const myStyle of ALL_STYLES) {
      const myCtrl = new StylePlayer(activeStyles[myStyle]);
      for (const oppStyle of ALL_STYLES) {
        const oppCtrl = new StylePlayer(activeStyles[oppStyle]);
        for (const oppBot of FIELD_BOTS) {
          const r1 = simulateMatch(bot, oppBot, myCtrl, oppCtrl);
          const r2 = simulateMatch(oppBot, bot, oppCtrl, myCtrl);
          exp2Matches += 2;
          botStyleGames[bot][myStyle] += 2;
          if (r1.winnerSide === 0) botStyleWins[bot][myStyle] += 1;
          if (r2.winnerSide === 1) botStyleWins[bot][myStyle] += 1;
        }
      }
    }
  }

  console.log('\n================================================================================');
  console.log(`EXPERIMENT 2: BEST PLAYSTYLE FOR EACH BOT (matches=${exp2Matches})`);
  console.log('================================================================================');
  console.log(
    `${pad('Bot', 17)} ${pad('Tier', 6)} ` +
      sortedStyles.map((s) => pad(s.slice(0, 7), 8, true)).join('') +
      `  ${pad('Best Style', 12)} ${pad('Delta vs Avg', 12, true)}`,
  );
  console.log('-'.repeat(92));

  const styleBaseline: Record<StyleKey, number> = { rushdown: 0, counter: 0, slugger: 0, turtle: 0, sniper: 0 };
  for (const s of ALL_STYLES) {
    let w = 0;
    let g = 0;
    for (const bot of ALL_BOT_IDS) {
      w += botStyleWins[bot][s];
      g += botStyleGames[bot][s];
    }
    styleBaseline[s] = w / g;
  }

  const botRows = ALL_BOT_IDS.map((bot) => {
    const wrs = Object.fromEntries(
      ALL_STYLES.map((s) => [s, botStyleWins[bot][s] / botStyleGames[bot][s]]),
    ) as Record<StyleKey, number>;
    const avgWr = ALL_STYLES.reduce((a, s) => a + wrs[s], 0) / ALL_STYLES.length;
    const bestRaw = [...ALL_STYLES].sort((a, b) => wrs[b] - wrs[a])[0];
    const bestSynergy = [...ALL_STYLES].sort(
      (a, b) => (wrs[b] - styleBaseline[b]) - (wrs[a] - styleBaseline[a]),
    )[0];
    return { bot, wrs, avgWr, bestRaw, bestSynergy };
  }).sort((a, b) => b.avgWr - a.avgWr);

  for (const row of botRows) {
    const cols = sortedStyles.map((s) => pad((row.wrs[s] * 100).toFixed(0) + '%', 8, true)).join('');
    const bestDelta = (row.wrs[row.bestRaw] - row.avgWr) * 100;
    console.log(
      `${pad(BOT_ROSTER[row.bot].name, 17)} ${pad(BOT_ROSTER[row.bot].tier, 6)} ${cols}  ${pad(row.bestRaw, 12)} ${pad('+' + bestDelta.toFixed(1) + '%', 12, true)}  (synergy: ${row.bestSynergy})`,
    );
  }

  botRowsOut = botRows.map((r) => ({
    id: r.bot,
    winRates: r.wrs,
    avgWinRate: r.avgWr,
    bestStyle: r.bestRaw,
    bestSynergy: r.bestSynergy,
  }));
}

if (jsonOutArg) {
  const outPath = jsonOutArg.split('=')[1];
  const fs = await import('node:fs');
  const stylesOut = Object.fromEntries(
    ALL_STYLES.map((s) => {
      const t = styleTelemetry[s];
      const totalMoves = kinds.reduce((a, k) => a + styleMoveCounts[s][k], 0) || 1;
      return [
        s,
        {
          key: s,
          label: activeStyles[s].label,
          winRate: t.wins / t.games,
          perfectDodgesPerGame: t.pd / t.games,
          damagePerGame: t.dmg / t.games,
          countersPerGame: t.ctr / t.games,
          blocksPerGame: t.blk / t.games,
          vs: Object.fromEntries(
            ALL_STYLES.map((o) => [
              o,
              s === o ? null : Math.round((styleWins[s][o] / styleGames[s][o]) * 100),
            ]),
          ),
          moveSharePct: Object.fromEntries(
            kinds.map((k) => [k, Math.round((styleMoveCounts[s][k] / totalMoves) * 1000) / 10]),
          ),
        },
      ];
    }),
  );

  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        reactionMs,
        exp1Matches,
        exp2Matches,
        styles: stylesOut,
        botSynergies: botRowsOut,
      },
      null,
      2,
    ),
  );
  console.log(`\nSaved playstyle JSON results to ${outPath}`);
}

console.log(`\nDone in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
restore();
