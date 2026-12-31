import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARCHETYPE_META, getBotArchetype, getEffectiveStats, type BotArchetypeId } from '../src/archetypes';
import { ALL_BOT_IDS, BOT_ROSTER } from '../src/roster';
import type { BotId } from '../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

type StyleKey = 'turtle' | 'sniper' | 'counter' | 'rushdown' | 'slugger';

interface EloJsonProfile {
  profileKey: string;
  profileLabel: string;
  totalMatches: number;
  side0WinRate: number;
  bots: Array<{
    id: BotId;
    name: string;
    tier: string;
    difficulty: number;
    hp: number;
    elo: number;
    stats: { games: number; wins: number };
    matchups: Record<string, { wins: number; games: number } | null>;
  }>;
}

interface PlaystyleJson {
  reactionMs: number;
  exp1Matches: number;
  exp2Matches: number;
  styles: Record<
    StyleKey,
    {
      key: StyleKey;
      label: string;
      winRate: number;
      perfectDodgesPerGame: number;
      damagePerGame: number;
      countersPerGame: number;
      blocksPerGame: number;
      vs: Record<StyleKey, number | null>;
      moveSharePct: Record<string, number>;
    }
  >;
  botSynergies: Array<{
    id: BotId;
    winRates: Record<StyleKey, number>;
    avgWinRate: number;
    bestStyle: StyleKey;
    bestSynergy: StyleKey;
  }>;
}

const args = process.argv.slice(2);
const pairsArg = args.find((a) => a.startsWith('--pairs='));
const pairs = pairsArg ? Math.max(1, Number(pairsArg.split('=')[1])) : 15;
const repsArg = args.find((a) => a.startsWith('--reps='));
const reps = repsArg ? Math.max(1, Number(repsArg.split('=')[1])) : 2;
const stylePairsArg = args.find((a) => a.startsWith('--style-pairs='));
const stylePairs = stylePairsArg ? Math.max(1, Number(stylePairsArg.split('=')[1])) : 3;
const reuseScout = args.includes('--reuse-scout');
const reuseAll = args.includes('--reuse-all');
const outArg = args.find((a) => a.startsWith('--out='));
const outPath = path.resolve(ROOT_DIR, outArg ? outArg.split('=')[1] : 'public/rankings.html');
const outDir = path.dirname(outPath);
const tmpDir = path.join(ROOT_DIR, 'reports');

mkdirSync(outDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });

const eloJsonPath = path.join(tmpDir, 'elo-results.json');
const styleProJsonPath = path.join(tmpDir, 'playstyle-125ms.json');
const styleHumanJsonPath = path.join(tmpDir, 'playstyle-195ms.json');
const scoutDataPath = path.join(ROOT_DIR, 'src', 'scoutData.ts');

const loaderPath = path.join(__dirname, 'ts-loader.mjs');

function runScript(scriptName: string, scriptArgs: string[]): void {
  console.log(`\n▶ Running ${scriptName} ${scriptArgs.join(' ')}`);
  execFileSync(
    process.execPath,
    ['--import', loaderPath, path.join(__dirname, scriptName), ...scriptArgs],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );
}

if (!reuseAll) {
  runScript('elo-sim.ts', [`--pairs=${pairs}`, `--json=${eloJsonPath}`]);
  runScript('playstyle-sim.ts', ['--reaction=125', `--reps=${reps}`, `--json=${styleProJsonPath}`]);
  runScript('playstyle-sim.ts', ['--reaction=195', `--reps=${reps}`, `--json=${styleHumanJsonPath}`]);
  if (!reuseScout) {
    runScript('build-scout-data.ts', [
      `--elo-json=${eloJsonPath}`,
      `--style-pairs=${stylePairs}`,
    ]);
  } else {
    console.log('\n▶ Reusing existing Bot×Style H2H matrices from src/scoutData.ts (--reuse-scout)');
  }
} else {
  console.log('\n▶ Reusing cached reports/*.json and src/scoutData.ts (--reuse-all)');
}

// Extract freshly generated Bot×Style H2H matrices from src/scoutData.ts
const scoutSrc = readFileSync(scoutDataPath, 'utf8');
function extractScout(re: RegExp, label: string): string {
  const m = scoutSrc.match(re);
  if (!m) throw new Error(`Failed to extract ${label} from src/scoutData.ts`);
  return m[1];
}
const h2hBots = JSON.parse(
  extractScout(/export const SCOUT_BOT_ORDER: readonly BotId\[\] = (\[[^\]]+\]);/, 'SCOUT_BOT_ORDER'),
) as BotId[];
const h2hStyles = JSON.parse(
  extractScout(/export const SCOUT_STYLE_ORDER: readonly StyleKey\[\] = (\[[^\]]+\]);/, 'SCOUT_STYLE_ORDER'),
) as StyleKey[];
const h2hCompB64 = extractScout(/(?:export )?const BOT_STYLE_COMP_B64 = "([^"]+)";/, 'BOT_STYLE_COMP_B64');
const h2hIntermB64 = extractScout(/(?:export )?const BOT_STYLE_INTERM_B64 = "([^"]+)";/, 'BOT_STYLE_INTERM_B64');
const h2hMatchesMatch = scoutSrc.match(/export const SCOUT_H2H_MATCHES = (\d+);/);
const h2hN = h2hBots.length * h2hStyles.length;
const h2hMatches = h2hMatchesMatch
  ? Number(h2hMatchesMatch[1])
  : ((h2hN * (h2hN - 1)) / 2) * stylePairs * 2 * 2;

const h2hCompBuf = Buffer.from(h2hCompB64, 'base64');
const h2hIntermBuf = Buffer.from(h2hIntermB64, 'base64');
if (h2hCompBuf.length !== h2hN * h2hN || h2hIntermBuf.length !== h2hN * h2hN) {
  throw new Error(
    `Bot×Style H2H matrix size mismatch: comp=${h2hCompBuf.length}, interm=${h2hIntermBuf.length}, expected=${h2hN * h2hN}`,
  );
}
let h2hMidVals = 0;
for (const v of h2hCompBuf) if (v > 0 && v < 100 && v !== 50) h2hMidVals++;
if (h2hMidVals < 200) {
  throw new Error(`Bot×Style H2H sanity check failed: only ${h2hMidVals} non-trivial cells`);
}

const eloData = JSON.parse(readFileSync(eloJsonPath, 'utf8')) as EloJsonProfile[];
const stylePro = JSON.parse(readFileSync(styleProJsonPath, 'utf8')) as PlaystyleJson;
const styleHuman = JSON.parse(readFileSync(styleHumanJsonPath, 'utf8')) as PlaystyleJson;

const compProf = eloData.find((p) => p.profileKey === 'competitive')!;
const intermProf = eloData.find((p) => p.profileKey === 'intermediate')!;
const builtinProf = eloData.find((p) => p.profileKey === 'builtin')!;

const totalMatches =
  compProf.totalMatches +
  intermProf.totalMatches +
  builtinProf.totalMatches +
  stylePro.exp1Matches +
  stylePro.exp2Matches +
  styleHuman.exp1Matches +
  (styleHuman.exp2Matches ?? 0) +
  h2hMatches;

const STYLE_META: Record<
  StyleKey,
  { emoji: string; kidName: string; realName: string; color: string; desc: string }
> = {
  turtle: {
    emoji: '🛡️',
    kidName: 'Shield Turtle',
    realName: 'Turtle / Guard Wall',
    color: 'var(--chart-5)',
    desc: 'Holds a tough high guard that stops Jabs, Crosses, and Sweeps—Shield Wall bots take 0 chip, can even PARRY low Body Hooks, and unlock 3-Hit Parry Flurries! Watch for Crusher Guard Shatters.',
  },
  sniper: {
    emoji: '🎯',
    kidName: 'Punch Stopper',
    realName: 'Cross-Sniper',
    color: 'var(--chart-1)',
    desc: 'Snipe slow windups with fast Piston Cross interrupts (Sharp Snipers earn +34% Dead-Eye Interrupts + 3-Hit Flurries!), FEINT to BAIT dodges, and drain PSI with Body Hooks!',
  },
  counter: {
    emoji: '💨',
    kidName: 'Dodge Ninja',
    realName: 'Counter-Puncher',
    color: 'var(--chart-2)',
    desc: 'Stay patient and time Perfect Dodges—Dodge Acrobats & Bosses chain-dodge and unleash guard-piercing 3-Hit Flurries! Watch for Mix-Up Blitzers catching dodges with Sweep Lock-On Flurries!',
  },
  rushdown: {
    emoji: '⚡',
    kidName: 'Speed Masher',
    realName: 'Rushdown',
    color: 'var(--chart-3)',
    desc: 'Relentless close-up Jabs, Hooks, and Crosses—strict 3rd-swing Overheat drains PSI and slows recovery, so disciplined mix-ups beat mindless button mashing!',
  },
  slugger: {
    emoji: '🔨',
    kidName: 'Big Smasher',
    realName: 'Heavy Slugger',
    color: 'var(--chart-4)',
    desc: 'Load up armored Uppercuts & Hammer Slams—Heavy Crushers get 60% windup armor, Guard Shatter (-18 PSI), cheap Feints, and Undodgeable Crusher Smash Lock-Ons!',
  },
};

