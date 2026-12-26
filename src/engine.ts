import { PunchOutAI } from './ai';
import { sound } from './audio';
import { BOT_ROSTER } from './roster';
import type {
  BotId,
  FighterInput,
  FighterState,
  GameMode,
  MatchState,
  PunchKind,
} from './types';

export const ROUND_DURATION_MS = 60_000;
export const MAX_ROUNDS = 3;
export const HEAD_POPS_FOR_TKO = 3;

function createFighter(
  side: 0 | 1,
  chassisId: BotId,
  headId: BotId,
  isAi: boolean,
): FighterState {
  const stats = BOT_ROSTER[chassisId].stats;
  return {
    side,
    chassisId,
    headId,
    isAi,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    pressure: 20, // Start with a little hydraulic prime
    headPopsScored: 0,
    action: 'idle',
    actionTimerMs: 0,
    actionDurationMs: 0,
    actionHitApplied: false,
    dodgeCooldownMs: 0,
    perfectDodgeTimerMs: 0,
    counterWindowMs: 0,
    comboCount: 0,
    comboDecayMs: 0,
    hurtFlashMs: 0,
    telegraphFlashMs: 0,
    telegraphKind: 'none',
    waistLean: 0,
    guardRaise: 0,
    armJabExt: 0,
    armUpperExt: 0,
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
): MatchState {
  return {
    mode,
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
      createFighter(1, p2Chassis, p2Head, mode === 'arcade'),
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
    result: null,
  };
}

export class MatchEngine {
  public state: MatchState;
  private ai = new PunchOutAI();
  public onRoundBreak?: (state: MatchState) => void;
  public onMatchEnd?: (state: MatchState) => void;

  constructor(initialState: MatchState) {
    this.state = initialState;
    this.ai.reset();
  }

  public startNextRound(): void {
    const s = this.state;
    const isTiedAfter3 = s.round >= s.maxRounds && s.fighters[0].headPopsScored === s.fighters[1].headPopsScored;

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
      s.bannerSubtext = s.round === s.maxRounds ? 'FINAL ROUND — FULL PRESSURE!' : 'HANDS UP, PISTONS READY!';
    }

    for (const f of s.fighters) {
      const recover = Math.round((f.maxHp - f.hp) * 0.45);
      f.hp = Math.min(f.maxHp, f.hp + recover);
      f.action = 'idle';
      f.actionTimerMs = 0;
      f.actionDurationMs = 0;
      f.headTilt = 0;
      f.headSpringVel = 0;
      f.counterWindowMs = 0;
      f.perfectDodgeTimerMs = 0;
      f.comboCount = 0;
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

    // Visual-only timers always tick cleanly
    s.flashAlpha = Math.max(0, s.flashAlpha - clampedDt * 0.0028);
    if (s.shakeMs > 0) s.shakeMs = Math.max(0, s.shakeMs - clampedDt);
    for (let i = 0; i < 2; i++) {
      if (s.scoreboardFlipTimerMs[i] > 0) {
        s.scoreboardFlipTimerMs[i] = Math.max(0, s.scoreboardFlipTimerMs[i] - clampedDt);
      }
    }

    this.updateParticles(clampedDt);
    this.updateCallouts(clampedDt);

    // Hit-stop freeze frames for crisp Punch-Out!! impact punchiness
    if (s.hitStopMs > 0) {
      s.hitStopMs = Math.max(0, s.hitStopMs - clampedDt);
      return;
    }

    let dt = clampedDt;
    if (s.slowMoMs > 0) {
      s.slowMoMs = Math.max(0, s.slowMoMs - clampedDt);
      dt = clampedDt * 0.34;
    }

    // Phase state machine
    if (s.phase === 'ready_banner') {
      s.phaseTimerMs -= clampedDt;
      this.updateFighterVisuals(s.fighters[0], clampedDt);
      this.updateFighterVisuals(s.fighters[1], clampedDt);
      if (s.phaseTimerMs <= 420 && s.bannerText !== 'FIGHT!') {
        s.bannerText = 'FIGHT!';
        s.bannerSubtext = '';
        sound.playBell(2);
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

    // Active fighting phase
    s.totalElapsedMs += dt;
    s.roundTimeMs = Math.max(0, s.roundTimeMs - dt);

    const inputs: [FighterInput, FighterInput] = [
      p1Input,
      s.fighters[1].isAi
        ? this.ai.update(dt, s.fighters[1], s.fighters[0], s)
        : p2Input,
    ];

    this.updateFighter(0, dt, inputs[0], s.fighters[1]);
    this.updateFighter(1, dt, inputs[1], s.fighters[0]);

    this.updateFighterVisuals(s.fighters[0], dt);
    this.updateFighterVisuals(s.fighters[1], dt);

    // Check round timer expiry
    if (s.phase === 'fighting' && s.roundTimeMs <= 0) {
      this.handleRoundTimeUp();
    }
  }

  private updateFighter(
    side: 0 | 1,
    dt: number,
    input: FighterInput,
    opp: FighterState,
  ): void {
    const f = this.state.fighters[side];

    f.dodgeCooldownMs = Math.max(0, f.dodgeCooldownMs - dt);
    f.perfectDodgeTimerMs = Math.max(0, f.perfectDodgeTimerMs - dt);
    f.counterWindowMs = Math.max(0, f.counterWindowMs - dt);
    f.hurtFlashMs = Math.max(0, f.hurtFlashMs - dt);
    f.telegraphFlashMs = Math.max(0, f.telegraphFlashMs - dt);
    f.gagTimerMs = Math.max(0, f.gagTimerMs - dt);

    if (f.comboDecayMs > 0) {
      f.comboDecayMs = Math.max(0, f.comboDecayMs - dt);
      if (f.comboDecayMs === 0) f.comboCount = 0;
    }

    // Passive slight hydraulic pressure trickle during Sudden Death
    if (this.state.suddenDeath) {
      f.pressure = Math.min(100, f.pressure + dt * 0.008);
    }

    // Advance current action timer
    if (f.action !== 'idle' && f.action !== 'block') {
      f.actionTimerMs += dt;

      // Active hit check
      if (
        (f.action === 'jab_active' ||
          f.action === 'uppercut_active' ||
          f.action === 'super_active') &&
        !f.actionHitApplied &&
        f.actionTimerMs >= 16
      ) {
        f.actionHitApplied = true;
        const kind: PunchKind =
          f.action === 'super_active'
            ? 'super'
            : f.action === 'uppercut_active'
              ? 'uppercut'
              : 'jab';
        this.resolvePunchHit(f, opp, kind);
        if (this.state.phase !== 'fighting') return;
      }

      // Action transitions
      if (f.actionTimerMs >= f.actionDurationMs) {
        this.finishAction(f);
      }
    }

    // Can accept new commands if idle or block (or canceling dodge right after perfect dodge!)
    const canAct =
      f.action === 'idle' ||
      f.action === 'block' ||
      (f.action === 'dodge' && f.perfectDodgeTimerMs > 0 && (input.jabPressed || input.uppercutPressed));

    if (!canAct) return;

    if (input.dodgePressed && f.dodgeCooldownMs <= 0 && f.action !== 'dodge') {
      this.startDodge(f);
      return;
    }

    if (input.uppercutPressed) {
      if (f.pressure >= 100) {
        this.startSuperUppercut(f);
      } else {
        this.startUppercut(f);
      }
      return;
    }

    if (input.jabPressed) {
      this.startJab(f);
      return;
    }

    if (input.blockHeld) {
      f.action = 'block';
    } else if (f.action === 'block') {
      f.action = 'idle';
    }
  }

  private startDodge(f: FighterState): void {
    const stats = BOT_ROSTER[f.chassisId].stats;
    f.action = 'dodge';
    f.actionTimerMs = 0;
    f.actionDurationMs = stats.dodgeMs;
    f.actionHitApplied = false;
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    this.spawnPuff(f.side === 0 ? 335 : 625, 360, BOT_ROSTER[f.chassisId].palette.fluidGlow);
  }

  private startJab(f: FighterState): void {
    const stats = BOT_ROSTER[f.chassisId].stats;
    f.action = 'jab_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = stats.jabWindupMs;
    f.actionHitApplied = false;
    f.telegraphFlashMs = stats.jabWindupMs;
    f.telegraphKind = 'jab';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('light');
    if (f.isAi) sound.playTelegraph(false);
  }

  private startUppercut(f: FighterState): void {
    const stats = BOT_ROSTER[f.chassisId].stats;
    f.action = 'uppercut_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = stats.uppercutWindupMs;
    f.actionHitApplied = false;
    f.telegraphFlashMs = stats.uppercutWindupMs;
    f.telegraphKind = 'uppercut';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('heavy');
    if (f.isAi) sound.playTelegraph(true);
  }

  private startSuperUppercut(f: FighterState): void {
    f.pressure = 0;
    f.action = 'super_windup';
    f.actionTimerMs = 0;
    f.actionDurationMs = 340;
    f.actionHitApplied = false;
    f.telegraphFlashMs = 340;
    f.telegraphKind = 'super';
    f.fluidPulse = 1;
    sound.playHydraulicHiss('super');
    sound.playTelegraph(true);
    this.spawnCallout(
      'HYDRO-SUPER!',
      undefined,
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
    const stats = BOT_ROSTER[f.chassisId].stats;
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
        f.actionDurationMs = stats.jabRecoverMs;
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
        f.actionDurationMs = stats.uppercutRecoverMs;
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
        f.actionDurationMs = 430;
        break;
      case 'dodge':
        f.action = 'idle';
        f.actionTimerMs = 0;
        f.dodgeCooldownMs = stats.dodgeCooldownMs;
        break;
      case 'jab_recover':
      case 'uppercut_recover':
      case 'super_recover':
      case 'hitstun':
      case 'guard_break':
      case 'taunt':
        f.action = 'idle';
        f.actionTimerMs = 0;
        f.actionDurationMs = 0;
        break;
      default:
        break;
    }
  }

  private resolvePunchHit(attacker: FighterState, defender: FighterState, kind: PunchKind): void {
    const s = this.state;
    const atkStats = BOT_ROSTER[attacker.chassisId].stats;
    const defStats = BOT_ROSTER[defender.chassisId].stats;
    const impactX = defender.side === 0 ? 395 : 565;
    const impactY = kind === 'jab' ? 280 : 255;

    // 1. Check DODGE!
    if (defender.action === 'dodge') {
      const isPerfect = defender.actionTimerMs <= defStats.perfectWindowMs;
      attacker.counterWindowMs = kind === 'jab' ? 420 : 640;

      if (isPerfect) {
        defender.perfectDodgeTimerMs = 640;
        defender.dodgeCooldownMs = 0;
        defender.pressure = Math.min(100, defender.pressure + (kind === 'jab' ? 22 : 34));
        s.perfectDodges[defender.side] += 1;
        s.slowMoMs = 175;
        s.hitStopMs = 45;
        sound.playPerfectDodge();
        this.spawnBurst(impactX, impactY - 25, '#38BDF8', 14, 'star');
        this.spawnCallout(
          'PERFECT DODGE!',
          'COUNTER OPEN!',
          defender.side === 0 ? 330 : 630,
          205,
          '#7DD3FC',
          '#0C4A6E',
          1.1,
        );
      } else {
        defender.pressure = Math.min(100, defender.pressure + 10);
        this.spawnCallout(
          'WHIFF!',
          undefined,
          impactX,
          225,
          '#E2E8F0',
          '#334155',
          0.85,
        );
      }
      return;
    }

    // 2. Check BLOCK!
    if (defender.action === 'block') {
      if (kind === 'jab') {
        const chip = Math.max(1, Math.round(atkStats.jabDamage * defStats.guardMitigation));
        defender.hp = Math.max(1, defender.hp - chip); // Blocked jab cannot pop head
        defender.pressure = Math.min(100, defender.pressure + 6);
        attacker.pressure = Math.min(100, attacker.pressure + 4);
        s.hitStopMs = 36;
        s.shakeMs = 75;
        s.shakeIntensity = 3;
        sound.playBlockClank();
        this.spawnBurst(impactX, impactY, '#FDE047', 8, 'spark');
        this.spawnCallout('CLANK!', undefined, impactX, 235, '#CBD5E1', '#1E293B', 0.85);
        return;
      }

      // Uppercut or Hydro-Super CRACKS guard!
      const dmg =
        kind === 'super'
          ? Math.round(atkStats.superDamage * 0.48)
          : Math.round(atkStats.uppercutDamage * 0.55);
      defender.hp = Math.max(0, defender.hp - dmg);
      defender.action = 'guard_break';
      defender.actionTimerMs = 0;
      defender.actionDurationMs = kind === 'super' ? 560 : 410;
      defender.counterWindowMs = 520;
      defender.hurtFlashMs = 240;
      attacker.pressure = Math.min(100, attacker.pressure + (kind === 'super' ? 0 : 14));
      s.hitStopMs = 95;
      s.shakeMs = 190;
      s.shakeIntensity = 9;
      sound.playGuardBreak();
      this.spawnBurst(impactX, impactY, '#FB923C', 16, 'spark');
      this.spawnCallout(
        'GUARD CRACK!',
        `-${dmg} HP`,
        impactX,
        215,
        '#FDBA74',
        '#7C2D12',
        1.08,
      );
      if (defender.hp <= 0) {
        this.triggerHeadPop(attacker, defender, kind === 'super');
      }
      return;
    }

    // 3. Clean Hit! Check if it's a Punch-Out!! COUNTER HIT
    const isCounter =
      attacker.perfectDodgeTimerMs > 0 ||
      defender.counterWindowMs > 0 ||
      defender.action === 'guard_break' ||
      defender.action === 'uppercut_windup' ||
      defender.action === 'super_windup';

    attacker.perfectDodgeTimerMs = 0;
    defender.counterWindowMs = 0;

    let baseDmg =
      kind === 'super'
        ? atkStats.superDamage
        : kind === 'uppercut'
          ? atkStats.uppercutDamage
          : atkStats.jabDamage;

    if (isCounter) {
      baseDmg = Math.round(baseDmg * 1.45);
    }

    // Small combo scaling
    attacker.comboCount += 1;
    attacker.comboDecayMs = 1350;
    if (attacker.comboCount >= 3 && kind === 'jab') {
      baseDmg = Math.round(baseDmg * 1.15);
    }

    defender.hp = Math.max(0, defender.hp - baseDmg);
    defender.hurtFlashMs = kind === 'jab' ? 160 : 280;
    defender.gagTimerMs = kind === 'jab' ? 280 : 520;

    // Hydraulic pressure gains
    if (kind !== 'super') {
      const atkGain = (kind === 'uppercut' ? 18 : 11) + (isCounter ? 12 : 0);
      attacker.pressure = Math.min(100, attacker.pressure + atkGain);
    } else {
      s.supersLanded[attacker.side] += 1;
    }
    // Defender gets a modest comeback hydraulic surge when hit
    defender.pressure = Math.min(100, defender.pressure + 7);

    // Visual impact & sound
    const fluidColor = BOT_ROSTER[attacker.chassisId].palette.fluid;
    this.spawnBurst(impactX, impactY, fluidColor, kind === 'jab' ? 10 : 18, 'droplet');
    this.spawnBurst(impactX, impactY, '#FEF08A', kind === 'jab' ? 8 : 16, 'spark');

    if (defender.headId === 'toast-o-tron' && (kind !== 'jab' || isCounter)) {
      this.spawnToastSlices(defender.side === 0 ? 355 : 605, 225, 1);
    }

    // Check for HEAD-POP! (Unblocked Hydro-Super OR HP depleted)
    if (kind === 'super' || defender.hp <= 0) {
      sound.playSuperHit();
      this.triggerHeadPop(attacker, defender, kind === 'super');
      return;
    }

    // Standard hitstun & feedback
    defender.action = 'hitstun';
    defender.actionTimerMs = 0;
    defender.actionDurationMs = kind === 'uppercut' ? 350 : isCounter ? 270 : 195;
    defender.telegraphKind = 'none';
    defender.headSpringVel = kind === 'uppercut' ? 0.011 : 0.006;

    if (kind === 'uppercut') {
      sound.playUppercutHit();
      s.hitStopMs = isCounter ? 115 : 85;
      s.shakeMs = 210;
      s.shakeIntensity = isCounter ? 11 : 8;
      this.spawnCallout(
        isCounter ? 'COUNTER CRUSH!' : 'UPPERCUT!',
        `-${baseDmg}`,
        impactX,
        205,
        isCounter ? '#FEF08A' : '#FB923C',
        '#7C2D12',
        isCounter ? 1.18 : 1.02,
      );
    } else {
      sound.playJabHit();
      s.hitStopMs = isCounter ? 75 : 45;
      s.shakeMs = isCounter ? 130 : 85;
      s.shakeIntensity = isCounter ? 7 : 4.5;
      if (isCounter) {
        this.spawnCallout('COUNTER!', `-${baseDmg}`, impactX, 220, '#FDE047', '#854D0E', 1.05);
      } else if (attacker.comboCount >= 3) {
        this.spawnCallout(`${attacker.comboCount}x COMBO!`, undefined, impactX, 225, '#86EFAC', '#14532D', 0.95);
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
    this.spawnBurst(popX, 225, BOT_ROSTER[defender.chassisId].palette.fluid, 18, 'droplet');
    if (defender.headId === 'toast-o-tron') {
      this.spawnToastSlices(popX, 200, 2);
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

    // Check immediate TKO or Sudden Death win!
    if (attacker.headPopsScored >= HEAD_POPS_FOR_TKO || s.suddenDeath) {
      s.phase = 'head_pop_pause';
      s.phaseTimerMs = 1850;
      return;
    }

    // Otherwise pause dramatically, then spring head back up and continue
    s.phase = 'head_pop_pause';
    s.phaseTimerMs = 1550;
  }

  private recoverFromHeadPop(): void {
    const s = this.state;
    const p1 = s.fighters[0];
    const p2 = s.fighters[1];

    // Check TKO or Sudden Death completion
    if (
      p1.headPopsScored >= HEAD_POPS_FOR_TKO ||
      p2.headPopsScored >= HEAD_POPS_FOR_TKO ||
      s.suddenDeath
    ) {
      const winnerSide: 0 | 1 = p1.headPopsScored >= p2.headPopsScored ? 0 : 1;
      this.finishMatch(winnerSide, s.suddenDeath ? 'SUDDEN DEATH' : 'TKO');
      return;
    }

    // Snap popped head back upright with Punch-Out!! knockdown recovery HP
    for (const f of s.fighters) {
      if (f.action === 'head_popped') {
        f.hp = Math.round(f.maxHp * 0.78);
        f.headTilt = 0;
        f.headSpringVel = -0.01;
      }
      f.action = 'idle';
      f.actionTimerMs = 0;
      f.actionDurationMs = 0;
      f.counterWindowMs = 0;
      f.perfectDodgeTimerMs = 0;
    }

    s.phase = 'fighting';
    sound.playBell(1);

    // Ramp music to intense if either fighter is at match point (2 points)!
    if (p1.headPopsScored >= HEAD_POPS_FOR_TKO - 1 || p2.headPopsScored >= HEAD_POPS_FOR_TKO - 1) {
      sound.startMusic('intense');
    }
  }

  private handleRoundTimeUp(): void {
    const s = this.state;
    sound.playBell(3);

    if (s.suddenDeath) {
      // Sudden death tiebreaker by remaining HP%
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
      // Tied after 3 rounds -> go to round break announcing Sudden Death!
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
    };
    sound.stopMusic();
    if (winnerSide === 0 || s.mode === 'versus') {
      sound.playVictoryFanfare();
    } else {
      sound.playDefeatJingle();
    }
    this.onMatchEnd?.(s);
  }

  private updateFighterVisuals(f: FighterState, dt: number): void {
    f.bobPhase += dt * (f.chassisId === 'kangaroo-bot' ? 0.0085 : 0.0055);
    f.fluidPulse = Math.max(0, f.fluidPulse - dt * 0.0032);

    // Target waist lean, guard, and arm extension based on action
    let targetLean = 0;
    let targetGuard = 0;
    let targetJab = 0;
    let targetUpper = 0;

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
    f.waistLean += (targetLean - f.waistLean) * lerp;
    f.guardRaise += (targetGuard - f.guardRaise) * lerp;
    f.armJabExt += (targetJab - f.armJabExt) * Math.min(1, dt * 0.032);
    f.armUpperExt += (targetUpper - f.armUpperExt) * Math.min(1, dt * 0.03);

    // Spring hinge physics for the head!
    const targetHead = f.action === 'head_popped' ? 1.0 : 0.0;
    const force = (targetHead - f.headTilt) * 0.00055;
    f.headSpringVel = (f.headSpringVel + force * dt) * Math.pow(0.86, dt / 16);
    f.headTilt = Math.max(-0.2, Math.min(1.25, f.headTilt + f.headSpringVel * dt));
  }

  private spawnBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    kind: 'spark' | 'droplet' | 'star',
  ): void {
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
    for (let i = 0; i < 6; i++) {
      const maxLife = 280 + Math.random() * 140;
      this.state.particles.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.06 - Math.random() * 0.09,
        size: 6 + Math.random() * 7,
        color,
        alpha: 0.85,
        lifeMs: maxLife,
        maxLifeMs: maxLife,
        kind: 'puff',
        rotation: 0,
        vRot: 0,
      });
    }
  }

  private spawnToastSlices(x: number, y: number, count: number): void {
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

  private spawnCallout(
    text: string,
    subtext: string | undefined,
    x: number,
    y: number,
    color: string,
    stroke: string,
    scale = 1,
  ): void {
    this.state.callouts.push({
      text,
      subtext,
      x,
      y,
      color,
      stroke,
      lifeMs: 850,
      maxLifeMs: 850,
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
