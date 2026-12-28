import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
const outArg = args.find((a) => a.startsWith('--out='));
const outPath = path.resolve(ROOT_DIR, outArg ? outArg.split('=')[1] : 'reports/bot-rankings.html');
const outDir = path.dirname(outPath);

mkdirSync(outDir, { recursive: true });

const eloJsonPath = path.join(outDir, 'elo-results.json');
const styleProJsonPath = path.join(outDir, 'playstyle-125ms.json');
const styleHumanJsonPath = path.join(outDir, 'playstyle-195ms.json');

const loaderPath = path.join(__dirname, 'ts-loader.mjs');

function runScript(scriptName: string, scriptArgs: string[]): void {
  console.log(`\n▶ Running ${scriptName} ${scriptArgs.join(' ')}`);
  execFileSync(
    process.execPath,
    ['--import', loaderPath, path.join(__dirname, scriptName), ...scriptArgs],
    { cwd: ROOT_DIR, stdio: 'inherit' },
  );
}

runScript('elo-sim.ts', [`--pairs=${pairs}`, `--json=${eloJsonPath}`]);
runScript('playstyle-sim.ts', ['--reaction=125', `--reps=${reps}`, `--json=${styleProJsonPath}`]);
runScript('playstyle-sim.ts', ['--reaction=195', `--reps=${reps}`, '--skip-bots', `--json=${styleHumanJsonPath}`]);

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
  styleHuman.exp1Matches;

const STYLE_META: Record<
  StyleKey,
  { emoji: string; kidName: string; realName: string; color: string; desc: string }
