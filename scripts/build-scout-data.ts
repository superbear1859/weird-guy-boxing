import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMatch, MatchEngine } from '../src/engine';
import { ALL_BOT_IDS } from '../src/roster';
import {
  ALL_STYLES,
  emptyFighterInput,
  PLAYSTYLES,
  StyleAIController,
  type PlaystyleConfig,
  type StyleKey,
} from '../src/styleAi';
import type { BotId, MatchResult } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SIM_DT_MS = 1000 / 60;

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

function simulateMatch(
  botA: BotId,
  botB: BotId,
  ctrlA: StyleAIController,
  ctrlB: StyleAIController,
): MatchResult {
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
    const in0 =
      s.phase === 'fighting' && s.hitStopMs <= 0
        ? ctrlA.update(SIM_DT_MS, s.fighters[0], s.fighters[1], s)
        : emptyFighterInput();
    const in1 =
      s.phase === 'fighting' && s.hitStopMs <= 0
        ? ctrlB.update(SIM_DT_MS, s.fighters[1], s.fighters[0], s)
        : emptyFighterInput();
    engine.step(SIM_DT_MS, in0, in1);
    ticks++;
  }
  return engine.state.result!;
}

const args = process.argv.slice(2);
const getArg = (name: string, fallback: string) => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? found.split('=')[1] : fallback;
};

const combos: Array<{ bot: BotId; style: StyleKey }> = [];
for (const bot of ALL_BOT_IDS) {
  for (const style of ALL_STYLES) {
    combos.push({ bot, style });
  }
}
const N = combos.length;

