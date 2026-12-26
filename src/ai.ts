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
    const intensity = 1 + (match.round - 1) * 0.12 + opp.headPopsScored * 0.08;

    this.reactionCooldownMs = Math.max(0, this.reactionCooldownMs - dtMs);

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
      const oppJabbing = opp.action === 'jab_windup';
      const oppHeavy = opp.action === 'uppercut_windup' || opp.action === 'super_windup';

      if (oppHeavy && opp.actionTimerMs > 120) {
        const dodgeChance = this.getDodgeChance(me.chassisId, diff, opp.action === 'super_windup');
        if (Math.random() < dodgeChance) {
          input.dodgePressed = true;
          this.reactionCooldownMs = 500 / intensity;
          this.queue = [];
          this.currentStep = null;
          return input;
        }
        if ((me.chassisId === 'claw-cruncher' || me.chassisId === 'pressure-king') && Math.random() < 0.35) {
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
      else if (this.currentStep.kind === 'uppercut') input.uppercutPressed = true;
      else if (this.currentStep.kind === 'dodge') input.dodgePressed = true;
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
    const map: Record<BotId, number> = {
      'toast-o-tron': 0.12,
      'plunger-pal': 0.3,
      'sponge-slinger': 0.24,
      'blender-bruiser': 0.42,
      'claw-cruncher': 0.22,
      'magnet-head': 0.45,
      'robo-boxer': 0.48,
      'kangaroo-bot': 0.56,
      'pressure-king': 0.54,
    };
    return Math.min(0.68, map[id] + (isSuper ? 0.06 : 0) + (diff - 1) * 0.02);
  }

  private getBlockChance(id: BotId, diff: number): number {
    const map: Record<BotId, number> = {
      'toast-o-tron': 0.18,
      'plunger-pal': 0.3,
      'sponge-slinger': 0.42,
      'blender-bruiser': 0.34,
      'claw-cruncher': 0.68,
      'magnet-head': 0.44,
      'robo-boxer': 0.52,
      'kangaroo-bot': 0.38,
      'pressure-king': 0.58,
    };
    return Math.min(0.74, map[id] + diff * 0.015);
  }

  private buildNextPattern(id: BotId, intensity: number, opp: FighterState): AiStep[] {
    const s = (ms: number) => Math.max(115, Math.round(ms / intensity));
    const p = this.patternIndex++;

    if (opp.action === 'block' && id !== 'toast-o-tron' && Math.random() < 0.62) {
      return [
        { kind: 'wait', durationMs: s(230) },
        { kind: 'uppercut', durationMs: 120 },
        { kind: 'wait', durationMs: s(500) },
      ];
    }

    switch (id) {
      case 'toast-o-tron': {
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

      case 'sponge-slinger': {
        // Patient guard-heavy soaker who baits Supers then throws sneaky 1-2s
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(480) },
            { kind: 'jab', durationMs: 120 },
            { kind: 'wait', durationMs: s(240) },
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
            { kind: 'block', durationMs: s(520) },
            { kind: 'uppercut', durationMs: 120 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(360) },
          { kind: 'jab', durationMs: 120 },
          { kind: 'wait', durationMs: s(280) },
          { kind: 'uppercut', durationMs: 120 },
          { kind: 'wait', durationMs: s(620) },
        ];
      }

      case 'blender-bruiser': {
        // Fast spinning "PULSE" flurry combos—gives huge rewards for Perfect Dodging!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(310) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(155) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(155) },
            { kind: 'jab', durationMs: 110 },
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
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(580) },
          ];
        }
        return [
          { kind: 'block', durationMs: s(340) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(170) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'claw-cruncher': {
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'block', durationMs: s(560) },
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
            { kind: 'block', durationMs: s(520) },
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

      case 'magnet-head': {
        // Tricky push-pull rhythm: dodges back then snaps forward with electric uppercuts!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'dodge', durationMs: 260 },
            { kind: 'wait', durationMs: s(140) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(210) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
          ];
        }
        if (pick === 1) {
          return [
            { kind: 'wait', durationMs: s(320) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(230) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(500) },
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
          { kind: 'jab', durationMs: 110 },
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

      case 'pressure-king': {
        // Grand Champion: relentless mix of double-uppercuts, sharp 1-2s, and bait-dodges!
        const pick = p % 4;
        if (pick === 0) {
          return [
            { kind: 'wait', durationMs: s(290) },
            { kind: 'jab', durationMs: 110 },
            { kind: 'wait', durationMs: s(160) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(250) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(520) },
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
            { kind: 'wait', durationMs: s(190) },
            { kind: 'uppercut', durationMs: 110 },
            { kind: 'wait', durationMs: s(480) },
          ];
        }
        return [
          { kind: 'wait', durationMs: s(320) },
          { kind: 'uppercut', durationMs: 110 },
          { kind: 'wait', durationMs: s(220) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(150) },
          { kind: 'jab', durationMs: 110 },
          { kind: 'wait', durationMs: s(480) },
        ];
      }

      case 'robo-boxer':
      default: {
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
