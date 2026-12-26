import { BOT_ROSTER } from './roster';
import type { BotId, FighterInput, FighterState, MatchState } from './types';

interface AiStep {
  kind: 'wait' | 'block' | 'jab' | 'uppercut' | 'dodge' | 'taunt';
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
      uppercutPressed: false,
      dodgePressed: false,
      blockHeld: false,
    };

    if (match.phase !== 'fighting') {
      return input;
    }

    const profile = BOT_ROSTER[me.chassisId];
    const diff = profile.difficulty;
    // Slight escalation in later rounds or if opponent has scored head-pops
    const intensity = 1 + (match.round - 1) * 0.12 + opp.headPopsScored * 0.08;

    this.reactionCooldownMs = Math.max(0, this.reactionCooldownMs - dtMs);

    // If incapacitated or mid-attack, just let timers run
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

    // Reactive defense when player swings at us (scaled by bot personality & difficulty)
    if (this.reactionCooldownMs <= 0) {
      const oppJabbing = opp.action === 'jab_windup';
      const oppHeavy = opp.action === 'uppercut_windup' || opp.action === 'super_windup';

      if (oppHeavy && opp.actionTimerMs > 120) {
        const dodgeChance = this.getDodgeChance(me.chassisId, diff, opp.action === 'super_windup');
        if (Math.random() < dodgeChance) {
          input.dodgePressed = true;
          this.reactionCooldownMs = 520 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        // Only block if we didn't dodge and we're a guard-heavy bot (which player can crack!)
        if (me.chassisId === 'claw-cruncher' && Math.random() < 0.35) {
          input.blockHeld = true;
          return input;
        }
        this.reactionCooldownMs = 360;
      } else if (oppJabbing && opp.actionTimerMs > 70) {
        const blockChance = this.getBlockChance(me.chassisId, diff);
        if (Math.random() < blockChance) {
          this.currentStep = { kind: 'block', durationMs: 260 };
          this.stepTimerMs = 0;
          this.reactionCooldownMs = 420 / intensity;
          input.blockHeld = true;
          return input;
        }
        this.reactionCooldownMs = 300;
      }
    }

    // If AI has full Hydraulic Pressure and opponent is open, unleash Hydro-Super!
    if (me.pressure >= 100 && (!this.currentStep || this.currentStep.kind === 'wait')) {
      const superChance = diff >= 3 ? 0.85 : 0.65;
      if (Math.random() < superChance) {
        this.queue = [
          { kind: 'taunt', durationMs: 220 },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: Math.round(520 / intensity) },
        ];
        this.currentStep = null;
      }
    }

    // Advance current scripted pattern step
    if (!this.currentStep) {
      if (this.queue.length === 0) {
        this.queue = this.buildNextPattern(me.chassisId, intensity, opp);
      }
      this.currentStep = this.queue.shift() ?? { kind: 'wait', durationMs: 400 };
      this.stepTimerMs = 0;

      // Fire one-shot actions on step entry
      if (this.currentStep.kind === 'jab') {
        input.jabPressed = true;
      } else if (this.currentStep.kind === 'uppercut') {
        input.uppercutPressed = true;
      } else if (this.currentStep.kind === 'dodge') {
        input.dodgePressed = true;
      } else if (this.currentStep.kind === 'taunt') {
        // Trigger visual telegraph/taunt by setting short taunt state via engine flag?
        // Handled cleanly: engine exposes taunt when AI does nothing or we trigger via special timing
      }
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

  private getDodgeChance(id: BotId, diff: number, isSuper: boolean): number {
    const base =
      id === 'kangaroo-bot'
        ? 0.56
        : id === 'robo-boxer'
          ? 0.48
          : id === 'plunger-pal'
            ? 0.34
            : id === 'claw-cruncher'
              ? 0.24
              : 0.12;
    return Math.min(0.68, base + (isSuper ? 0.06 : 0) + (diff - 1) * 0.03);
  }

  private getBlockChance(id: BotId, diff: number): number {
    if (id === 'claw-cruncher') return 0.65;
    if (id === 'robo-boxer') return 0.52;
    if (id === 'kangaroo-bot') return 0.38;
    if (id === 'plunger-pal') return 0.32;
    return 0.16 + diff * 0.02;
  }

  private buildNextPattern(id: BotId, intensity: number, opp: FighterState): AiStep[] {
    const s = (ms: number) => Math.max(120, Math.round(ms / intensity));
    const p = this.patternIndex++;

    // If player is turtling with Block, bots with higher IQ throw an Uppercut to crack guard
    if (opp.action === 'block' && id !== 'toast-o-tron' && Math.random() < 0.6) {
      return [
        { kind: 'wait', durationMs: s(240) },
        { kind: 'uppercut', durationMs: 120 },
        { kind: 'wait', durationMs: s(520) },
      ];
    }

    switch (id) {
      case 'toast-o-tron': {
        // Big slow readable patterns—classic Glass Joe / Von Kaiser starter rhythm
        const pick = p % 3;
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
        return [
          { kind: 'wait', durationMs: s(560) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(820) },
        ];
      }

      case 'plunger-pal': {
        // Stretchy quick double-jabs + cheeky dodges + sneaky uppercut
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(380) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'jab', durationMs: 120 },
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
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(320) },
          { kind: 'jab', durationMs: 120 },
          { kind: 'wait', durationMs: s(240) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(620) },
        ];
      }

      case 'claw-cruncher': {
        // Armored wall + delayed punishing heavy uppercuts
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(540) },
            { kind: 'wait', durationMs: s(220) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(640) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(440) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(380) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(620) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'block', durationMs: s(480) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(520) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(300) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(740) },
        ];
      }

      case 'kangaroo-bot': {
        // Fast bouncy Down-Under combo specialist!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(170) },
            { kind: 'jab', durationMs: 110 },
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
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(460) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(320) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(160) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'robo-boxer':
      default: {
        // Precision championship boxer: tight guard, 1-2 jab-uppercut, counter dodges
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(380) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(200) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(300) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(185) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(440) },
          ];
        }
        if (pick === 2) {
          return [
            { kind: 'dodge', durationMs: 270 },
            { kind: 'wait', durationMs: s(150) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(360) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(260) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(520) },
        ];
      }
    }
  }
}