> = {
  turtle: {
    emoji: '🛡️',
    kidName: 'Shield Turtle',
    realName: 'Turtle / Guard Wall',
    color: 'var(--chart-5)',
    desc: 'Holds a tough high guard that stops Jabs, Crosses, and Hydro-Sweeps—watch out for guard-bypassing Body Hooks and armor-cracking Hammers!',
  },
  sniper: {
    emoji: '🎯',
    kidName: 'Punch Stopper',
    realName: 'Cross-Sniper',
    color: 'var(--chart-1)',
    desc: 'Interrupt slow enemy punches with fast Piston Crosses for bonus stun, bait Dodges with Feints, and drain Super PSI with Body Hooks!',
  },
  counter: {
    emoji: '💨',
    kidName: 'Dodge Ninja',
    realName: 'Counter-Puncher',
    color: 'var(--chart-2)',
    desc: 'Stay patient, time Perfect Dodges, and blast back with guard-piercing 3-Hit Piston Flurries—just watch out for fresh Hydro-Sweeps and Feints!',
  },
  rushdown: {
    emoji: '⚡',
    kidName: 'Speed Masher',
    realName: 'Rushdown',
    color: 'var(--chart-3)',
    desc: 'Throw fast Jabs, Hooks, and Crosses to overwhelm slower bots—just watch out for PSI Venting & Low-PSI slowdown on 3+ nonstop swings!',
  },
  slugger: {
    emoji: '🔨',
    kidName: 'Big Smasher',
    realName: 'Heavy Slugger',
    color: 'var(--chart-4)',
    desc: 'Swing armored Hammer Slams and Uppercuts that power through plain Jabs/Hooks—high risk against dodgers and Cross interrupts!',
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

const synergyByBot = Object.fromEntries(stylePro.botSynergies.map((b) => [b.id, b]));

const botsPayload = ALL_BOT_IDS.map((id, idx) => {
  const r = BOT_ROSTER[id];
  const cb = compProf.bots[idx];
  const ib = intermProf.bots[idx];
  const syn = synergyByBot[id];
  const synKey: StyleKey = syn ? syn.bestSynergy : 'sniper';
  const synMeta = STYLE_META[synKey];
  const synWr = syn ? Math.round(syn.winRates[synKey] * 100) : 50;

  return {
    id,
    name: r.name,
    nickname: r.nickname,
    tier: r.tier,
    starter: r.starter,
    hp: r.stats.maxHp,
    jabMs: r.stats.jabWindupMs,
    traitName: r.trait.name,
    strong: r.trait.strongAgainst,
    weak: r.trait.weakAgainst,
    compElo: Math.round(cb.elo),
    compWin: Math.round((cb.stats.wins / cb.stats.games) * 1000) / 10,
    intermElo: Math.round(ib.elo),
    intermWin: Math.round((ib.stats.wins / ib.stats.games) * 1000) / 10,
    bestStyleLabel: `${synMeta.emoji} ${synMeta.kidName} (${synWr}% vs. mixed field)`,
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

// Dynamic discovery highlights computed directly from live sim outputs
const sortedCompBots = [...botsPayload].sort((a, b) => b.compElo - a.compElo);
const top1 = sortedCompBots[0];
const top2 = sortedCompBots[1];
const topNonWorld = sortedCompBots.find((b) => b.tier !== 'world') ?? sortedCompBots[3];
const biggestProJump = [...botsPayload].sort(
  (a, b) => b.compElo - b.intermElo - (a.compElo - a.intermElo),
)[0];
const topStyle = [...playstylesPayload].sort((a, b) => b.compWin - a.compWin)[0];
const bottomStyle = [...playstylesPayload].sort((a, b) => a.compWin - b.compWin)[0];
const side0Pct = Math.round(compProf.side0WinRate * 1000) / 10;

const generatedAt = new Date().toISOString().slice(0, 10);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Weird Guy Boxing — Bot Power Rankings</title>
  <style>
    :root {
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
    .container { max-width: 1040px; margin: 0 auto; padding: 20px 16px 40px; display: flex; flex-direction: column; gap: 20px; }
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
    .btn { border: 1px solid var(--border); background: transparent; border-radius: 8px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; transition: 150ms ease; }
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
    select { width: 100%; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--background); color: var(--foreground); font-size: 14px; font-weight: 600; }
    h1 { margin: 6px 0 4px; font-size: 26px; font-weight: 900; letter-spacing: -0.02em; }
    h2 { margin: 0 0 2px; font-size: 18px; font-weight: 800; }
    h3 { margin: 0; font-size: 15px; font-weight: 800; }
    p { margin: 0; }
    .divider { border-top: 1px solid var(--card-border); padding-top: 12px; margin-top: 12px; }
    .stack { display: flex; flex-direction: column; gap: 10px; }
    .stack-sm { display: flex; flex-direction: column; gap: 6px; }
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

    <!-- HERO HEADER -->
    <header class="card stack">
      <div class="between" style="align-items:flex-start;">
        <div class="stack-sm" style="max-width:640px;">
          <div>
            <span class="pill" style="background:color-mix(in srgb, var(--primary) 16%, transparent); color:var(--primary);">
              🥊 ${totalMatches.toLocaleString()} Robot Fights Simulated • ${generatedAt}
            </span>
          </div>
          <h1>Weird Guy Boxing: Bot Power Rankings</h1>
          <p class="sm muted">
            We had computer players box every robot against every other robot <strong>${pairs * 2} times each</strong>!
            A <strong>Power Score</strong> of <strong>1,500</strong> is right in the middle—higher means the bot wins more fights.
          </p>
        </div>

        <div class="stack-sm">
          <span class="xs bold muted">Who is controlling the bots?</span>
          <div class="toggle-wrap" role="tablist">
            <button id="btn-comp" class="btn active" type="button">🏆 Pro Players</button>
            <button id="btn-interm" class="btn" type="button">🎮 Everyday Players</button>
          </div>
          <span id="mode-caption" class="xs muted">Fast dodges &amp; knows every weakness</span>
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
      <div>
        <h2>⚔️ Who Would Win? Battle Tester</h2>
        <p class="xs muted">Pick any two bots to see who wins out of 10 fights!</p>
      </div>
      <div class="grid-vs">
        <div class="stack-sm">
          <label for="pick-a" class="xs bold" style="color:var(--chart-1);">🔵 Blue Corner</label>
          <select id="pick-a"></select>
        </div>
        <div class="xbold muted" style="text-align:center; font-size:16px;">VS</div>
        <div class="stack-sm">
          <label for="pick-b" class="xs bold" style="color:var(--chart-4);">🟠 Orange Corner</label>
          <select id="pick-b"></select>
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
            <p class="xs muted">Click any robot to see its strengths, weaknesses &amp; best playstyle</p>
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
            <strong>${topStyle.kidName}</strong> (${topStyle.realName}) wins <strong>${topStyle.compWin.toFixed(0)}%</strong> of same-bot mirror fights at Pro speed (${topStyle.intermWin.toFixed(0)}% at Everyday speed), averaging <strong>${topStyle.compPd}</strong> Perfect Dodges per fight!
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">${bottomStyle.emoji}</span><h3>Toughest Style: ${bottomStyle.kidName}</h3></div>
          <p class="xs muted">
            <strong>${bottomStyle.kidName}</strong> (${bottomStyle.realName}) only wins <strong>${bottomStyle.compWin.toFixed(0)}%</strong> at Pro speed (${bottomStyle.intermWin.toFixed(0)}% Everyday)—slow windups are easy to dodge or interrupt.
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">👾</span><h3>Top Two Bots: ${top1.name} &amp; ${top2.name}</h3></div>
          <p class="xs muted">
            <strong>${top1.name}</strong> (${top1.hp} HP, ${top1.compElo} pts) wins <strong>${top1.compWin}%</strong> of fights, followed by <strong>${top2.name}</strong> (${top2.hp} HP, ${top2.compElo} pts, ${top2.compWin}% wins).
          </p>
        </div>

        <div class="card stack-sm">
          <div class="row"><span style="font-size:22px;">🔥</span><h3>Best Non-World Bot: ${topNonWorld.name}</h3></div>
          <p class="xs muted">
            Even though <strong>${topNonWorld.name}</strong> is in the <strong>${topNonWorld.tier.toUpperCase()}</strong> league, it ranks <strong>#${sortedCompBots.indexOf(topNonWorld) + 1} overall</strong> with <strong>${topNonWorld.compElo}</strong> Power Points!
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
            Across Pro-level matches, Blue Corner (Side 0) won <strong>${side0Pct}%</strong> of games (50% = perfectly symmetrical; mirrored pairs cancel this out in the rankings).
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

  </div>

  <script>
    const EMOJIS = {
      'mega-hydron': '⚡', 'weird-guy-mech': '🤖', 'pressure-king': '👑', 'espresso-bot': '☕',
      'fridge-freezer': '🧊', 'microwave-mike': '🍿', 'claw-cruncher': '🦀', 'blender-bruiser': '🥤',
      'kangaroo-bot': '🦘', 'fan-fury': '🌀', 'robo-boxer': '🥊', 'gumball-bot': '🍬',
      'lamp-champ': '💡', 'drill-bit': '🪛', 'clock-knocker': '⏰', 'magnet-head': '🧲',
      'sponge-slinger': '🧽', 'toast-o-tron': '🍞', 'plunger-pal': '🪠', 'cactus-jack': '🌵'
    };
    const BOTS = ${JSON.stringify(botsPayload)};
    const PLAYSTYLES = ${JSON.stringify(playstylesPayload)};

    const byId = Object.fromEntries(BOTS.map((b) => [b.id, b]));
    const styleByKey = Object.fromEntries(PLAYSTYLES.map((s) => [s.key, s]));

    let mode = 'comp';
    let tierFilter = 'all';
    let selectedBotId = ${JSON.stringify(top1.id)};
    let selectedStyleKey = ${JSON.stringify(topStyle.key)};

    const getElo = (b) => (mode === 'comp' ? b.compElo : b.intermElo);
    const getWin = (b) => (mode === 'comp' ? b.compWin : b.intermWin);
    const getH2H = (a, b) => (mode === 'comp' ? a.h2hComp[b.id] : a.h2hInterm[b.id]);
    const getRankedBots = () => [...BOTS].sort((a, b) => getElo(b) - getElo(a));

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
      document.getElementById('btn-comp').classList.toggle('active', mode === 'comp');
      document.getElementById('btn-interm').classList.toggle('active', mode === 'interm');
      document.getElementById('mode-caption').textContent =
        mode === 'comp'
          ? 'Fast dodges & knows every bot weakness'
          : 'Normal human speed & mixes up all punches';
    }

    function renderFilterButtons() {
      document.querySelectorAll('.filter-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filter === tierFilter);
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
              <div class="xs bold muted">RANK #\${rank} • \${bot.tier.toUpperCase()}</div>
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
          <div class="bold">✨ Special Power: \${bot.traitName}</div>
          <div class="subcard stack-sm">
            <div><strong style="color:var(--success);">🛡️ Tough Against:</strong> \${bot.strong}</div>
            <div><strong style="color:var(--error);">💥 Weak Against:</strong> \${bot.weak}</div>
          </div>
          <div class="subcard"><strong>🎮 Best Synergy:</strong> \${bot.bestStyleLabel}</div>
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
        return \`
          <button type="button" data-select-style="\${s.key}" class="bot-row \${isSel ? 'selected' : ''}">
            <div class="between" style="margin-bottom:6px;">
              <div class="row">
                <span class="mono xs xbold muted">#\${idx + 1}</span>
                <span style="font-size:20px;">\${s.emoji}</span>
                <span class="xbold">\${s.kidName}</span>
                <span class="xs muted">(\${s.realName})</span>
                <span class="pill" style="padding:2px 8px; background:color-mix(in srgb, \${s.color} 20%, transparent);">\${s.tag}</span>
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

    function populatePickers() {
      const ranked = getRankedBots();
      const pickA = document.getElementById('pick-a');
      const pickB = document.getElementById('pick-b');
      const prevA = pickA.value || 'kangaroo-bot';
      const prevB = pickB.value || 'robo-boxer';
      const opts = ranked.map((b, i) => \`<option value="\${b.id}">#\${i + 1} \${EMOJIS[b.id] || ''} \${b.name} (\${getElo(b)} pts)</option>\`).join('');
      pickA.innerHTML = opts;
      pickB.innerHTML = opts;
      pickA.value = prevA;
      pickB.value = prevB;
    }

    function renderVersus() {
      const a = byId[document.getElementById('pick-a').value];
      const b = byId[document.getElementById('pick-b').value];
      const box = document.getElementById('versus-result');
      if (a.id === b.id) {
        box.innerHTML = \`<div style="text-align:center;" class="stack-sm"><div style="font-size:24px;">\${EMOJIS[a.id]} ⚔️ \${EMOJIS[b.id]}</div><div class="xbold">Mirror Match! 50 / 50 Tie!</div><div class="xs muted">Pick two different bots to compare them!</div></div>\`;
        return;
      }
      const wrA = getH2H(a, b);
      const wrB = 100 - wrA;
      const nA = Math.round(wrA / 10);
      const nB = 10 - nA;
      let headline = '🔥 Super close fight! Either bot can win!';
      if (wrA >= 80) headline = \`\${EMOJIS[a.id]} \${a.name} CRUSHES \${b.name}!\`;
      else if (wrA >= 60) headline = \`\${EMOJIS[a.id]} \${a.name} usually beats \${b.name}!\`;
      else if (wrA <= 20) headline = \`\${EMOJIS[b.id]} \${b.name} CRUSHES \${a.name}!\`;
      else if (wrA <= 40) headline = \`\${EMOJIS[b.id]} \${b.name} usually beats \${a.name}!\`;

      box.innerHTML = \`
        <div class="xbold" style="text-align:center; font-size:16px;">\${headline}</div>
        <div class="between xs bold">
          <span style="color:var(--chart-1);">\${EMOJIS[a.id]} \${a.name}: ~\${nA} / 10 wins (\${wrA}%)</span>
          <span style="color:var(--chart-4);">\${EMOJIS[b.id]} \${b.name}: ~\${nB} / 10 wins (\${wrB}%)</span>
        </div>
        <div style="height:20px; border-radius:999px; overflow:hidden; display:flex; border:1px solid var(--border);">
          <div class="fill" style="width:\${wrA}%; background:var(--chart-1); color:#fff; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:900; border-radius:0;">\${wrA >= 18 ? wrA + '%' : ''}</div>
          <div class="fill" style="width:\${wrB}%; background:var(--chart-4); color:#fff; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:900; border-radius:0;">\${wrB >= 18 ? wrB + '%' : ''}</div>
        </div>
        <div class="grid-2 xs muted">
          <div><strong>\${a.name}:</strong> ❤️ \${a.hp} HP • Weak to \${a.weak}</div>
          <div><strong>\${b.name}:</strong> ❤️ \${b.hp} HP • Weak to \${b.weak}</div>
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
    document.addEventListener('click', (e) => {
      const sBtn = e.target.closest('[data-select-style]');
      if (sBtn) { selectedStyleKey = sBtn.getAttribute('data-select-style'); renderPlaystyles(); return; }
      const bBtn = e.target.closest('[data-select-bot]');
      if (!bBtn) return;
      selectedBotId = bBtn.getAttribute('data-select-bot');
      renderLadder();
      renderScoutCard();
      if (bBtn.closest('#style-detail')) {
        document.getElementById('scout-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    renderAll();
  </script>
</body>
</html>
`;

writeFileSync(outPath, html, 'utf8');
console.log(`\n✅ Generated graphical report at ${path.relative(ROOT_DIR, outPath)}`);
