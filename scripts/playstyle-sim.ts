import { createMatch, MatchEngine } from '../src/engine';
import { ALL_BOT_IDS, BOT_ROSTER } from '../src/roster';
import {
  ALL_STYLES,
  emptyFighterInput,
  PLAYSTYLES,
  StyleAIController as StylePlayer,
  type PlaystyleConfig,
  type StyleKey,
} from '../src/styleAi';
import type { BotId, MatchResult, PunchKind } from '../src/types';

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