const ALL_STYLES: StyleKey[] = ['turtle', 'sniper', 'counter', 'rushdown', 'slugger'];

// Compute style baselines from Experiment 2 so each style gets its top 3 synergy bots
const styleBaseline: Record<StyleKey, number> = {
  turtle: 0,
  sniper: 0,
  counter: 0,
  rushdown: 0,
  slugger: 0,
};
for (const s of ALL_STYLES) {
  styleBaseline[s] =
    stylePro.botSynergies.reduce((sum, b) => sum + b.winRates[s], 0) /
    Math.max(1, stylePro.botSynergies.length);
}

function summarizeMoves(share: Record<string, number>) {
  const flurry = Math.round(share.flurry ?? 0);
  const hooksCrosses = Math.round((share.hook ?? 0) + (share.cross ?? 0));
  const jabsSweeps = Math.round((share.jab ?? 0) + (share.sweep ?? 0));
  const heaviesSuper = Math.max(0, 100 - flurry - hooksCrosses - jabsSweeps);
  return [
    { label: '3-Hit Flurry', pct: flurry, color: 'var(--chart-5)' },
    { label: 'Hooks & Crosses', pct: hooksCrosses, color: 'var(--chart-1)' },
    { label: 'Jabs & Sweeps', pct: jabsSweeps, color: 'var(--chart-2)' },
    { label: 'Heavies & Super', pct: heaviesSuper, color: 'var(--chart-4)' },
  ].filter((m) => m.pct > 0);
}

const styleRankedComp = [...ALL_STYLES].sort(
  (a, b) => stylePro.styles[b].winRate - stylePro.styles[a].winRate,
);

const playstylesPayload = ALL_STYLES.map((key) => {
  const meta = STYLE_META[key];
  const p = stylePro.styles[key];
  const h = styleHuman.styles[key];
  const rank = styleRankedComp.indexOf(key) + 1;
  const tag =
    rank === 1
      ? '#1 STYLE'
      : p.winRate <= 0.2
        ? 'HARD MODE!'
        : rank === 2
          ? 'TOP CONTENDER'
          : 'BALANCED';

  const bestBots = [...stylePro.botSynergies]
    .sort(
      (a, b) =>
        b.winRates[key] - styleBaseline[key] - (a.winRates[key] - styleBaseline[key]),
    )
    .slice(0, 3)
    .map((b) => b.id);

  return {
    key,
    emoji: meta.emoji,
    kidName: meta.kidName,
    realName: meta.realName,
    tag,
    color: meta.color,
    desc: meta.desc,
    compWin: Math.round(p.winRate * 1000) / 10,
    intermWin: Math.round(h.winRate * 1000) / 10,
    compPd: Math.round(p.perfectDodgesPerGame * 10) / 10,
    intermPd: Math.round(h.perfectDodgesPerGame * 10) / 10,
    vsComp: p.vs,
    vsInterm: h.vs,
    movesComp: summarizeMoves(p.moveSharePct),
    movesInterm: summarizeMoves(h.moveSharePct),
    bestBots,
  };
});

const synergyProByBot = Object.fromEntries(stylePro.botSynergies.map((b) => [b.id, b]));
const synergyHumanByBot = Object.fromEntries((styleHuman.botSynergies ?? []).map((b) => [b.id, b]));

const ARCHETYPE_COLORS: Record<BotArchetypeId, string> = {
  crusher: 'var(--chart-4)',
  blitzer: 'var(--chart-3)',
  sniper: 'var(--chart-1)',
  wall: 'var(--chart-5)',
  acrobat: 'var(--chart-2)',
  boss: 'var(--chart-5)',
};

const ARCHETYPE_ORDER: BotArchetypeId[] = ['crusher', 'acrobat', 'sniper', 'blitzer', 'wall'];
const archetypesPayload = ARCHETYPE_ORDER.map((id) => {
  const m = ARCHETYPE_META[id];
  return {
    id,
    name: m.name,
    shortName: m.shortName,
    emoji: m.emoji,
    perkName: m.perkName,
    summary: m.summary,
    tradeoff: m.tradeoff,
    color: ARCHETYPE_COLORS[id],
  };
});

const botsPayload = ALL_BOT_IDS.map((id, idx) => {
  const r = BOT_ROSTER[id];
  const eff = getEffectiveStats(id);
  const arch = getBotArchetype(id);
  const archMeta = ARCHETYPE_META[arch];
  const cb = compProf.bots[idx];
  const ib = intermProf.bots[idx];
  const synPro = synergyProByBot[id];
  const synProKey: StyleKey = synPro ? synPro.bestSynergy : 'sniper';
  const synProMeta = STYLE_META[synProKey];
  const synProWr = synPro ? Math.round(synPro.winRates[synProKey] * 100) : 50;

  const synHum = synergyHumanByBot[id] ?? synPro;
  const synHumKey: StyleKey = synHum ? synHum.bestSynergy : synProKey;
  const synHumMeta = STYLE_META[synHumKey];
  const synHumWr = synHum ? Math.round(synHum.winRates[synHumKey] * 100) : synProWr;

  return {
    id,
    name: r.name,
    nickname: r.nickname,
    tier: r.tier,
    starter: r.starter,
    archetype: arch,
    archName: archMeta.name,
    archShort: archMeta.shortName,
    archEmoji: archMeta.emoji,
    archColor: ARCHETYPE_COLORS[arch],
    perkName: archMeta.perkName,
    perkSummary: archMeta.summary,
    perkTradeoff: archMeta.tradeoff,
    hp: eff.maxHp,
    jabMs: eff.jabWindupMs,
    traitName: r.trait.name,
    strong: r.trait.strongAgainst,
    weak: r.trait.weakAgainst,
    compElo: Math.round(cb.elo),
    compWin: Math.round((cb.stats.wins / cb.stats.games) * 1000) / 10,
    intermElo: Math.round(ib.elo),
    intermWin: Math.round((ib.stats.wins / ib.stats.games) * 1000) / 10,
    bestStyleCompLabel: `${synProMeta.emoji} ${synProMeta.kidName} (${synProWr}% vs. mixed field)`,
    bestStyleIntermLabel: `${synHumMeta.emoji} ${synHumMeta.kidName} (${synHumWr}% vs. mixed field)`,
    h2hComp: Object.fromEntries(
      ALL_BOT_IDS.map((oid) => [
        oid,
        id === oid
          ? null
          : Math.round((cb.matchups[oid]!.wins / cb.matchups[oid]!.games) * 100),
      ]),
    ),
    h2hInterm: Object.fromEntries(
      ALL_BOT_IDS.map((oid) => [
        oid,
        id === oid
          ? null
          : Math.round((ib.matchups[oid]!.wins / ib.matchups[oid]!.games) * 100),
      ]),
    ),
  };
});

// Dynamic discovery highlights computed directly from live sim outputs (Everyday default)
const sortedIntermBots = [...botsPayload].sort((a, b) => b.intermElo - a.intermElo);
const top1 = sortedIntermBots[0];
const top2 = sortedIntermBots[1];
const topNonWorld = sortedIntermBots.find((b) => b.tier !== 'world') ?? sortedIntermBots[3];
const biggestProJump = [...botsPayload].sort(
  (a, b) => b.compElo - b.intermElo - (a.compElo - a.intermElo),
)[0];
const topStyle = [...playstylesPayload].sort((a, b) => b.intermWin - a.intermWin)[0];
const bottomStyle = [...playstylesPayload].sort((a, b) => a.intermWin - b.intermWin)[0];
const side0Pct = Math.round(intermProf.side0WinRate * 1000) / 10;

