export type BotId =
  | 'robo-boxer'
  | 'kangaroo-bot'
  | 'toast-o-tron'
  | 'plunger-pal'
  | 'cactus-jack'
  | 'sponge-slinger'
  | 'drill-bit'
  | 'fan-fury'
  | 'vacuum-vortex'
  | 'popcorn-popper'
  | 'blender-bruiser'
  | 'lamp-champ'
  | 'claw-cruncher'
  | 'magnet-head'
  | 'espresso-bot'
  | 'clock-knocker'
  | 'arcade-cabinet'
  | 'washing-whirl'
  | 'gumball-bot'
  | 'microwave-mike'
  | 'fridge-freezer'
  | 'anvil-tron'
  | 'weird-guy-mech'
  | 'pressure-king'
  | 'mega-hydron';

export type ArenaId = 'workbench' | 'breakroom' | 'hydro-lab';

export type CircuitTier = 'minor' | 'major' | 'world';

export type GameMode = 'arcade' | 'practice' | 'versus' | 'online';

export type ScreenId =
  | 'title'
  | 'online-lobby'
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
  | 'hook_windup'
  | 'hook_active'
  | 'hook_recover'
  | 'cross_windup'
  | 'cross_active'
  | 'cross_recover'
  | 'sweep_windup'
  | 'sweep_active'
  | 'sweep_recover'
  | 'uppercut_windup'
  | 'uppercut_active'
  | 'uppercut_recover'
  | 'hammer_windup'
  | 'hammer_active'
  | 'hammer_recover'
  | 'flurry_windup'
  | 'flurry_active'
  | 'flurry_recover'
  | 'super_windup'
  | 'super_active'
  | 'super_recover'
  | 'taunt'
  | 'hitstun'
  | 'guard_break'
  | 'head_popped';

export type PunchKind =
  | 'jab'
  | 'hook'
  | 'cross'
  | 'sweep'
  | 'uppercut'
  | 'hammer'
  | 'flurry'
  | 'super';

export type BotTraitId =
  | 'precision-brace'
  | 'spring-tail'
  | 'chrome-shell'
  | 'rubber-bounce'
  | 'prickly-thorns'
  | 'hydro-sponge'
  | 'torque-clutch'
  | 'whirl-blades'
  | 'blinding-flash'
  | 'iron-carapace'
  | 'polarity-repel'
  | 'caffeine-rush'
  | 'sugar-shell'
  | 'radiation-shield'
  | 'mech-overdrive'
  | 'titan-pressure'
  | 'turbo-draft'
  | 'clockwork-spring'
  | 'cryo-armor'
  | 'suction-vortex'
  | 'kernel-pop'
  | 'pixel-read'
  | 'spin-drum'
  | 'forged-iron'
  | 'apex-overdrive';

export interface BotTrait {
  id: BotTraitId;
  name: string;
  strongAgainst: string;
  weakAgainst: string;
  resistCallout: string;
  weakCallout: string;
  description: string;
}

export interface ArenaTheme {
  id: ArenaId;
  name: string;
  tierLabel: string;
  subtitle: string;
}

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
  hookDamage: number;
  uppercutDamage: number;
  hammerDamage: number;
  superDamage: number;
  jabWindupMs: number;
  jabActiveMs: number;
  jabRecoverMs: number;
  hookWindupMs: number;
  hookActiveMs: number;
  hookRecoverMs: number;
  hookPressureDrain: number;
  uppercutWindupMs: number;
  uppercutActiveMs: number;
  uppercutRecoverMs: number;
  hammerWindupMs: number;
  hammerActiveMs: number;
  hammerRecoverMs: number;
  dodgeMs: number;
  dodgeCooldownMs: number;
  perfectWindowMs: number;
  guardMitigation: number;
}

export interface BotProfile {
  id: BotId;
  name: string;
  nickname: string;
  origin: string;
  record: string;
  kitOfficial: boolean;
  starter: boolean;
  difficulty: number;
  tier: CircuitTier;
  homeArena: ArenaId;
  weightLabel: string;
  headGagLabel: string;
  bio: string;
  introQuote: string;
  betweenRoundQuotes: string[];
  cornerTip: string;
  victoryQuote: string;
  trait: BotTrait;
  palette: BotPalette;
  stats: BotStats;
}

