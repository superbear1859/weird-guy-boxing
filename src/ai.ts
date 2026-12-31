import { sound } from './audio';
import { BOT_ROSTER } from './roster';
import type { BotId, FighterInput, FighterState, MatchState } from './types';

interface AiStep {
  kind: 'wait' | 'block' | 'jab' | 'hook' | 'cross' | 'sweep' | 'uppercut' | 'hammer' | 'dodge' | 'taunt';
  durationMs: number;
}

export class PunchOutAI {
  private queue: AiStep[] = [];
  private currentStep: AiStep | null = null;
  private stepTimerMs = 0;
  private reactionCooldownMs = 0;
  private patternIndex = 0;

  public reset(): void {
    this.queue = [];
    this.currentStep = null;
    this.stepTimerMs = 0;
    this.reactionCooldownMs = 350;
    this.patternIndex = 0;
  }

  public update(
    dtMs: number,
    me: FighterState,
    opp: FighterState,
    match: MatchState,
  ): FighterInput {
    const input: FighterInput = {
      jabPressed: false,
      hookPressed: false,
      crossPressed: false,
      sweepPressed: false,
      uppercutPressed: false,
      hammerPressed: false,
      dodgePressed: false,
      blockHeld: false,
    };

    if (match.phase !== 'fighting') {
      return input;
    }

    const profile = BOT_ROSTER[me.chassisId];
    const diff = profile.difficulty;
    const intensity = 1 + (match.round - 1) * 0.12 + opp.headPopsScored * 0.04;

    this.reactionCooldownMs = Math.max(0, this.reactionCooldownMs - dtMs);

    if (
      me.perfectDodgeTimerMs > 0 &&
      (me.action === 'dodge' || me.action === 'idle' || me.action === 'block') &&
      this.reactionCooldownMs <= 0
    ) {
      const flurryChance = diff >= 4 ? 0.72 : diff === 3 ? 0.52 : diff === 2 ? 0.34 : 0.16;
      if (Math.random() < flurryChance) {
        input.jabPressed = true;
        this.reactionCooldownMs = 450;
        this.queue = [{ kind: 'wait', durationMs: Math.round(420 / intensity) }];
        this.currentStep = null;
        return input;
      }
      this.reactionCooldownMs = 260;
    }

    if (
      me.action === 'hitstun' ||
      me.action === 'guard_break' ||
      me.action === 'head_popped' ||
      me.action.endsWith('_windup') ||
      me.action.endsWith('_active') ||
      me.action.endsWith('_recover') ||
      me.action === 'dodge'
    ) {
      return input;
    }

    if (this.reactionCooldownMs <= 0) {
      const oppJab = opp.action === 'jab_windup';
      const oppSweep = opp.action === 'sweep_windup';
      const oppHookOrCross = opp.action === 'hook_windup' || opp.action === 'cross_windup';
      const oppHeavy =
        opp.action === 'uppercut_windup' ||
        opp.action === 'hammer_windup' ||
        opp.action === 'super_windup';

      if (oppHeavy && opp.actionTimerMs > 120) {
        const isSuperOrHammer =
          opp.action === 'super_windup' || opp.action === 'hammer_windup';
        // Smart bots occasionally intercept slow windups with a Piston Cross!
        if (diff >= 3 && Math.random() < 0.22) {
          input.crossPressed = true;
          this.reactionCooldownMs = 520 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        const dodgeChance = opp.currentAttackUndodgeable
          ? 0
          : this.getDodgeChance(me.chassisId, diff, isSuperOrHammer);
        if (Math.random() < dodgeChance) {
          input.dodgePressed = true;
          this.reactionCooldownMs = 480 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        if (
          opp.action !== 'hammer_windup' &&
          (me.chassisId === 'claw-cruncher' ||
            me.chassisId === 'pressure-king' ||
            me.chassisId === 'microwave-mike' ||
            me.chassisId === 'fridge-freezer' ||
            me.chassisId === 'washing-whirl' ||
            me.chassisId === 'anvil-tron' ||
            me.chassisId === 'weird-guy-mech' ||
            me.chassisId === 'mega-hydron') &&
          Math.random() < 0.34
        ) {
          input.blockHeld = true;
          return input;
        }
        this.reactionCooldownMs = 360;
      } else if (oppSweep && opp.actionTimerMs > 105) {
        // Fresh Hydro-Sweeps catch side-dodges — smart bots Block or Cross-interrupt, while jumpy bots get caught!
        const isFreshSweep = opp.currentAttackOverheat === 0 && opp.currentAttackStale === 0;
        const blockChance = this.getBlockChance(me.chassisId, diff) * (isFreshSweep ? 1.15 : 0.7);
        if (Math.random() < Math.min(0.68, blockChance)) {
          this.currentStep = { kind: 'block', durationMs: 280 };
          this.stepTimerMs = 0;
          this.reactionCooldownMs = 420 / intensity;
          input.blockHeld = true;
          return input;
        }
        if (!isFreshSweep && Math.random() < this.getDodgeChance(me.chassisId, diff, false) * 0.75) {
          input.dodgePressed = true;
          this.reactionCooldownMs = 480 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        this.reactionCooldownMs = 320;
      } else if (oppHookOrCross && opp.actionTimerMs > 95) {
        // Body Hooks bypass Block and Crosses hit hard — dodge them!
        const dodgeChance = opp.currentAttackUndodgeable
          ? 0
          : this.getDodgeChance(me.chassisId, diff, false) * 0.85;
        if (Math.random() < dodgeChance) {
          input.dodgePressed = true;
          this.reactionCooldownMs = 480 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        this.reactionCooldownMs = 320;
      } else if (oppJab && opp.actionTimerMs > 70) {
        const blockChance = this.getBlockChance(me.chassisId, diff);
        if (Math.random() < blockChance) {
          this.currentStep = { kind: 'block', durationMs: 280 };
          this.stepTimerMs = 0;
          this.reactionCooldownMs = 420 / intensity;
          input.blockHeld = true;
          return input;
        }
        this.reactionCooldownMs = 300;
      }
    }

    if (me.pressure >= 100 && (!this.currentStep || this.currentStep.kind === 'wait')) {
      const superChance = diff >= 4 ? 0.9 : diff >= 3 ? 0.8 : 0.65;
      if (Math.random() < superChance) {
        this.queue = [
          { kind: 'taunt', durationMs: 200 },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: Math.round(500 / intensity) },
        ];
        this.currentStep = null;
      }
    }

    if (!this.currentStep) {
      if (this.queue.length === 0) {
        this.queue = this.buildNextPattern(me.chassisId, intensity, opp);
      }
      this.currentStep = this.queue.shift() ?? { kind: 'wait', durationMs: 400 };
      this.stepTimerMs = 0;

      if (this.currentStep.kind === 'jab') input.jabPressed = true;
      else if (this.currentStep.kind === 'hook') input.hookPressed = true;
      else if (this.currentStep.kind === 'cross') input.crossPressed = true;
      else if (this.currentStep.kind === 'sweep') input.sweepPressed = true;
      else if (this.currentStep.kind === 'uppercut') input.uppercutPressed = true;
      else if (this.currentStep.kind === 'hammer') input.hammerPressed = true;
      else if (this.currentStep.kind === 'dodge') input.dodgePressed = true;
      else if (this.currentStep.kind === 'taunt') sound.playTaunt(me.chassisId);
    }

    this.stepTimerMs += dtMs;

    if (this.currentStep.kind === 'block') {
      input.blockHeld = true;
    }

    if (this.stepTimerMs >= this.currentStep.durationMs) {
      this.currentStep = null;
      this.stepTimerMs = 0;
    }

    return input;
  }

  private getDodgeChance(id: BotId, diff: number, isHeavy: boolean): number {
    const map: Record<BotId, number> = {
      'toast-o-tron': 0.12,
      'plunger-pal': 0.3,
      'cactus-jack': 0.24,
      'sponge-slinger': 0.24,
      'drill-bit': 0.28,
      'fan-fury': 0.34,
      'blender-bruiser': 0.42,
      'lamp-champ': 0.44,
      'claw-cruncher': 0.22,
      'magnet-head': 0.45,
      'espresso-bot': 0.54,
      'clock-knocker': 0.48,
      'gumball-bot': 0.38,
      'microwave-mike': 0.34,
      'fridge-freezer': 0.32,
      'vacuum-vortex': 0.42,
      'popcorn-popper': 0.5,
      'arcade-cabinet': 0.5,
      'washing-whirl': 0.28,
      'anvil-tron': 0.34,
      'weird-guy-mech': 0.58,
      'robo-boxer': 0.48,
      'kangaroo-bot': 0.56,
      'pressure-king': 0.54,
      'mega-hydron': 0.62,
    };
    return Math.min(0.75, map[id] + (isHeavy ? 0.06 : 0) + (diff - 1) * 0.02);
  }

  private getBlockChance(id: BotId, diff: number): number {
    const map: Record<BotId, number> = {
      'toast-o-tron': 0.18,
      'plunger-pal': 0.3,
      'cactus-jack': 0.34,
      'sponge-slinger': 0.42,
      'drill-bit': 0.48,
      'fan-fury': 0.32,
      'blender-bruiser': 0.34,
      'lamp-champ': 0.38,
      'claw-cruncher': 0.68,
      'magnet-head': 0.44,
      'espresso-bot': 0.36,
      'clock-knocker': 0.46,
      'gumball-bot': 0.56,
      'microwave-mike': 0.58,
      'fridge-freezer': 0.64,
      'vacuum-vortex': 0.36,
      'popcorn-popper': 0.28,
      'arcade-cabinet': 0.48,
      'washing-whirl': 0.62,
      'anvil-tron': 0.6,
      'weird-guy-mech': 0.62,
      'robo-boxer': 0.52,
      'kangaroo-bot': 0.38,
      'pressure-king': 0.58,
      'mega-hydron': 0.64,
    };
    return Math.min(0.78, map[id] + diff * 0.015);
  }

  private buildNextPattern(id: BotId, intensity: number, opp: FighterState): AiStep[] {
    const s = (ms: number) => Math.max(115, Math.round(ms / intensity));
    const p = this.patternIndex++;

    if (opp.action === 'block' && id !== 'toast-o-tron' && Math.random() < 0.68) {
      const roll = Math.random();
      if (roll < 0.5 || opp.pressure >= 65) {
        return [
          { kind: 'wait', durationMs: s(200) },
          { kind: 'hook', durationMs: 120 },
          { kind: 'wait', durationMs: s(460) },
        ];
      }
      if (roll < 0.76) {
        return [
          { kind: 'wait', durationMs: s(230) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(500) },
        ];
      }
      return [
        { kind: 'wait', durationMs: s(240) },
        { kind: 'hammer', durationMs: 120 },
        { kind: 'wait', durationMs: s(560) },
      ];
    }

    switch (id) {
      case 'toast-o-tron': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(640) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(700) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(520) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(340) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(740) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(560) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(760) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(560) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(820) },
        ];
      }

      case 'plunger-pal': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(380) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 280 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(600) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(380) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(340) },
          { kind: 'hook', durationMs: 120 },
          { kind: 'wait', durationMs: s(260) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(620) },
        ];
      }

      case 'sponge-slinger': {
        // Patient guard-heavy soaker who drains your PSI with Body Hooks!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(480) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(260) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(420) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(620) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(500) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(620) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(360) },
          { kind: 'jab', durationMs: 120 },
          { kind: 'wait', durationMs: s(240) },
          { kind: 'hook', durationMs: 120 },
          { kind: 'wait', durationMs: s(580) },
        ];
      }

      case 'blender-bruiser': {
        // Fast spinning "PULSE" flurry combos + low Body Hook mixers!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(310) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(155) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(320) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(340) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(520) },
        ];
      }

      case 'claw-cruncher': {
        // Cast-iron heavyweight: signature Overhead Hammer Slams & heavy guard crushes!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(520) },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(680) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(440) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(320) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(620) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(480) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(480) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(320) },
          { kind: 'hammer', durationMs: 120 },
          { kind: 'wait', durationMs: s(740) },
        ];
      }

      case 'magnet-head': {
        // Tricky push-pull rhythm: dodges back, drains PSI with Body Hooks, drops Hammer Slams!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(320) },
            { kind: 'hammer', durationMs: 110 },
            { kind: 'wait', durationMs: s(260) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(360) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(280) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'hook', durationMs: 110 },
          { kind: 'wait', durationMs: s(240) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(540) },
        ];
      }

      case 'kangaroo-bot': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(340) },
            { kind: 'hammer', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(320) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(160) },
          { kind: 'hook', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'pressure-king': {
        // Grand Champion: masters all 6 attacks—Body Hooks to drain PSI, Hammer Slams, and bait-dodges!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(290) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(250) },
            { kind: 'hammer', durationMs: 110 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'block', durationMs: s(350) },
            { kind: 'dodge', durationMs: 250 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(260) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'hammer', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(320) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(220) },
          { kind: 'hook', durationMs: 110 },
          { kind: 'wait', durationMs: s(160) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(500) },
        ];
      }

      case 'drill-bit': {
        // Garage torque grinder: blocks, drills in with jabs, then drops heavy Uppercuts & Hammer Slams!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(420) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(380) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(190) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(240) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(360) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(240) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        return [
          { kind: 'dodge', durationMs: 260 },
          { kind: 'wait', durationMs: s(160) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(540) },
        ];
      }

      case 'espresso-bot': {
        // Hyper-caffeinated Breakroom speedster: rapid jab-hook blitzes & dodge-counter baits!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(250) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(145) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(155) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 250 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(280) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(175) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(300) },
          { kind: 'jab', durationMs: 105 },
          { kind: 'wait', durationMs: s(165) },
          { kind: 'hammer', durationMs: 110 },
          { kind: 'wait', durationMs: s(520) },
        ];
      }

      case 'gumball-bot': {
        // World Circuit coin-op juggernaut: blocks high, drops heavy Hammer Slams & sneaky Body Hooks!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(440) },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(310) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(230) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(540) },
        ];
      }

      case 'weird-guy-mech': {
        // Piloted World Mech Boss: chaotic comic tantrums, rapid combos, Lava/Water heavy mix-ups & dodge counters!
        const pick = p % 5;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(240) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(190) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'block', durationMs: s(340) },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(440) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'taunt', durationMs: 220 },
            { kind: 'wait', durationMs: s(120) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(190) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 3) {
          return [
            { kind: 'dodge', durationMs: 250 },
            { kind: 'wait', durationMs: s(120) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(220) },
          { kind: 'hook', durationMs: 110 },
          { kind: 'wait', durationMs: s(160) },
          { kind: 'sweep', durationMs: 115 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'hammer', durationMs: 115 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'cactus-jack': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(460) },
            { kind: 'sweep', durationMs: 120 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(420) },
            { kind: 'hook', durationMs: 120 },
            { kind: 'wait', durationMs: s(260) },
            { kind: 'hammer', durationMs: 120 },
            { kind: 'wait', durationMs: s(640) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(380) },
            { kind: 'cross', durationMs: 120 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(400) },
          { kind: 'jab', durationMs: 120 },
          { kind: 'wait', durationMs: s(240) },
          { kind: 'sweep', durationMs: 120 },
          { kind: 'wait', durationMs: s(600) },
        ];
      }

      case 'lamp-champ': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(340) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(320) },
          { kind: 'cross', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'microwave-mike': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(440) },
            { kind: 'cross', durationMs: 115 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(320) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'uppercut', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(360) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(260) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(380) },
          { kind: 'cross', durationMs: 115 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'fan-fury': {
        // Oscillating whirlwind rhythm: quick sweeps, breezy jab-crosses, and occasional dodge!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(340) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 250 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'cross', durationMs: 115 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(380) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        return [
          { kind: 'taunt', durationMs: 240 },
          { kind: 'wait', durationMs: s(180) },
          { kind: 'uppercut', durationMs: 115 },
          { kind: 'wait', durationMs: s(560) },
        ];
      }

      case 'clock-knocker': {
        // Metronomic tick-tock combos, alarm taunts, and crisp cross-uppercut wake-up calls!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(260) },
            { kind: 'jab', durationMs: 105 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'taunt', durationMs: 220 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(360) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(190) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        return [
          { kind: 'dodge', durationMs: 240 },
          { kind: 'wait', durationMs: s(140) },
          { kind: 'jab', durationMs: 105 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'fridge-freezer': {
        // Heavy cryo-wall: guards tight, drops chilling Hammer Slams, Sweeps & Body Hooks!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(460) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(240) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'uppercut', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'taunt', durationMs: 240 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'cross', durationMs: 115 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(560) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(380) },
          { kind: 'sweep', durationMs: 115 },
          { kind: 'wait', durationMs: s(200) },
          { kind: 'hook', durationMs: 115 },
          { kind: 'wait', durationMs: s(500) },
        ];
      }

      case 'vacuum-vortex': {
        // Blitzer suction cyclone: relentless Jab-Jab-Cross pressure + sweeping suction pull-ins!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(210) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(125) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(430) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'taunt', durationMs: 210 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(175) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(450) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'dodge', durationMs: 230 },
            { kind: 'wait', durationMs: s(120) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(440) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(230) },
          { kind: 'jab', durationMs: 100 },
          { kind: 'wait', durationMs: s(140) },
          { kind: 'sweep', durationMs: 110 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'popcorn-popper': {
        // Bouncy carnival acrobat: dodge-hop feints, double-pop jabs into explosive uppercuts!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'dodge', durationMs: 235 },
            { kind: 'wait', durationMs: s(115) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(440) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'taunt', durationMs: 205 },
            { kind: 'wait', durationMs: s(110) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(220) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'dodge', durationMs: 220 },
            { kind: 'wait', durationMs: s(120) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(450) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(240) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(180) },
          { kind: 'jab', durationMs: 100 },
          { kind: 'wait', durationMs: s(145) },
          { kind: 'cross', durationMs: 105 },
          { kind: 'wait', durationMs: s(470) },
        ];
      }

      case 'arcade-cabinet': {
        // Pixel-perfect sniper: frame-trap jab-cross-uppercuts, crisp dodge punishes & 1UP taunt baits!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(225) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(470) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'dodge', durationMs: 230 },
            { kind: 'wait', durationMs: s(110) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(165) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(340) },
            { kind: 'wait', durationMs: s(115) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(175) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(490) },
          ];
        }
        return [
          { kind: 'taunt', durationMs: 215 },
          { kind: 'wait', durationMs: s(120) },
          { kind: 'hammer', durationMs: 115 },
          { kind: 'wait', durationMs: s(185) },
          { kind: 'cross', durationMs: 105 },
          { kind: 'wait', durationMs: s(490) },
        ];
      }

      case 'washing-whirl': {
        // Spin-cycle wall: heavy soaking blocks, swirling Sweep-Hook tumbles & heavy Hammer rinses!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(440) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(195) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(280) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(530) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'taunt', durationMs: 230 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(190) },
            { kind: 'uppercut', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(380) },
          { kind: 'cross', durationMs: 110 },
          { kind: 'wait', durationMs: s(195) },
          { kind: 'hammer', durationMs: 115 },
          { kind: 'wait', durationMs: s(530) },
        ];
      }

      case 'anvil-tron': {
        // World-tier Forged-Iron Crusher: relentless Hammer Slams, iron-guard counters & molten Sweep-Uppercuts!
        const pick = p % 5;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(380) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(490) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'taunt', durationMs: 220 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'sweep', durationMs: 115 },
            { kind: 'wait', durationMs: s(185) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(510) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'wait', durationMs: s(240) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'uppercut', durationMs: 115 },
            { kind: 'wait', durationMs: s(490) },
          ];
        }
        if (pick === 3) {
          return [
            { kind: 'wait', durationMs: s(250) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(165) },
            { kind: 'hook', durationMs: 115 },
            { kind: 'wait', durationMs: s(185) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(340) },
          { kind: 'uppercut', durationMs: 115 },
          { kind: 'wait', durationMs: s(190) },
          { kind: 'sweep', durationMs: 115 },
          { kind: 'wait', durationMs: s(500) },
        ];
      }

      case 'mega-hydron': {
        // 500-PSI FINAL BOSS: relentless all-8-move mix-ups, guard-breaking sweeps & hammers, klaxon feints & dodge counters!
        const pick = p % 6;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(210) },
            { kind: 'jab', durationMs: 100 },
            { kind: 'wait', durationMs: s(130) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(165) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(440) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'block', durationMs: s(320) },
            { kind: 'wait', durationMs: s(110) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'taunt', durationMs: 210 },
            { kind: 'wait', durationMs: s(110) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        if (pick === 3) {
          return [
            { kind: 'dodge', durationMs: 230 },
            { kind: 'wait', durationMs: s(110) },
            { kind: 'cross', durationMs: 105 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(165) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(450) },
          ];
        }
        if (pick === 4) {
          return [
            { kind: 'wait', durationMs: s(200) },
            { kind: 'hook', durationMs: 105 },
            { kind: 'wait', durationMs: s(145) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(180) },
            { kind: 'hammer', durationMs: 115 },
            { kind: 'wait', durationMs: s(470) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(280) },
          { kind: 'cross', durationMs: 105 },
          { kind: 'wait', durationMs: s(140) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(430) },
        ];
      }

      case 'robo-boxer':
      default: {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(380) },
            { kind: 'cross', durationMs: 110 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'hook', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(185) },
            { kind: 'sweep', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'dodge', durationMs: 270 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'hammer', durationMs: 110 },
            { kind: 'wait', durationMs: s(540) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(360) },
          { kind: 'hook', durationMs: 110 },
          { kind: 'wait', durationMs: s(240) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(520) },
        ];
      }
    }
  }
}