const generatedAt = new Date().toISOString().slice(0, 10);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <title>Bot Power Rankings &amp; Head-to-Head | Weird Guy Boxing</title>
  <style>
    :root {
      color-scheme: light dark;
      --background: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --card-border: #e2e8f0;
      --foreground: #0f172a;
      --muted-foreground: #475569;
      --primary: #2563eb;
      --primary-foreground: #ffffff;
      --success: #16a34a;
      --warning: #d97706;
      --error: #dc2626;
      --chart-1: #2563eb;
      --chart-2: #0d9488;
      --chart-3: #d97706;
      --chart-4: #ea580c;
      --chart-5: #9333ea;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --background: #0b1120;
        --card: #111827;
        --border: #1f2937;
        --card-border: #1f2937;
        --foreground: #f8fafc;
        --muted-foreground: #94a3b8;
        --primary: #3b82f6;
        --primary-foreground: #ffffff;
        --success: #22c55e;
        --warning: #f59e0b;
        --error: #f87171;
        --chart-1: #3b82f6;
        --chart-2: #14b8a6;
        --chart-3: #f59e0b;
        --chart-4: #f97316;
        --chart-5: #a855f7;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: var(--background);
      color: var(--foreground);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    :where(a, button, select):focus-visible {
      outline: 2.5px solid var(--primary);
      outline-offset: 2px;
    }
    .container { max-width: 1040px; margin: 0 auto; padding: 16px 16px 40px; display: flex; flex-direction: column; gap: 20px; }
    .top-nav { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .nav-link {
      display: inline-flex; align-items: center; gap: 6px;
      text-decoration: none; color: var(--primary-foreground); background: var(--primary);
      border: 1px solid var(--primary); border-radius: 10px;
      padding: 8px 14px; min-block-size: 36px; font-size: 13px; font-weight: 800;
      transition: 140ms ease;
    }
    .nav-link:hover { filter: brightness(1.08); transform: translateY(-1px); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 20px; }
    .subcard { background: var(--background); border: 1px solid var(--card-border); border-radius: 12px; padding: 12px; }
    .muted { color: var(--muted-foreground); }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .xs { font-size: 12px; }
    .sm { font-size: 13px; }
    .bold { font-weight: 700; }
    .xbold { font-weight: 800; }
    .row { display: flex; align-items: center; gap: 8px; }
    .between { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
    .dot { width: 10px; height: 10px; border-radius: 999px; display: inline-block; }
    .toggle-wrap { display: inline-flex; padding: 4px; border-radius: 12px; border: 1px solid var(--border); background: var(--background); gap: 4px; }
    button { font-family: inherit; color: inherit; }
    .btn { border: 1px solid var(--border); background: transparent; border-radius: 8px; padding: 6px 12px; min-block-size: 32px; font-size: 12px; font-weight: 700; cursor: pointer; transition: 150ms ease; }
    .btn:hover { background: color-mix(in srgb, var(--foreground) 6%, transparent); }
    .btn.active { background: var(--primary); color: var(--primary-foreground); border-color: var(--primary); }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .grid-main { display: grid; grid-template-columns: minmax(0, 1fr) 330px; gap: 18px; align-items: start; }
    .grid-vs { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; }
    .sticky { position: sticky; top: 16px; }
    .track { width: 100%; height: 12px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--border) 65%, transparent); }
    .fill { height: 100%; border-radius: 999px; transition: width 400ms cubic-bezier(0.22, 1, 0.36, 1); }
    .bot-row { width: 100%; text-align: left; border-radius: 12px; border: 1px solid var(--card-border); background: var(--background); padding: 10px 12px; cursor: pointer; transition: 140ms ease; }
    .bot-row:hover { transform: translateX(3px); }
    .bot-row.selected { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 10%, var(--background)); }
    select { width: 100%; padding: 8px 10px; min-block-size: 38px; border-radius: 10px; border: 1px solid var(--border); background: var(--background); color: var(--foreground); font-size: 14px; font-weight: 600; }
    .select-sm { padding: 6px 10px; min-block-size: 34px; font-size: 12.5px; }
    .style-chip { border: 1px solid var(--border); border-radius: 8px; padding: 5px 8px; min-block-size: 28px; font-size: 11px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: 120ms ease; }
    .style-chip:hover { transform: translateY(-1px); }
    .style-chip.active { outline: 2px solid var(--primary); outline-offset: 1px; }
    h1 { margin: 6px 0 4px; font-size: 26px; font-weight: 900; letter-spacing: -0.02em; }
    h2 { margin: 0 0 2px; font-size: 18px; font-weight: 800; }
    h3 { margin: 0; font-size: 15px; font-weight: 800; }
    p { margin: 0; }
    .divider { border-top: 1px solid var(--card-border); padding-top: 12px; margin-top: 12px; }
    .stack { display: flex; flex-direction: column; gap: 10px; }
    .stack-sm { display: flex; flex-direction: column; gap: 6px; }
    main { display: flex; flex-direction: column; gap: 20px; }
    footer { text-align: center; padding: 6px 0 12px; }
    @media (pointer: coarse) {
      .btn, .style-chip { min-block-size: 38px; }
    }
    @media (max-width: 860px) {
      .grid-main { grid-template-columns: 1fr; }
      .sticky { position: static; }
    }
    @media (max-width: 640px) {
      .grid-3, .grid-2, .grid-vs { grid-template-columns: 1fr; }
      h1 { font-size: 22px; }
    }
  </style>
