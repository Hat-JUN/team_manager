import { GameState } from '@/types/game';

const STORAGE_KEY = 'valoria_esports_manager_save_v1';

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
    return parsed;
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
  return parsed;
}