export interface FighterInput {
  jabPressed: boolean;
  hookPressed: boolean;
  crossPressed: boolean;
  sweepPressed: boolean;
  uppercutPressed: boolean;
  hammerPressed: boolean;
  dodgePressed: boolean;
  blockHeld: boolean;
}

export interface FighterState {
  side: 0 | 1;
  chassisId: BotId;
  headId: BotId;
  isAi: boolean;

  hp: number;
  maxHp: number;
  pressure: number;
  headPopsScored: number;

  action: FighterAction;
  actionTimerMs: number;
  actionDurationMs: number;
  actionHitApplied: boolean;
  flurryHitsApplied: number;
  flurryStep: number;

  dodgeCooldownMs: number;
  perfectDodgeTimerMs: number;
  whiffDodgeTimerMs: number;
  feintBaitTimerMs: number;
  nextAttackUndodgeable: boolean;
  currentAttackUndodgeable: boolean;
  counterWindowMs: number;
  comboCount: number;
  comboDecayMs: number;
  lastAttackKind: PunchKind | null;
  repeatAttackCount: number;
  repeatDecayMs: number;
  currentAttackStale: number;
  currentAttackMixup: boolean;
  rapidSwingCount: number;
  rapidSwingDecayMs: number;
  currentAttackOverheat: number;
  blockHeldMs: number;
  parryCooldownMs: number;
  extraRecoverMs: number;
  consecutiveHitsTaken: number;
  hitstunDecayMs: number;
  hurtFlashMs: number;
  resistFlashMs: number;
  telegraphFlashMs: number;
  telegraphKind:
    | 'none'
    | 'jab'
    | 'hook'
    | 'cross'
    | 'sweep'
    | 'uppercut'
    | 'hammer'
    | 'flurry'
    | 'super'
    | 'feint';

  waistLean: number;
  guardRaise: number;
  armJabExt: number;
  armHookExt: number;
  armCrossExt: number;
  armSweepExt: number;
  armUpperExt: number;
  armHammerExt: number;
  headTilt: number;
  headSpringVel: number;
  fluidPulse: number;
  bobPhase: number;
  gagTimerMs: number;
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
  kind: 'spark' | 'droplet' | 'toast' | 'ring' | 'star' | 'puff' | 'bubble' | 'bolt' | 'gumball';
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

export interface FighterBoutStats {
  punchesThrown: number;
  punchesLanded: number;
  thrownByKind: Record<PunchKind, number>;
  landedByKind: Record<PunchKind, number>;
  damageDealt: number;
  countersLanded: number;
  crossInterrupts: number;
  weaknessHits: number;
  resistedHits: number;
  guardBreaks: number;
  guardBypasses: number;
  blocks: number;
  parries: number;
  blockTimeMs: number;
  dodges: number;
  perfectDodges: number;
  whiffDodges: number;
  flurryOpportunities: number;
  punishConversions: number;
  reactionSumMs: number;
  reactionSamples: number;
  feints: number;
  baitedDodges: number;
  dodgeCatches: number;
  overheatSwings: number;
  maxCombo: number;
  psiDrained: number;
  supersLanded: number;
}

export interface MatchResult {
  winnerSide: 0 | 1;
  method: 'TKO' | 'DECISION' | 'SUDDEN DEATH';
  scores: [number, number];
  roundsFought: number;
  elapsedSec: number;
  perfectDodges: [number, number];
  supersLanded: [number, number];
  boutStats: [FighterBoutStats, FighterBoutStats];
}

export interface MatchState {
  mode: GameMode;
  arenaId: ArenaId;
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
  boutStats: [FighterBoutStats, FighterBoutStats];
  result: MatchResult | null;
}

export interface CircuitBout {
  opponentId: BotId;
  arenaId: ArenaId;
  tier: CircuitTier;
  label: string;
}

export interface CircuitProgress {
  starterId: BotId;
  headId: BotId;
  bouts: CircuitBout[];
  currentBoutIndex: number;
  completedBouts: number[];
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
  defeatedBouts: number[];
  activeBoutIndex: number;
}