if (args.includes('--worker')) {
  const reactionMs = Number(getArg('reaction', '125'));
  const pairs = Number(getArg('pairs', '3'));
  const shard = Number(getArg('shard', '0'));
  const shards = Number(getArg('shards', '4'));
  const out = getArg('out', '/tmp/scout-shard.json');

  const activeStyles: Record<StyleKey, PlaystyleConfig> = Object.fromEntries(
    ALL_STYLES.map((k) => [k, { ...PLAYSTYLES[k], reactionMs }]),
  ) as Record<StyleKey, PlaystyleConfig>;

  const results: Array<[number, number, number]> = [];
  let pairNum = 0;
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (pairNum++ % shards !== shard) continue;
      const a = combos[i];
      const b = combos[j];
      const restore = installSeededRandom(reactionMs * 100000 + i * 1000 + j * 7 + 19);
      let winsA = 0;
      const games = pairs * 2;
      for (let p = 0; p < pairs; p++) {
        const r1 = simulateMatch(
          a.bot,
          b.bot,
          new StyleAIController(activeStyles[a.style]),
          new StyleAIController(activeStyles[b.style]),
        );
        if (r1.winnerSide === 0) winsA++;
        const r2 = simulateMatch(
          b.bot,
          a.bot,
          new StyleAIController(activeStyles[b.style]),
          new StyleAIController(activeStyles[a.style]),
        );
        if (r2.winnerSide === 1) winsA++;
      }
      restore();
      results.push([i, j, Math.round((winsA / games) * 100)]);
    }
  }
  writeFileSync(out, JSON.stringify(results));
} else {
  const eloPairs = Number(getArg('elo-pairs', '10'));
  const stylePairs = Number(getArg('style-pairs', '3'));
  const externalEloJson = getArg('elo-json', '');
  const loaderPath = path.join(__dirname, 'ts-loader.mjs');
  const tmpDir = path.join(ROOT_DIR, 'reports');
  mkdirSync(tmpDir, { recursive: true });
  const eloJsonPath = externalEloJson
    ? path.resolve(ROOT_DIR, externalEloJson)
    : path.join(tmpDir, 'scout-elo.json');

  if (!externalEloJson) {
    console.log(`▶ Running ELO simulation (${eloPairs} pairs/matchup)...`);
    execFileSync(
      process.execPath,
      ['--import', loaderPath, path.join(__dirname, 'elo-sim.ts'), `--pairs=${eloPairs}`, `--json=${eloJsonPath}`],
      { cwd: ROOT_DIR, stdio: 'inherit' },
    );
  } else {
    console.log(`▶ Reusing ELO results from ${path.relative(ROOT_DIR, eloJsonPath)}`);
  }

  interface EloProfile {
    profileKey: string;
    bots: Array<{
      id: BotId;
      elo: number;
      matchups: Record<string, { wins: number; games: number } | null>;
    }>;
  }
  const eloData = JSON.parse(readFileSync(eloJsonPath, 'utf8')) as EloProfile[];
  const compProf = eloData.find((p) => p.profileKey === 'competitive')!;
  const intermProf = eloData.find((p) => p.profileKey === 'intermediate')!;
  if (!externalEloJson) {
    try {
      unlinkSync(eloJsonPath);
    } catch {
      // ignore cleanup errors
    }
  }

  const shards = Math.min(4, os.cpus().length);

  async function runTier(reactionMs: number): Promise<Uint8Array> {
    const t0 = performance.now();
    const shardPaths: string[] = [];
    const procs = Array.from({ length: shards }, (_, s) => {
      const sp = path.join(tmpDir, `scout-r${reactionMs}-s${s}.json`);
      shardPaths.push(sp);
      return new Promise<void>((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            '--import',
            loaderPath,
            __filename,
            '--worker',
            `--reaction=${reactionMs}`,
            `--pairs=${stylePairs}`,
            `--shard=${s}`,
            `--shards=${shards}`,
            `--out=${sp}`,
          ],
          { cwd: ROOT_DIR, stdio: 'inherit' },
        );
        child.on('exit', (code) =>
          code === 0 ? resolve() : reject(new Error(`Shard ${s} exited ${code}`)),
        );
      });
    });
    await Promise.all(procs);
    const matrix = new Uint8Array(N * N);
    matrix.fill(50);
    for (const sp of shardPaths) {
      const arr = JSON.parse(readFileSync(sp, 'utf8')) as Array<[number, number, number]>;
      for (const [i, j, pct] of arr) {
        matrix[i * N + j] = pct;
        matrix[j * N + i] = 100 - pct;
      }
      try {
        unlinkSync(sp);
      } catch {
        // ignore cleanup errors
      }
    }
    console.log(
      `▶ Bot×Style ${reactionMs}ms (${((N * (N - 1)) / 2) * stylePairs * 2} matches) done in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
    );
    return matrix;
  }

  (async () => {
    const compStyleMatrix = await runTier(125);
    const intermStyleMatrix = await runTier(195);

    const botIndex = Object.fromEntries(ALL_BOT_IDS.map((id, i) => [id, i])) as Record<BotId, number>;
    const B = ALL_BOT_IDS.length;
    const S = ALL_STYLES.length;

    const encodeBotH2H = (prof: EloProfile): string => {
      const buf = new Uint8Array(B * B);
      buf.fill(50);
      for (const b of prof.bots) {
        const i = botIndex[b.id];
        for (const opp of ALL_BOT_IDS) {
          if (opp === b.id) continue;
          const m = b.matchups[opp];
          if (m && m.games > 0) {
            buf[i * B + botIndex[opp]] = Math.round((m.wins / m.games) * 100);
          }
        }
      }
      return Buffer.from(buf).toString('base64');
    };

    // Compute each bot's strongest relative synergy style from Pro Bot×Style matrix
    const styleAverages = ALL_STYLES.map((_, si) => {
      let sum = 0;
      let cnt = 0;
      for (let bi = 0; bi < B; bi++) {
        const row = bi * S + si;
        for (let oj = 0; oj < B; oj++) {
          if (oj === bi) continue;
          for (let os = 0; os < S; os++) {
            sum += compStyleMatrix[row * N + (oj * S + os)];
            cnt++;
          }
        }
      }
      return sum / Math.max(1, cnt);
    });

    const botSummaries: Record<
      BotId,
      { compElo: number; intermElo: number; tier: 'S+' | 'A' | 'B' | 'C' | 'D'; bestStyle: StyleKey }
    > = {} as never;

    const tierForElo = (elo: number): 'S+' | 'A' | 'B' | 'C' | 'D' => {
      if (elo >= 1900) return 'S+';
      if (elo >= 1530) return 'A';
      if (elo >= 1430) return 'B';
      if (elo >= 1340) return 'C';
      return 'D';
    };

    for (let bi = 0; bi < B; bi++) {
      const id = ALL_BOT_IDS[bi];
      const cElo = Math.round(compProf.bots.find((b) => b.id === id)!.elo);
      const iElo = Math.round(intermProf.bots.find((b) => b.id === id)!.elo);

      let bestStyle: StyleKey = 'counter';
      let bestDelta = -Infinity;
      for (let si = 0; si < S; si++) {
        const row = bi * S + si;
        let sum = 0;
        let cnt = 0;
        for (let oj = 0; oj < B; oj++) {
          if (oj === bi) continue;
          for (let os = 0; os < S; os++) {
            sum += compStyleMatrix[row * N + (oj * S + os)];
            cnt++;
          }
        }
        const avg = sum / Math.max(1, cnt);
        const delta = avg - styleAverages[si];
        if (delta > bestDelta) {
          bestDelta = delta;
          bestStyle = ALL_STYLES[si];
        }
      }

      botSummaries[id] = {
        compElo: cElo,
        intermElo: iElo,
        tier: tierForElo(cElo),
        bestStyle,
      };
    }

    const outSource = `// Auto-generated by scripts/build-scout-data.ts — do not hand-edit!
// Re-run after balance changes with: npm run sim:scout
import type { PracticeSkillId, PracticeStyleId, StyleKey } from './styleAi';
import type { BotId } from './types';

export type PowerTier = 'S+' | 'A' | 'B' | 'C' | 'D';

export interface BotScoutSummary {
  compElo: number;
  intermElo: number;
  tier: PowerTier;
  bestStyle: StyleKey;
}

export const SCOUT_BOT_ORDER: readonly BotId[] = ${JSON.stringify(ALL_BOT_IDS)};
export const SCOUT_STYLE_ORDER: readonly StyleKey[] = ${JSON.stringify(ALL_STYLES)};
export const SCOUT_H2H_MATCHES = ${((N * (N - 1)) / 2) * stylePairs * 2 * 2};

export const BOT_SCOUT_SUMMARY: Record<BotId, BotScoutSummary> = ${JSON.stringify(botSummaries, null, 2)};

const BOT_H2H_COMP_B64 = ${JSON.stringify(encodeBotH2H(compProf))};
const BOT_H2H_INTERM_B64 = ${JSON.stringify(encodeBotH2H(intermProf))};
export const BOT_STYLE_COMP_B64 = ${JSON.stringify(Buffer.from(compStyleMatrix).toString('base64'))};
export const BOT_STYLE_INTERM_B64 = ${JSON.stringify(Buffer.from(intermStyleMatrix).toString('base64'))};

function decodeB64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const B = SCOUT_BOT_ORDER.length;
const S = SCOUT_STYLE_ORDER.length;
const N = B * S;
const BOT_IDX = Object.fromEntries(SCOUT_BOT_ORDER.map((id, i) => [id, i])) as Record<BotId, number>;
const STYLE_IDX = Object.fromEntries(SCOUT_STYLE_ORDER.map((k, i) => [k, i])) as Record<StyleKey, number>;

let botCompBytes: Uint8Array | null = null;
let botIntermBytes: Uint8Array | null = null;
let styleCompBytes: Uint8Array | null = null;
let styleIntermBytes: Uint8Array | null = null;

function ensureDecoded(): void {
  if (botCompBytes) return;
  botCompBytes = decodeB64Bytes(BOT_H2H_COMP_B64);
  botIntermBytes = decodeB64Bytes(BOT_H2H_INTERM_B64);
  styleCompBytes = decodeB64Bytes(BOT_STYLE_COMP_B64);
  styleIntermBytes = decodeB64Bytes(BOT_STYLE_INTERM_B64);
}

/**
 * Returns the simulated win percentage (0–100) for botA against botB
 * across balanced all-around AI play (Everyday or Pro skill).
 */
export function getBotMatchupOdds(
  botA: BotId,
  botB: BotId,
  skill: 'everyday' | 'pro' = 'everyday',
): number {
  if (botA === botB) return 50;
  ensureDecoded();
  const buf = skill === 'pro' ? botCompBytes! : botIntermBytes!;
  return buf[BOT_IDX[botA] * B + BOT_IDX[botB]];
}

/**
 * Returns the simulated win percentage (0–100) for (botA playing styleA)
 * against (botB playing styleB).
 */
export function getBotStyleMatchupOdds(
  botA: BotId,
  styleA: StyleKey,
  botB: BotId,
  styleB: StyleKey,
  skill: 'everyday' | 'pro' = 'everyday',
): number {
  if (botA === botB && styleA === styleB) return 50;
  ensureDecoded();
  const buf = skill === 'pro' ? styleCompBytes! : styleIntermBytes!;
  const i = BOT_IDX[botA] * S + STYLE_IDX[styleA];
  const j = BOT_IDX[botB] * S + STYLE_IDX[styleB];
  return buf[i * N + j];
}

export interface PracticeMatchupForecast {
  /** Expected win % for the player's bot against the selected CPU bot + style + skill. */
  playerWinPct: number;
  /** The strongest human fighting style to use against this exact CPU bot + style combo. */
  recommendedStyle: StyleKey;
  /** Win % if the player uses that recommended style. */
  recommendedStyleWinPct: number;
}

/**
 * Estimates matchup odds for 1P Style Practice against a CPU bot + playstyle + skill tier,
 * plus the strongest counter playstyle to try against that exact CPU matchup.
 */
export function getPracticeMatchupForecast(
  playerBot: BotId,
  cpuBot: BotId,
  cpuStyle: PracticeStyleId,
  cpuSkill: PracticeSkillId,
): PracticeMatchupForecast {
  const simTier: 'everyday' | 'pro' = cpuSkill === 'pro' ? 'pro' : 'everyday';
  const rookieBonus = cpuSkill === 'rookie' ? 14 : 0;

  if (cpuStyle === 'default') {
    const base = getBotMatchupOdds(playerBot, cpuBot, simTier);
    const bestStyle = BOT_SCOUT_SUMMARY[playerBot].bestStyle;
    return {
      playerWinPct: Math.min(96, Math.max(4, base + rookieBonus)),
      recommendedStyle: bestStyle,
      recommendedStyleWinPct: Math.min(97, Math.max(6, base + rookieBonus + 6)),
    };
  }

  const prefOrder: StyleKey[] =
    simTier === 'pro'
      ? ['turtle', 'counter', 'sniper', 'slugger', 'rushdown']
      : ['counter', 'turtle', 'sniper', 'slugger', 'rushdown'];

  let avgSum = 0;
  let bestStyle: StyleKey = prefOrder[0];
  let bestPct = -1;
  for (const s of prefOrder) {
    const pct = getBotStyleMatchupOdds(playerBot, s, cpuBot, cpuStyle, simTier);
    avgSum += pct;
    if (pct > bestPct) {
      bestPct = pct;
      bestStyle = s;
    }
  }
  const avgPct = Math.round(avgSum / prefOrder.length);
  return {
    playerWinPct: Math.min(98, Math.max(2, avgPct + rookieBonus)),
    recommendedStyle: bestStyle,
    recommendedStyleWinPct: Math.min(99, Math.max(2, bestPct + rookieBonus)),
  };
}
`;

    const targetFile = path.join(ROOT_DIR, 'src/scoutData.ts');
    writeFileSync(targetFile, outSource, 'utf8');
    console.log(`✅ Generated ${path.relative(ROOT_DIR, targetFile)} (${outSource.length} bytes)`);
  })();
}
