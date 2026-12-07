import { Club, GameState, Player } from '@/types/game';

const STORAGE_KEY = 'valoria_esports_manager_save_v1';

function normalizeGameState(state: GameState): GameState {
  const players: Record<string, Player> = {};
  for (const [id, p] of Object.entries(state.players ?? {})) {
    if (!p || !p.id || !p.name || !p.stats) continue;
    players[id] = {
      ...p,
      salaryPerYear: Number.isFinite(p.salaryPerYear) ? p.salaryPerYear : 0,
      contractYearsLeft: Number.isFinite(p.contractYearsLeft) ? p.contractYearsLeft : 1,
      traits: {
        goldTraits: Array.isArray(p.traits?.goldTraits) ? p.traits.goldTraits : [],
        blueTraits: Array.isArray(p.traits?.blueTraits) ? p.traits.blueTraits : [],
        redTraits: Array.isArray(p.traits?.redTraits) ? p.traits.redTraits : [],
      },
      masteries: p.masteries ?? {},
    };
  }
  const clubs: Record<string, Club> = {};
  for (const [id, c] of Object.entries(state.clubs ?? {})) {
    if (!c) continue;
    clubs[id] = {
      ...c,
      funds: Number.isFinite(c.funds) ? c.funds : 0,
      fanPopularity: Number.isFinite(c.fanPopularity) ? c.fanPopularity : 50,
      subIds: Array.isArray(c.subIds) ? c.subIds.filter((pid) => Boolean(players[pid])) : [],
      staffIds: Array.isArray(c.staffIds) ? c.staffIds : [],
      sponsors: Array.isArray(c.sponsors)
        ? c.sponsors.map((sp) => ({
            ...sp,
            successReward: Number.isFinite(sp.successReward) ? sp.successReward : 0,
          }))
        : [],
    };
  }
  return {
    ...state,
    players,
    clubs,
    inventory: state.inventory ?? {},
    shopPurchasesThisYear: state.shopPurchasesThisYear ?? {},
  };
}

export function saveGameToLocalStorage(state: GameState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Failed to save game state:', e);
  }
}

export function loadGameFromLocalStorage(): GameState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (parsed.version !== '2.0.0') return null;
    return normalizeGameState(parsed);
  } catch (e) {
    console.error('Failed to load game state:', e);
    return null;
  }
}

export function clearSavedGame(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

export function exportGameStateJson(state: GameState): string {
  return JSON.stringify(state, null, 2);
}

export function importGameStateJson(jsonStr: string): GameState {
  const parsed = JSON.parse(jsonStr) as GameState;
  if (!parsed || !parsed.playerClubId || !parsed.clubs || !parsed.players) {
    throw new Error('無効なセーブデータJSON形式です。');
  }
  return normalizeGameState(parsed);
}