</head>
<body>
  <div class="container">

    <!-- PAGE NAVIGATION -->
    <nav class="top-nav" aria-label="Page navigation">
      <a href="./" class="nav-link">← Play Weird Guy Boxing</a>
      <button id="btn-share-link" class="btn" type="button">🔗 Copy Share Link</button>
    </nav>

    <!-- HERO HEADER -->
    <header class="card stack">
      <div class="between" style="align-items:flex-start;">
        <div class="stack-sm" style="max-width:640px;">
          <div class="wrap">
            <span class="pill" style="background:color-mix(in srgb, var(--primary) 16%, transparent); color:var(--primary);">
              🥊 ${totalMatches.toLocaleString()} Robot Fights Simulated • ${generatedAt}
            </span>
            <span class="pill" style="background:color-mix(in srgb, var(--chart-5) 18%, transparent); color:var(--chart-5);">
              ⚡ All 20 Bots • 5 Fighter Classes + Bot×Style Head-to-Head
            </span>
          </div>
          <h1>Weird Guy Boxing: Bot Power Rankings</h1>
          <p class="sm muted">
            We had computer players box every robot against every other robot <strong>${pairs * 2} times each</strong>—plus <strong>${h2hMatches.toLocaleString()} Bot × Playstyle fights</strong>!
            A <strong>Power Score</strong> of <strong>1,500</strong> is right in the middle—higher means the bot wins more fights.
          </p>
        </div>

        <div class="stack-sm">
          <span class="xs bold muted">Who is controlling the bots?</span>
          <div class="toggle-wrap" role="group" aria-label="Player reflex tier">
            <button id="btn-interm" class="btn active" type="button" aria-pressed="true">🎮 Everyday Players</button>
            <button id="btn-comp" class="btn" type="button" aria-pressed="false">🏆 Pro Players</button>
          </div>
          <span id="mode-caption" class="xs muted">Normal human speed &amp; mixes up all punches</span>
        </div>
      </div>

      <div class="wrap divider xs">
        <span class="bold muted">Power Tiers:</span>
        <span class="pill" style="background:color-mix(in srgb, var(--chart-5) 18%, transparent);"><span class="dot" style="background:var(--chart-5)"></span>Mega-Boss (1900+)</span>
        <span class="pill" style="background:color-mix(in srgb, var(--chart-1) 18%, transparent);"><span class="dot" style="background:var(--chart-1)"></span>Super Champ (1530+)</span>
        <span class="pill" style="background:color-mix(in srgb, var(--chart-2) 18%, transparent);"><span class="dot" style="background:var(--chart-2)"></span>Solid Fighter (1430+)</span>
        <span class="pill" style="background:color-mix(in srgb, var(--chart-3) 18%, transparent);"><span class="dot" style="background:var(--chart-3)"></span>Challenger (1340+)</span>
        <span class="pill" style="background:color-mix(in srgb, var(--chart-4) 18%, transparent);"><span class="dot" style="background:var(--chart-4)"></span>Underdog (&lt;1340)</span>
      </div>
    </header>

    <main>

    <!-- PODIUM -->
    <section class="card stack">
      <div class="between">
        <div>
          <h2>🥇 The Winners' Podium</h2>
          <p class="xs muted">The top 3 strongest bots out of all 20 fighters</p>
        </div>
        <span class="pill muted" style="border:1px solid var(--border);">Tap any bot to scout them!</span>
      </div>
      <div id="podium" class="grid-3" style="align-items:end;"></div>
    </section>

    <!-- BATTLE TESTER -->
    <section class="card stack">
      <div class="between">
        <div>
          <h2>⚔️ Who Would Win? Bot + Playstyle Battle Tester</h2>
          <p class="xs muted">Pick any two bots — and pick a fighting style for each corner to see how playstyles change the head-to-head matchup!</p>
        </div>
        <button id="btn-reset-styles" class="btn" type="button">🔄 Reset Styles</button>
      </div>
      <div class="grid-vs">
        <div class="stack-sm">
          <label for="pick-a" class="xs bold" style="color:var(--chart-1);">🔵 Blue Corner</label>
          <select id="pick-a"></select>
          <select id="style-a" class="select-sm" aria-label="Blue Corner Playstyle"></select>
        </div>
        <div class="xbold muted" style="text-align:center; font-size:16px;">VS</div>
        <div class="stack-sm">
          <label for="pick-b" class="xs bold" style="color:var(--chart-4);">🟠 Orange Corner</label>
          <select id="pick-b"></select>
          <select id="style-b" class="select-sm" aria-label="Orange Corner Playstyle"></select>
        </div>
      </div>
      <div id="versus-result" class="subcard stack"></div>
    </section>

    <!-- LADDER + SCOUT CARD -->
    <section class="grid-main">
      <div class="card stack">
        <div class="between" style="border-bottom:1px solid var(--card-border); padding-bottom:10px;">
          <div>
            <h2>📊 All 20 Bots — Power Ladder</h2>
            <p class="xs muted">Click any robot to see its class perk, strengths, weaknesses &amp; best playstyle</p>
          </div>
          <div class="wrap">
            <button data-filter="all" class="filter-btn btn active" type="button">All (20)</button>
            <button data-filter="world" class="filter-btn btn" type="button">World</button>
            <button data-filter="major" class="filter-btn btn" type="button">Major</button>
            <button data-filter="minor" class="filter-btn btn" type="button">Minor</button>
          </div>
        </div>
        <div id="ladder-list" class="stack-sm"></div>
      </div>

      <aside id="scout-card" class="card stack sticky"></aside>
    </section>

    <!-- PLAYSTYLE SHOWDOWN -->
    <section class="card stack">
      <div class="between">
        <div>
          <h2>🎮 How Do You Like to Box? (5 Playstyles Tested!)</h2>
          <p class="xs muted">We tested 5 fighting styles using the <strong>exact same robot</strong> on both sides—tap any style to inspect it!</p>
        </div>
        <span id="style-speed-pill" class="pill muted" style="border:1px solid var(--border);"></span>
      </div>
      <div class="grid-main">
        <div id="style-bars" class="stack-sm"></div>
        <div id="style-detail" class="subcard stack"></div>
      </div>
    </section>

    <!-- 5 FIGHTER CLASSES -->
    <section class="card stack">
      <div class="between">
        <div>
          <h2>🧬 5 Fighter Classes — Unique Perks &amp; Matchups</h2>
          <p class="xs muted">Every non-boss robot belongs to a specialized fighting class with its own win condition &amp; tradeoff (tap any bot chip to scout!)</p>
        </div>
        <span class="pill muted" style="border:1px solid var(--border);">18 Class Bots + 2 Apex Bosses</span>
      </div>
      <div id="class-grid" class="grid-3"></div>
    </section>

    <!-- 6 DYNAMIC SECRETS -->
    <section class="stack">
      <div>
        <h2>🔍 6 Big Secrets From This Simulation!</h2>
        <p class="xs muted">Automatically updated every time you run the simulator</p>
      </div>
      <div class="grid-3">
        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">${topStyle.emoji}</span><h3>Top Playstyle: ${topStyle.kidName}</h3></div>
          <p class="xs muted">
            <strong>${topStyle.kidName}</strong> (${topStyle.realName}) wins <strong>${topStyle.intermWin.toFixed(0)}%</strong> of same-bot mirror fights at Everyday speed (${topStyle.compWin.toFixed(0)}% at Pro speed), averaging <strong>${topStyle.intermPd}</strong> Perfect Dodges per fight!
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">${bottomStyle.emoji}</span><h3>Toughest Style: ${bottomStyle.kidName}</h3></div>
          <p class="xs muted">
            <strong>${bottomStyle.kidName}</strong> (${bottomStyle.realName}) wins <strong>${bottomStyle.intermWin.toFixed(0)}%</strong> at Everyday speed (${bottomStyle.compWin.toFixed(0)}% Pro)—best paired with <strong>🔨 Heavy Crusher</strong> bots!
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">👾</span><h3>Top Two Bots: ${top1.name} &amp; ${top2.name}</h3></div>
          <p class="xs muted">
            <strong>${top1.name}</strong> (${top1.hp} HP, ${top1.intermElo} pts) wins <strong>${top1.intermWin}%</strong> of Everyday fights, followed by <strong>${top2.name}</strong> (${top2.hp} HP, ${top2.intermElo} pts, ${top2.intermWin}% wins).
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">🔥</span><h3>Best Non-World Bot: ${topNonWorld.name}</h3></div>
          <p class="xs muted">
            Even though <strong>${topNonWorld.name}</strong> is in the <strong>${topNonWorld.tier.toUpperCase()}</strong> league, it ranks <strong>#${sortedIntermBots.indexOf(topNonWorld) + 1} overall</strong> for Everyday players with <strong>${topNonWorld.intermElo}</strong> Power Points!
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">📈</span><h3>Biggest Pro Jump: ${biggestProJump.name}</h3></div>
          <p class="xs muted">
            <strong>${biggestProJump.name}</strong> gains <strong>+${biggestProJump.compElo - biggestProJump.intermElo} Power Points</strong> with a Pro Player (${biggestProJump.intermElo} → ${biggestProJump.compElo})!
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">🔵</span><h3>Blue Corner Advantage Check</h3></div>
          <p class="xs muted">
            Across Everyday-level matches, Blue Corner (Side 0) won <strong>${side0Pct}%</strong> of games (50% = perfectly symmetrical; mirrored pairs cancel this out in the rankings).
          </p>
        </div>
      </div>
    </section>

    <!-- LEAGUE SHOWDOWN -->
    <section class="card stack">
      <div>
        <h2>🏟️ League Showdown: Minor vs. Major vs. World</h2>
        <p class="xs muted">Average Power Score of each arcade league</p>
      </div>
      <div id="league-bars" class="stack"></div>
    </section>

    </main>

    <footer class="xs muted">
      Weird Guy Boxing • Auto-generated from ${totalMatches.toLocaleString()} simulated matches on ${generatedAt} • <a href="./" style="color:var(--primary); font-weight:700;">Play the Game</a>
    </footer>

  </div>

  <script>
    const EMOJIS = {
      'mega-hydron': '⚡', 'weird-guy-mech': '🤖', 'pressure-king': '👑', 'espresso-bot': '☕',
      'fridge-freezer': '🧊', 'microwave-mike': '🍿', 'claw-cruncher': '🦀', 'blender-bruiser': '🥤',
      'kangaroo-bot': '🦘', 'fan-fury': '🌀', 'robo-boxer': '🥊', 'gumball-bot': '🍬',
      'lamp-champ': '💡', 'drill-bit': '🪛', 'clock-knocker': '⏰', 'magnet-head': '🧲',
      'sponge-slinger': '🧽', 'toast-o-tron': '🍞', 'plunger-pal': '🪠', 'cactus-jack': '🌵',
      'vacuum-vortex': '🌪️', 'popcorn-popper': '🍿', 'arcade-cabinet': '🕹️', 'washing-whirl': '🫧',
      'anvil-tron': '⚒️'
    };
    const BOTS = ${JSON.stringify(botsPayload)};
    const ARCHETYPES = ${JSON.stringify(archetypesPayload)};
    const PLAYSTYLES = ${JSON.stringify(playstylesPayload)};
    const BOT_STYLE_H2H = ${JSON.stringify({
      bots: h2hBots,
      styles: h2hStyles,
      compB64: h2hCompB64,
      intermB64: h2hIntermB64,
    })};
    const STYLE_ORDER = ['turtle', 'counter', 'sniper', 'rushdown', 'slugger'];

    const byId = Object.fromEntries(BOTS.map((b) => [b.id, b]));
    const styleByKey = Object.fromEntries(PLAYSTYLES.map((s) => [s.key, s]));

    const decodeB64Bytes = (b64) => {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    const BS_COMP = decodeB64Bytes(BOT_STYLE_H2H.compB64);
    const BS_INTERM = decodeB64Bytes(BOT_STYLE_H2H.intermB64);
    const BS_N = BOT_STYLE_H2H.bots.length * BOT_STYLE_H2H.styles.length;
    const BS_BOT_IDX = Object.fromEntries(BOT_STYLE_H2H.bots.map((id, i) => [id, i]));
    const BS_STYLE_IDX = Object.fromEntries(BOT_STYLE_H2H.styles.map((k, i) => [k, i]));

    let mode = 'interm';
    let tierFilter = 'all';
    let selectedBotId = ${JSON.stringify(top1.id)};
    let selectedStyleKey = ${JSON.stringify(topStyle.key)};

    const getElo = (b) => (mode === 'comp' ? b.compElo : b.intermElo);
    const getWin = (b) => (mode === 'comp' ? b.compWin : b.intermWin);
    const getH2H = (a, b) => (mode === 'comp' ? a.h2hComp[b.id] : a.h2hInterm[b.id]);
    const getRankedBots = () => [...BOTS].sort((a, b) => getElo(b) - getElo(a));

    function getBotStyleCell(botA, styleA, botB, styleB) {
      if (botA === botB && styleA === styleB) return 50;
      const buf = mode === 'comp' ? BS_COMP : BS_INTERM;
      const i = BS_BOT_IDX[botA] * BOT_STYLE_H2H.styles.length + BS_STYLE_IDX[styleA];
      const j = BS_BOT_IDX[botB] * BOT_STYLE_H2H.styles.length + BS_STYLE_IDX[styleB];
      return buf[i * BS_N + j];
    }

    function getMatchupWinPct(botA, styleA, botB, styleB) {
      if (styleA === 'all' && styleB === 'all') {
        return botA === botB ? 50 : getH2H(byId[botA], byId[botB]);
      }
      if (styleA !== 'all' && styleB !== 'all') {
        return getBotStyleCell(botA, styleA, botB, styleB);
      }
      if (styleA !== 'all' && styleB === 'all') {
        const sum = STYLE_ORDER.reduce((acc, sB) => acc + getBotStyleCell(botA, styleA, botB, sB), 0);
        return Math.round(sum / STYLE_ORDER.length);
      }
      const sum = STYLE_ORDER.reduce((acc, sA) => acc + getBotStyleCell(botA, sA, botB, styleB), 0);
      return Math.round(sum / STYLE_ORDER.length);
    }

    function getBotStyleFieldWinPct(botId, styleKey) {
      let sum = 0;
      let cnt = 0;
      for (const oppId of BOT_STYLE_H2H.bots) {
        if (oppId === botId) continue;
        for (const oppStyle of STYLE_ORDER) {
          sum += getBotStyleCell(botId, styleKey, oppId, oppStyle);
          cnt++;
        }
      }
      return Math.round(sum / Math.max(1, cnt));
    }

    function getTierInfo(elo) {
      if (elo >= 1900) return { label: 'Mega-Boss', color: 'var(--chart-5)', badge: 'S+' };
      if (elo >= 1530) return { label: 'Super Champ', color: 'var(--chart-1)', badge: 'A' };
      if (elo >= 1430) return { label: 'Solid Fighter', color: 'var(--chart-2)', badge: 'B' };
      if (elo >= 1340) return { label: 'Challenger', color: 'var(--chart-3)', badge: 'C' };
      return { label: 'Underdog', color: 'var(--chart-4)', badge: 'D' };
    }

    function speedLabel(jabMs) {
      if (jabMs <= 155) return { text: 'Lightning Fast!', bars: 5 };
      if (jabMs <= 168) return { text: 'Super Fast', bars: 4 };
      if (jabMs <= 180) return { text: 'Quick', bars: 3 };
      if (jabMs <= 195) return { text: 'Heavy & Steady', bars: 2 };
      return { text: 'Slow Windup', bars: 1 };
    }

    function renderModeButtons() {
      const compBtn = document.getElementById('btn-comp');
      const intermBtn = document.getElementById('btn-interm');
      compBtn.classList.toggle('active', mode === 'comp');
      compBtn.setAttribute('aria-pressed', String(mode === 'comp'));
      intermBtn.classList.toggle('active', mode === 'interm');
      intermBtn.setAttribute('aria-pressed', String(mode === 'interm'));
      document.getElementById('mode-caption').textContent =
        mode === 'comp'
          ? 'Fast dodges & knows every bot weakness'
          : 'Normal human speed & mixes up all punches';
    }

    function renderFilterButtons() {
      document.querySelectorAll('.filter-btn').forEach((btn) => {
        const active = btn.dataset.filter === tierFilter;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    function renderPodium() {
      const top3 = getRankedBots().slice(0, 3);
      const slots = [
        { bot: top3[1], rank: 2, medal: '🥈', minH: 165, accent: 'var(--chart-2)' },
        { bot: top3[0], rank: 1, medal: '🥇', minH: 195, accent: 'var(--chart-5)' },
        { bot: top3[2], rank: 3, medal: '🥉', minH: 148, accent: 'var(--chart-1)' },
      ];
      document.getElementById('podium').innerHTML = slots.map((s) => {
        const elo = getElo(s.bot);
        const w10 = (getWin(s.bot) / 10).toFixed(1);
        return \`
          <button type="button" data-select-bot="\${s.bot.id}"
            style="min-height:\${s.minH}px; width:100%; text-align:left; border-radius:16px; border:1px solid color-mix(in srgb, \${s.accent} 45%, var(--border)); background:color-mix(in srgb, \${s.accent} 12%, var(--background)); padding:14px; display:flex; flex-direction:column; justify-content:space-between; gap:10px; cursor:pointer;">
            <div class="between">
              <span style="font-size:24px;">\${s.medal}</span>
              <span class="pill" style="background:color-mix(in srgb, \${s.accent} 22%, transparent);">#\${s.rank} • \${elo} pts</span>
            </div>
            <div>
              <div style="font-size:28px;">\${EMOJIS[s.bot.id] || '🤖'}</div>
              <div class="xbold" style="font-size:16px;">\${s.bot.name}</div>
              <div class="xs muted">\${s.bot.nickname}</div>
            </div>
            <div class="between xs bold divider" style="margin-top:0;">
              <span>Wins ~\${w10} / 10</span>
              <span class="muted">❤️ \${s.bot.hp} HP</span>
            </div>
          </button>
        \`;
      }).join('');
    }

    function renderLadder() {
      const ranked = getRankedBots();
      const maxElo = Math.max(...ranked.map(getElo));
      const minElo = Math.min(...ranked.map(getElo));
      const span = Math.max(100, maxElo - (minElo - 120));
      const filtered = ranked
        .map((b, i) => ({ bot: b, rank: i + 1 }))
        .filter((x) => tierFilter === 'all' || x.bot.tier === tierFilter);

      document.getElementById('ladder-list').innerHTML = filtered.map(({ bot, rank }) => {
        const elo = getElo(bot);
        const win = getWin(bot);
        const t = getTierInfo(elo);
        const pct = Math.max(12, Math.min(100, ((elo - (minElo - 120)) / span) * 100));
        const isSel = bot.id === selectedBotId;
        return \`
          <button type="button" data-select-bot="\${bot.id}" class="bot-row \${isSel ? 'selected' : ''}">
            <div class="between" style="margin-bottom:6px;">
              <div class="row">
                <span class="mono xs xbold muted" style="width:24px;">#\${rank}</span>
                <span style="font-size:18px;">\${EMOJIS[bot.id] || '🤖'}</span>
                <span class="xbold">\${bot.name}</span>
                <span class="pill" style="padding:2px 6px; background:color-mix(in srgb, \${bot.archColor} 18%, transparent); color:var(--foreground);">\${bot.archEmoji} \${bot.archShort}</span>
                \${bot.starter ? '<span class="pill" style="padding:2px 6px; background:color-mix(in srgb, var(--primary) 18%, transparent); color:var(--primary);">STARTER</span>' : ''}
                <span class="pill muted" style="padding:2px 6px; border:1px solid var(--border);">\${bot.tier.toUpperCase()}</span>
              </div>
              <div class="row xs">
                <span class="bold muted">Wins \${(win / 10).toFixed(1)}/10</span>
                <span class="pill mono" style="background:color-mix(in srgb, \${t.color} 20%, transparent);">\${elo}</span>
              </div>
            </div>
            <div class="row" style="padding-left:28px;">
              <div class="track" style="flex:1;"><div class="fill" style="width:\${pct.toFixed(1)}%; background:\${t.color};"></div></div>
              <span class="xs bold muted" style="width:68px; text-align:right;">\${t.badge} • ❤️\${bot.hp}</span>
            </div>
          </button>
        \`;
      }).join('');
    }

    function renderScoutCard() {
      const ranked = getRankedBots();
      const rank = ranked.findIndex((b) => b.id === selectedBotId) + 1;
      const bot = byId[selectedBotId] || ranked[0];
      const elo = getElo(bot);
      const win = getWin(bot);
      const t = getTierInfo(elo);
      const spd = speedLabel(bot.jabMs);
      const maxHp = Math.max(...BOTS.map((b) => b.hp));
      const hpPct = Math.round((bot.hp / maxHp) * 100);
      const bestStyleText = mode === 'comp' ? bot.bestStyleCompLabel : bot.bestStyleIntermLabel;

      const opps = BOTS.filter((o) => o.id !== bot.id)
        .map((o) => ({ bot: o, wr: getH2H(bot, o) }))
        .sort((a, b) => b.wr - a.wr);
      const bestOpp = opps[0];
      const worstOpp = opps[opps.length - 1];
      const skillDiff = bot.compElo - bot.intermElo;
      const skillNote =
        skillDiff >= 50
          ? \`📈 Gains +\${skillDiff} pts with a Pro player!\`
          : skillDiff <= -50
            ? \`📉 Easier for Everyday players (\${skillDiff} pts at Pro)\`
            : '⚖️ Steady at both Pro & Everyday play';

      document.getElementById('scout-card').innerHTML = \`
        <div class="between" style="align-items:flex-start;">
          <div class="row">
            <div style="width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:28px; background:color-mix(in srgb, \${t.color} 18%, var(--background));">
              \${EMOJIS[bot.id] || '🤖'}
            </div>
            <div>
              <div class="xs bold muted">RANK #\${rank} • \${bot.tier.toUpperCase()} • \${bot.archEmoji} \${bot.archName.toUpperCase()}</div>
              <h3>\${bot.name}</h3>
              <div class="xs muted">\${bot.nickname}</div>
            </div>
          </div>
          <span class="pill" style="background:color-mix(in srgb, \${t.color} 22%, transparent); font-size:14px;">\${t.badge}</span>
        </div>

        <div class="grid-2" style="text-align:center;">
          <div class="subcard">
            <div class="xs bold muted">Power Score</div>
            <div class="mono xbold" style="font-size:22px;">\${elo}</div>
          </div>
          <div class="subcard">
            <div class="xs bold muted">Wins / 10</div>
            <div class="mono xbold" style="font-size:22px;">\${(win / 10).toFixed(1)}</div>
          </div>
        </div>

        <div class="stack-sm xs">
          <div>
            <div class="between bold" style="margin-bottom:4px;"><span>❤️ Health (HP)</span><span>\${bot.hp} / \${maxHp}</span></div>
            <div class="track" style="height:10px;"><div class="fill" style="width:\${hpPct}%; background:var(--success);"></div></div>
          </div>
          <div>
            <div class="between bold" style="margin-bottom:4px;"><span>⚡ Punch Speed</span><span>\${spd.text}</span></div>
            <div class="row" style="gap:4px;">
              \${[1, 2, 3, 4, 5].map((n) => \`<div style="flex:1; height:10px; border-radius:999px; background:\${n <= spd.bars ? 'var(--warning)' : 'color-mix(in srgb, var(--border) 60%, transparent)'};"></div>\`).join('')}
            </div>
          </div>
        </div>

        <div class="stack-sm xs divider" style="margin-top:0;">
          <div class="bold">\${bot.archEmoji} Class Perk: \${bot.perkName}</div>
          <div class="subcard stack-sm" style="border-color:color-mix(in srgb, \${bot.archColor} 45%, var(--card-border));">
            <div>\${bot.perkSummary}</div>
            <div class="muted"><strong>⚖️ Tradeoff:</strong> \${bot.perkTradeoff}</div>
          </div>
          <div class="bold">✨ Special Power: \${bot.traitName}</div>
          <div class="subcard stack-sm">
            <div><strong style="color:var(--success);">🛡️ Tough Against:</strong> \${bot.strong}</div>
            <div><strong style="color:var(--error);">💥 Weak Against:</strong> \${bot.weak}</div>
          </div>
          <div class="subcard"><strong>🎮 Best Synergy:</strong> \${bestStyleText}</div>
          <div class="subcard stack-sm">
            <div class="between bold">
              <span>🎯 Win % by Playstyle</span>
              <span class="muted" style="font-weight:600;">\${mode === 'comp' ? 'Pro' : 'Everyday'}</span>
            </div>
            \${STYLE_ORDER.map((sk) => {
              const st = styleByKey[sk];
              const pct = getBotStyleFieldWinPct(bot.id, sk);
              return \`<div class="row" style="gap:6px;">
                <span style="width:106px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">\${st.emoji} \${st.kidName}</span>
                <div class="track" style="flex:1; height:8px;"><div class="fill" style="width:\${Math.max(4, pct)}%; background:\${st.color};"></div></div>
                <span class="mono bold" style="width:32px; text-align:right;">\${pct}%</span>
              </div>\`;
            }).join('')}
          </div>
          <div class="muted bold">\${skillNote}</div>
        </div>

        <div class="grid-2 xs divider" style="margin-top:0;">
          <div class="subcard">
            <div class="muted bold">😄 Beats Most</div>
            <div class="xbold" style="margin-top:2px;">\${EMOJIS[bestOpp.bot.id] || ''} \${bestOpp.bot.name}</div>
            <div class="bold" style="color:var(--success);">Wins \${bestOpp.wr}%</div>
          </div>
          <div class="subcard">
            <div class="muted bold">😬 Toughest Foe</div>
            <div class="xbold" style="margin-top:2px;">\${EMOJIS[worstOpp.bot.id] || ''} \${worstOpp.bot.name}</div>
            <div class="bold" style="color:var(--error);">Wins \${worstOpp.wr}%</div>
          </div>
        </div>
      \`;
    }

    function renderPlaystyles() {
      document.getElementById('style-speed-pill').textContent =
        mode === 'comp' ? '⚡ Pro Reflexes (125ms)' : '🎮 Everyday Reflexes (195ms)';

      const getStyleWin = (s) => (mode === 'comp' ? s.compWin : s.intermWin);
      const sorted = [...PLAYSTYLES].sort((a, b) => getStyleWin(b) - getStyleWin(a));

      document.getElementById('style-bars').innerHTML = sorted.map((s, idx) => {
        const wr = getStyleWin(s);
        const isSel = s.key === selectedStyleKey;
        const dynamicTag =
          idx === 0
            ? '#1 STYLE'
            : wr <= 20
              ? 'HARD MODE!'
              : idx === 1
                ? 'TOP CONTENDER'
                : 'BALANCED';
        return \`
          <button type="button" data-select-style="\${s.key}" class="bot-row \${isSel ? 'selected' : ''}">
            <div class="between" style="margin-bottom:6px;">
              <div class="row">
                <span class="mono xs xbold muted">#\${idx + 1}</span>
                <span style="font-size:20px;">\${s.emoji}</span>
                <span class="xbold">\${s.kidName}</span>
                <span class="xs muted">(\${s.realName})</span>
                <span class="pill" style="padding:2px 8px; background:color-mix(in srgb, \${s.color} 20%, transparent);">\${dynamicTag}</span>
              </div>
              <span class="mono xs xbold">Wins \${(wr / 10).toFixed(1)} / 10</span>
            </div>
            <div class="row">
              <div class="track" style="flex:1;"><div class="fill" style="width:\${Math.max(8, wr)}%; background:\${s.color};"></div></div>
              <span class="mono xs bold muted" style="width:42px; text-align:right;">\${wr.toFixed(0)}%</span>
            </div>
          </button>
        \`;
      }).join('');

      const sel = styleByKey[selectedStyleKey] || sorted[0];
      const vsMap = mode === 'comp' ? sel.vsComp : sel.vsInterm;
      const moves = mode === 'comp' ? sel.movesComp : sel.movesInterm;
      const pd = mode === 'comp' ? sel.compPd : sel.intermPd;

      document.getElementById('style-detail').innerHTML = \`
        <div class="row">
          <div style="width:44px; height:44px; border-radius:12px; display:flex; align-items:center; justify-content:center; font-size:24px; background:color-mix(in srgb, \${sel.color} 20%, var(--card));">
            \${sel.emoji}
          </div>
          <div>
            <div class="xs bold muted">\${sel.realName.toUpperCase()}</div>
            <h3>\${sel.kidName}</h3>
          </div>
        </div>
        <p class="xs muted">\${sel.desc}</p>
        <div class="stack-sm xs">
          <div class="bold">⚔️ Matchups vs. Other Styles</div>
          <div class="grid-2" style="gap:6px;">
            \${PLAYSTYLES.filter((o) => o.key !== sel.key).map((o) => {
              const w = vsMap[o.key];
              const col = w >= 55 ? 'var(--success)' : w <= 45 ? 'var(--error)' : 'var(--muted-foreground)';
              return \`<div class="between" style="background:var(--card); border:1px solid var(--card-border); border-radius:8px; padding:6px 8px;"><span class="bold">\${o.emoji} \${o.kidName.split(' ')[0]}</span><span class="mono xbold" style="color:\${col};">\${w}%</span></div>\`;
            }).join('')}
          </div>
        </div>
        <div class="stack-sm xs divider" style="margin-top:0;">
          <div class="between bold"><span>🥊 Favorite Landed Punches</span><span class="muted">✨ \${pd} PD/fight</span></div>
          <div style="height:14px; border-radius:999px; overflow:hidden; display:flex; border:1px solid var(--border);">
            \${moves.map((m) => \`<div style="width:\${m.pct}%; background:\${m.color};" title="\${m.label}: \${m.pct}%"></div>\`).join('')}
          </div>
          <div class="wrap xs muted">
            \${moves.map((m) => \`<span class="row" style="gap:4px;"><span class="dot" style="width:8px; height:8px; background:\${m.color};"></span>\${m.label} <strong>\${m.pct}%</strong></span>\`).join('')}
          </div>
        </div>
        <div class="stack-sm xs divider" style="margin-top:0;">
          <div class="bold">🤖 Top Synergy Bots (tap to scout!)</div>
          <div class="wrap">
            \${sel.bestBots.map((id) => \`<button type="button" data-select-bot="\${id}" class="btn" style="background:var(--card);">\${EMOJIS[id] || ''} \${byId[id].name}</button>\`).join('')}
          </div>
        </div>
      \`;
    }

    function renderClassCards() {
      const ranked = getRankedBots();
      document.getElementById('class-grid').innerHTML = ARCHETYPES.map((cls) => {
        const members = ranked.filter((b) => b.archetype === cls.id);
        const avg = Math.round(members.reduce((s, b) => s + getElo(b), 0) / Math.max(1, members.length));
        return \`
          <article class="subcard stack-sm" style="border-color:color-mix(in srgb, \${cls.color} 45%, var(--card-border)); justify-content:space-between;">
            <div class="stack-sm">
              <div class="between">
                <div class="row">
                  <span style="font-size:20px;">\${cls.emoji}</span>
                  <div>
                    <h3>\${cls.name}</h3>
                    <div class="xs bold" style="color:\${cls.color};">\${cls.perkName}</div>
                  </div>
                </div>
                <span class="pill mono" style="background:color-mix(in srgb, \${cls.color} 20%, transparent);">avg \${avg}</span>
              </div>
              <p class="xs muted">\${cls.summary}</p>
              <p class="xs muted"><strong>⚖️ Tradeoff:</strong> \${cls.tradeoff}</p>
            </div>
            <div class="wrap divider" style="margin-top:4px; padding-top:8px; gap:6px;">
              \${members.map((b) => \`<button type="button" data-select-bot="\${b.id}" class="btn" style="background:var(--card); padding:4px 8px; min-block-size:28px;">\${EMOJIS[b.id] || ''} \${b.name} <span class="mono muted">\${getElo(b)}</span></button>\`).join('')}
            </div>
          </article>
        \`;
      }).join('');
    }

    function renderLeagueBars() {
      const leagues = [
        { key: 'world', name: '👑 World League', color: 'var(--chart-5)' },
        { key: 'major', name: '🔥 Major League', color: 'var(--chart-1)' },
        { key: 'minor', name: '🛠️ Minor League', color: 'var(--chart-3)' },
      ];
      document.getElementById('league-bars').innerHTML = leagues.map((lg) => {
        const members = BOTS.filter((b) => b.tier === lg.key);
        const avg = Math.round(members.reduce((s, b) => s + getElo(b), 0) / members.length);
        const min = Math.min(...members.map(getElo));
        const max = Math.max(...members.map(getElo));
        const pct = Math.max(15, Math.min(100, ((avg - 950) / 1000) * 100));
        return \`
          <div class="stack-sm">
            <div class="between xs bold">
              <span>\${lg.name} (\${members.length} bots)</span>
              <span>Average: <strong class="mono">\${avg} pts</strong> <span class="muted" style="font-weight:400;">(\${min} to \${max})</span></span>
            </div>
            <div class="track" style="height:16px;"><div class="fill" style="width:\${pct.toFixed(1)}%; background:\${lg.color};"></div></div>
          </div>
        \`;
      }).join('');
    }

    function styleLabel(key) {
      if (key === 'all') return '⚖️ All-Around';
      const s = styleByKey[key];
      return \`\${s.emoji} \${s.kidName}\`;
    }

    function chipBg(wr) {
      if (wr >= 60) return 'color-mix(in srgb, var(--success) 20%, var(--card))';
      if (wr <= 40) return 'color-mix(in srgb, var(--error) 18%, var(--card))';
      return 'color-mix(in srgb, var(--warning) 18%, var(--card))';
    }

    function populatePickers() {
      const ranked = getRankedBots();
      const pickA = document.getElementById('pick-a');
      const pickB = document.getElementById('pick-b');
      const styleA = document.getElementById('style-a');
      const styleB = document.getElementById('style-b');
      const prevA = pickA.value || 'weird-guy-mech';
      const prevB = pickB.value || 'mega-hydron';
      const prevSA = styleA.value || 'turtle';
      const prevSB = styleB.value || 'counter';

      const opts = ranked.map((b, i) => \`<option value="\${b.id}">#\${i + 1} \${EMOJIS[b.id] || ''} \${b.name} [\${b.archEmoji} \${b.archShort}] (\${getElo(b)} pts)</option>\`).join('');
      pickA.innerHTML = opts;
      pickB.innerHTML = opts;
      pickA.value = prevA;
      pickB.value = prevB;

      const sOpts = [
        '<option value="all">⚖️ All-Around (Mix of Styles)</option>',
        ...STYLE_ORDER.map((k) => {
          const s = styleByKey[k];
          return \`<option value="\${k}">\${s.emoji} \${s.kidName} (\${s.realName})</option>\`;
        }),
      ].join('');
      styleA.innerHTML = sOpts;
      styleB.innerHTML = sOpts;
      styleA.value = prevSA;
      styleB.value = prevSB;
    }

    function renderVersus() {
      const a = byId[document.getElementById('pick-a').value];
      const b = byId[document.getElementById('pick-b').value];
      const sA = document.getElementById('style-a').value;
      const sB = document.getElementById('style-b').value;
      const box = document.getElementById('versus-result');

      const nameA = sA === 'all' ? a.name : \`\${a.name} (\${styleLabel(sA)})\`;
      const nameB = sB === 'all' ? b.name : \`\${b.name} (\${styleLabel(sB)})\`;

      if (a.id === b.id && sA === sB) {
        box.innerHTML = \`
          <div style="text-align:center;" class="stack-sm">
            <div style="font-size:24px;">\${EMOJIS[a.id]} ⚔️ \${EMOJIS[b.id]}</div>
            <div class="xbold">Exact Mirror Match! 50 / 50 Tie!</div>
            <div class="xs muted">Pick a different bot OR pick two different playstyles to see which fighting style wins on \${a.name}!</div>
          </div>\`;
        return;
      }

      const wrA = getMatchupWinPct(a.id, sA, b.id, sB);
      const wrB = 100 - wrA;
      const nA = Math.round(wrA / 10);
      const nB = 10 - nA;
      const baseWrA = a.id === b.id ? 50 : getH2H(a, b);
      const swing = wrA - baseWrA;

      let headline = '🔥 Super close fight! Either corner can win!';
      if (wrA >= 80) headline = \`\${EMOJIS[a.id]} \${nameA} CRUSHES \${nameB}!\`;
      else if (wrA >= 60) headline = \`\${EMOJIS[a.id]} \${nameA} usually beats \${nameB}!\`;
      else if (wrA <= 20) headline = \`\${EMOJIS[b.id]} \${nameB} CRUSHES \${nameA}!\`;
      else if (wrA <= 40) headline = \`\${EMOJIS[b.id]} \${nameB} usually beats \${nameA}!\`;

      let swingHtml = '';
      if (sA === 'all' && sB === 'all') {
        swingHtml = \`<div class="xs muted" style="text-align:center;">💡 Pick a Playstyle above for either corner to see how fighting styles flip this matchup!</div>\`;
      } else if (a.id === b.id) {
        swingHtml = \`<div class="xs bold" style="text-align:center; color:var(--primary);">🪞 Same-Bot Mirror — 100% decided by Playstyle (\${styleLabel(sA)} vs \${styleLabel(sB)})!</div>\`;
      } else {
        const swingColor = Math.abs(swing) < 6 ? 'var(--muted-foreground)' : swing > 0 ? 'var(--chart-1)' : 'var(--chart-4)';
        const swingLabel =
          Math.abs(swing) < 6
            ? \`Playstyles barely change this matchup (Base: \${baseWrA}% → Now: \${wrA}%)\`
            : swing > 0
              ? \`Playstyle Boost: +\${swing}% for \${a.name}! (Base bot matchup: \${baseWrA}% → Now: \${wrA}%)\`
              : \`Playstyle Boost: +\${Math.abs(swing)}% for \${b.name}! (Base bot matchup: \${100 - baseWrA}% → Now: \${wrB}%)\`;
        swingHtml = \`<div class="xs bold" style="text-align:center; color:\${swingColor};">✨ \${swingLabel}</div>\`;
      }

      const blueTryChips = STYLE_ORDER.map((k) => {
        const st = styleByKey[k];
        const w = getMatchupWinPct(a.id, k, b.id, sB);
        return \`<button type="button" class="style-chip \${sA === k ? 'active' : ''}" data-set-style-a="\${k}" style="background:\${chipBg(w)};" aria-label="Test \${a.name} as \${st.kidName}: \${w}% win rate">\${st.emoji} \${w}%</button>\`;
      }).join('');

      const orangeTryChips = STYLE_ORDER.map((k) => {
        const st = styleByKey[k];
        const w = 100 - getMatchupWinPct(a.id, sA, b.id, k);
        return \`<button type="button" class="style-chip \${sB === k ? 'active' : ''}" data-set-style-b="\${k}" style="background:\${chipBg(w)};" aria-label="Test \${b.name} as \${st.kidName}: \${w}% win rate">\${st.emoji} \${w}%</button>\`;
      }).join('');

      box.innerHTML = \`
        <div class="xbold" style="text-align:center; font-size:16px;">\${headline}</div>
        \${swingHtml}
        <div class="between xs bold">
          <span style="color:var(--chart-1);">\${EMOJIS[a.id]} \${nameA}: ~\${nA} / 10 wins (\${wrA}%)</span>
          <span style="color:var(--chart-4);">\${EMOJIS[b.id]} \${nameB}: ~\${nB} / 10 wins (\${wrB}%)</span>
        </div>
        <div style="height:20px; border-radius:999px; overflow:hidden; display:flex; border:1px solid var(--border);">
          <div class="fill" style="width:\${wrA}%; background:var(--chart-1); color:#fff; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:900; border-radius:0;">\${wrA >= 18 ? wrA + '%' : ''}</div>
          <div class="fill" style="width:\${wrB}%; background:var(--chart-4); color:#fff; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:900; border-radius:0;">\${wrB >= 18 ? wrB + '%' : ''}</div>
        </div>
        <div class="grid-2 xs divider" style="margin-top:2px;">
          <div class="stack-sm">
            <div class="bold" style="color:var(--chart-1);">🔵 Try \${a.name} with each style (tap to switch):</div>
            <div class="wrap" style="gap:5px;">\${blueTryChips}</div>
          </div>
          <div class="stack-sm">
            <div class="bold" style="color:var(--chart-4);">🟠 Try \${b.name} with each style (tap to switch):</div>
            <div class="wrap" style="gap:5px;">\${orangeTryChips}</div>
          </div>
        </div>
        <div class="grid-2 xs muted divider" style="margin-top:2px;">
          <div><strong>\${a.name} (\${a.archEmoji} \${a.archShort}):</strong> ❤️ \${a.hp} HP • Weak to \${a.weak}</div>
          <div><strong>\${b.name} (\${b.archEmoji} \${b.archShort}):</strong> ❤️ \${b.hp} HP • Weak to \${b.weak}</div>
        </div>
      \`;
    }

    function renderAll() {
      renderModeButtons();
      renderFilterButtons();
      renderPodium();
      renderLadder();
      renderScoutCard();
      renderPlaystyles();
      renderClassCards();
      renderLeagueBars();
      populatePickers();
      renderVersus();
    }

    document.getElementById('btn-comp').addEventListener('click', () => { mode = 'comp'; renderAll(); });
    document.getElementById('btn-interm').addEventListener('click', () => { mode = 'interm'; renderAll(); });
    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => { tierFilter = btn.dataset.filter; renderFilterButtons(); renderLadder(); });
    });
    document.getElementById('pick-a').addEventListener('change', renderVersus);
    document.getElementById('pick-b').addEventListener('change', renderVersus);
    document.getElementById('style-a').addEventListener('change', renderVersus);
    document.getElementById('style-b').addEventListener('change', renderVersus);
    document.getElementById('btn-reset-styles').addEventListener('click', () => {
      document.getElementById('style-a').value = 'all';
      document.getElementById('style-b').value = 'all';
      renderVersus();
    });
    document.getElementById('btn-share-link').addEventListener('click', async () => {
      const btn = document.getElementById('btn-share-link');
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.textContent = '✅ Link Copied!';
        setTimeout(() => { btn.textContent = '🔗 Copy Share Link'; }, 2000);
      } catch {
        window.prompt('Copy this rankings link:', window.location.href);
      }
    });
    document.addEventListener('click', (e) => {
      const chipA = e.target.closest('[data-set-style-a]');
      if (chipA) {
        document.getElementById('style-a').value = chipA.getAttribute('data-set-style-a');
        renderVersus();
        return;
      }
      const chipB = e.target.closest('[data-set-style-b]');
      if (chipB) {
        document.getElementById('style-b').value = chipB.getAttribute('data-set-style-b');
        renderVersus();
        return;
      }
      const sBtn = e.target.closest('[data-select-style]');
      if (sBtn) { selectedStyleKey = sBtn.getAttribute('data-select-style'); renderPlaystyles(); return; }
      const bBtn = e.target.closest('[data-select-bot]');
      if (!bBtn) return;
      selectedBotId = bBtn.getAttribute('data-select-bot');
      renderLadder();
      renderScoutCard();
      if (bBtn.closest('#style-detail') || bBtn.closest('#class-grid')) {
        document.getElementById('scout-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    renderAll();
  </script>
</body>
</html>
`;

// Verify generated inline script parses cleanly before writing
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('Generated report is missing <script> tag');
new Function(scriptMatch[1]);

writeFileSync(outPath, html, 'utf8');
console.log(`\n✅ Generated graphical report at ${path.relative(ROOT_DIR, outPath)} (${totalMatches.toLocaleString()} simulated matches)`);
