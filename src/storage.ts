import type { BotId, SavedStats } from './types';

const STORAGE_KEY = 'weird_guy_boxing_save_v1';

const DEFAULT_SAVE: SavedStats = {
  muted: false,
  arcadeClears: 0,
  unlockedBots: ['robo-boxer', 'kangaroo-bot'],
  championshipBelts: [],
  bestCircuitSec: null,
  totalHeadPops: 0,
  versusMatches: 0,
};

export function loadStats(): SavedStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, unlockedBots: [...DEFAULT_SAVE.unlockedBots], championshipBelts: [] };
    const parsed = JSON.parse(raw) as Partial<SavedStats>;
    return {
      muted: Boolean(parsed.muted),
      arcadeClears: typeof parsed.arcadeClears === 'number' ? parsed.arcadeClears : 0,
      unlockedBots: Array.isArray(parsed.unlockedBots)
        ? Array.from(new Set(['robo-boxer', 'kangaroo-bot', ...parsed.unlockedBots])) as BotId[]
        : ['robo-boxer', 'kangaroo-bot'],
      championshipBelts: Array.isArray(parsed.championshipBelts) ? (parsed.championshipBelts as BotId[]) : [],
      bestCircuitSec: typeof parsed.bestCircuitSec === 'number' ? parsed.bestCircuitSec : null,
      totalHeadPops: typeof parsed.totalHeadPops === 'number' ? parsed.totalHeadPops : 0,
      versusMatches: typeof parsed.versusMatches === 'number' ? parsed.versusMatches : 0,
    };
  } catch {
    return { ...DEFAULT_SAVE, unlockedBots: [...DEFAULT_SAVE.unlockedBots], championshipBelts: [] };
  }
}

export function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function unlockBot(stats: SavedStats, id: BotId): SavedStats {
  if (stats.unlockedBots.includes(id)) return stats;
  const next: SavedStats = {
    ...stats,
    unlockedBots: [...stats.unlockedBots, id],
  };
  saveStats(next);
  return next;
}

export function recordCircuitWin(stats: SavedStats, starterId: BotId, totalSec: number): SavedStats {
  const belts = stats.championshipBelts.includes(starterId)
    ? stats.championshipBelts
    : [...stats.championshipBelts, starterId];
  const unlocked = Array.from(
    new Set<BotId>([
      ...stats.unlockedBots,
      'robo-boxer',
      'kangaroo-bot',
      'toast-o-tron',
      'plunger-pal',
      'sponge-slinger',
      'blender-bruiser',
      'claw-cruncher',
      'magnet-head',
      'pressure-king',
    ]),
  );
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
