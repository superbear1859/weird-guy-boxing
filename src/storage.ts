import { ALL_BOT_IDS } from './roster';
import type { BotId, SavedStats } from './types';

const STORAGE_KEY = 'weird_guy_boxing_save_v1';
const MAX_BOUT_INDEX = ALL_BOT_IDS.length - 2;

const DEFAULT_SAVE: SavedStats = {
  muted: false,
  arcadeClears: 0,
  unlockedBots: ['robo-boxer', 'kangaroo-bot'],
  championshipBelts: [],
  bestCircuitSec: null,
  totalHeadPops: 0,
  versusMatches: 0,
  defeatedBouts: [],
  activeBoutIndex: 0,
};

export function getMaxUnlockedBoutIndex(
  defeatedBouts: number[],
  totalBouts = ALL_BOT_IDS.length - 1,
): number {
  const cleared = new Set(defeatedBouts);
  let maxIdx = 0;
  while (maxIdx < totalBouts - 1 && cleared.has(maxIdx)) {
    maxIdx += 1;
  }
  return maxIdx;
}

export function loadStats(): SavedStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SAVE,
        unlockedBots: [...DEFAULT_SAVE.unlockedBots],
        championshipBelts: [],
        defeatedBouts: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<SavedStats>;
    const defeatedBouts = Array.isArray(parsed.defeatedBouts)
      ? Array.from(
          new Set(
            parsed.defeatedBouts.filter(
              (n): n is number => typeof n === 'number' && n >= 0 && n <= MAX_BOUT_INDEX,
            ),
          ),
        ).sort((a, b) => a - b)
      : [];
    const maxUnlocked = getMaxUnlockedBoutIndex(defeatedBouts);
    const activeBoutIndex =
      typeof parsed.activeBoutIndex === 'number'
        ? Math.max(0, Math.min(maxUnlocked, parsed.activeBoutIndex))
        : 0;
    return {
      muted: Boolean(parsed.muted),
      arcadeClears: typeof parsed.arcadeClears === 'number' ? parsed.arcadeClears : 0,
      unlockedBots: Array.isArray(parsed.unlockedBots)
        ? (Array.from(new Set(['robo-boxer', 'kangaroo-bot', ...parsed.unlockedBots])) as BotId[])
        : ['robo-boxer', 'kangaroo-bot'],
      championshipBelts: Array.isArray(parsed.championshipBelts)
        ? (parsed.championshipBelts as BotId[])
        : [],
      bestCircuitSec: typeof parsed.bestCircuitSec === 'number' ? parsed.bestCircuitSec : null,
      totalHeadPops: typeof parsed.totalHeadPops === 'number' ? parsed.totalHeadPops : 0,
      versusMatches: typeof parsed.versusMatches === 'number' ? parsed.versusMatches : 0,
      defeatedBouts,
      activeBoutIndex,
    };
  } catch {
    return {
      ...DEFAULT_SAVE,
      unlockedBots: [...DEFAULT_SAVE.unlockedBots],
      championshipBelts: [],
      defeatedBouts: [],
    };
  }
}

export function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function unlockBots(stats: SavedStats, ids: BotId[]): SavedStats {
  const toAdd = ids.filter(
    (id, idx) => ids.indexOf(id) === idx && !stats.unlockedBots.includes(id),
  );
  if (toAdd.length === 0) return stats;
  const next: SavedStats = {
    ...stats,
    unlockedBots: [...stats.unlockedBots, ...toAdd],
  };
  saveStats(next);
  return next;
}

export function unlockBot(stats: SavedStats, id: BotId): SavedStats {
  return unlockBots(stats, [id]);
}

export function recordBoutCleared(
  stats: SavedStats,
  boutIndex: number,
  totalBouts: number,
): SavedStats {
  const defeated = stats.defeatedBouts.includes(boutIndex)
    ? stats.defeatedBouts
    : [...stats.defeatedBouts, boutIndex].sort((a, b) => a - b);
  const nextBout = getMaxUnlockedBoutIndex(defeated, totalBouts);
  const next: SavedStats = {
    ...stats,
    defeatedBouts: defeated,
    activeBoutIndex: nextBout,
  };
  saveStats(next);
  return next;
}

export function setActiveBout(stats: SavedStats, boutIndex: number): SavedStats {
  const maxUnlocked = getMaxUnlockedBoutIndex(stats.defeatedBouts);
  const clamped = Math.max(0, Math.min(maxUnlocked, boutIndex));
  if (stats.activeBoutIndex === clamped) return stats;
  const next: SavedStats = {
    ...stats,
    activeBoutIndex: clamped,
  };
  saveStats(next);
  return next;
}

export function resetCircuitSave(stats: SavedStats): SavedStats {
  const next: SavedStats = {
    ...stats,
    defeatedBouts: [],
    activeBoutIndex: 0,
  };
  saveStats(next);
  return next;
}

export function resetCharactersSave(stats: SavedStats): SavedStats {
  const next: SavedStats = {
    ...stats,
    unlockedBots: ['robo-boxer', 'kangaroo-bot'],
    defeatedBouts: [],
    activeBoutIndex: 0,
  };
  saveStats(next);
  return next;
}

export function recordCircuitWin(stats: SavedStats, starterId: BotId, totalSec: number): SavedStats {
  const belts = stats.championshipBelts.includes(starterId)
    ? stats.championshipBelts
    : [...stats.championshipBelts, starterId];
  const unlocked = Array.from(new Set<BotId>([...stats.unlockedBots, ...ALL_BOT_IDS]));
  const best = stats.bestCircuitSec === null ? totalSec : Math.min(stats.bestCircuitSec, totalSec);
  const next: SavedStats = {
    ...stats,
    arcadeClears: stats.arcadeClears + 1,
    championshipBelts: belts,
    unlockedBots: unlocked,
    bestCircuitSec: Math.round(best),
  };
  saveStats(next);
  return next;
}
