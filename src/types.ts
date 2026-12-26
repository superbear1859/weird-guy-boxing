export type BotId =
  | 'robo-boxer'
  | 'kangaroo-bot'
  | 'toast-o-tron'
  | 'plunger-pal'
  | 'claw-cruncher';

export type GameMode = 'arcade' | 'versus';

export type ScreenId =
  | 'title'
  | 'select'
  | 'ladder'
  | 'intro'
  | 'fight'
  | 'round-break'
  | 'match-over';

export type FighterAction =
  | 'idle'
  | 'block'
  | 'dodge'
  | 'jab_windup'
  | 'jab_active'
  | 'jab_recover'
  | 'uppercut_windup'
  | 'uppercut_active'
  | 'uppercut_recover'
  | 'super_windup'
  | 'super_active'
  | 'super_recover'
  | 'taunt'
  | 'hitstun'
  | 'guard_break'
  | 'head_popped';

export type PunchKind = 'jab' | 'uppercut' | 'super';

export interface BotPalette {
  primary: string;
  primaryDark: string;
  primaryLight: string;
  accent: string;
  frame: string;
  frameShade: string;
  fluid: string;
  fluidGlow: string;
  glove: string;
  gloveHighlight: string;
  eye: string;
}

export interface BotStats {
  maxHp: number;
  jabDamage: number;
  uppercutDamage: number;
  superDamage: number;
  jabWindupMs: number;
  jabActiveMs: number;
  jabRecoverMs: number;
  uppercutWindupMs: number;
  uppercutActiveMs: number;
  uppercutRecoverMs: number;
  dodgeMs: number;
  dodgeCooldownMs: number;
  perfectWindowMs: number;
  guardMitigation: number; // 0.15 means 15% damage taken on blocked jab
}

export interface BotProfile {
  id: BotId;
  name: string;
  nickname: string;
  origin: string;
  record: string;
  kitOfficial: boolean;
  starter: boolean;
  difficulty: number; // 1-5
  weightLabel: string;
  headGagLabel: string;
  bio: string;
  introQuote: string;
  betweenRoundQuotes: string[];
  cornerTip: string;
  victoryQuote: string;
  palette: BotPalette;
  stats: BotStats;
}

export interface FighterInput {
  jabPressed: boolean;
  uppercutPressed: boolean;
  dodgePressed: boolean;
  blockHeld: boolean;
}

export interface FighterState {
  side: 0 | 1; // 0 = left (P1), 1 = right (P2 / AI)
  chassisId: BotId;
  headId: BotId;
  isAi: boolean;

  hp: number;
  maxHp: number;
  pressure: number; // 0..100
  headPopsScored: number; // points scored BY this fighter

  action: FighterAction;
  actionTimerMs: number;
  actionDurationMs: number;
  actionHitApplied: boolean;

  dodgeCooldownMs: number;
  perfectDodgeTimerMs: number; // active counter-window bonus after perfect dodge
  counterWindowMs: number; // extra vulnerability window on opponent after whiff/dodge
  comboCount: number;
  comboDecayMs: number;
  hurtFlashMs: number;
  telegraphFlashMs: number;
  telegraphKind: 'none' | 'jab' | 'uppercut' | 'super' | 'feint';

  // Animated visual scalars
  waistLean: number; // -1 = leaned back dodge, 0 = neutral, +1 = forward punch lunge
  guardRaise: number; // 0..1
  armJabExt: number; // 0..1
  armUpperExt: number; // 0..1
  headTilt: number; // 0 = upright, 1 = popped all the way back on spring hinge
  headSpringVel: number;
  fluidPulse: number; // 0..1 pulse traveling through clear vinyl hydraulic tubes
  bobPhase: number;
  gagTimerMs: number; // custom head-pop / stun visual gag animation timer
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  lifeMs: number;
  maxLifeMs: number;
  kind: 'spark' | 'droplet' | 'toast' | 'ring' | 'star' | 'puff';
  rotation: number;
  vRot: number;
}

export interface FloatingCallout {
  text: string;
  subtext?: string;
  x: number;
  y: number;
  color: string;
  stroke: string;
  lifeMs: number;
  maxLifeMs: number;
  scale: number;
}

export type MatchPhase =
  | 'ready_banner'
  | 'fighting'
  | 'head_pop_pause'
  | 'round_end'
  | 'match_end';

export interface MatchResult {
  winnerSide: 0 | 1;
  method: 'TKO' | 'DECISION' | 'SUDDEN DEATH';
  scores: [number, number];
  roundsFought: number;
  elapsedSec: number;
  perfectDodges: [number, number];
  supersLanded: [number, number];
}

export interface MatchState {
  mode: GameMode;
  round: number;
  maxRounds: number;
  roundTimeMs: number;
  suddenDeath: boolean;
  phase: MatchPhase;
  phaseTimerMs: number;
  bannerText: string;
  bannerSubtext: string;

  fighters: [FighterState, FighterState];
  particles: Particle[];
  callouts: FloatingCallout[];

  hitStopMs: number;
  slowMoMs: number;
  shakeMs: number;
  shakeIntensity: number;
  flashAlpha: number;
  flashColor: string;

  scoreboardFlipTimerMs: [number, number];
  totalElapsedMs: number;
  perfectDodges: [number, number];
  supersLanded: [number, number];
  result: MatchResult | null;
}

export interface CircuitProgress {
  starterId: BotId;
  headId: BotId;
  opponents: BotId[];
  currentBoutIndex: number;
  totalTimeSec: number;
}

export interface SavedStats {
  muted: boolean;
  arcadeClears: number;
  unlockedBots: BotId[];
  championshipBelts: BotId[];
  bestCircuitSec: number | null;
  totalHeadPops: number;
  versusMatches: number;
}
