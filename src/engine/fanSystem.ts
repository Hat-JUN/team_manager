import { Club, ClubTier } from '@/types/game';

export interface FanRankInfo {
  label: string;
  tierIndex: number;
  cls: string;
  /** 他クラブからの移籍・引き抜き時の要求年俸倍率への割引係数 */
  poachMultFactor: number;
  /** プレイオフ・国際大会でのファン声援バフ */
  cheerBonus: number;
}

export function getFanPopularityCap(tier: ClubTier): number {
  if (tier === 3) return 250;
  if (tier === 2) return 550;
  return 999;
}

export function clampFanPopularity(club: Pick<Club, 'tier'>, value: number): number {
  return Math.max(0, Math.min(getFanPopularityCap(club.tier), Math.round(value)));
}

export function getFanRankInfo(pop: number): FanRankInfo {
  if (pop >= 800) {
    return {
      label: '世界的人気',
      tierIndex: 4,
      cls: 'bg-amber-500/20 text-amber-300 border-amber-400/60',
      poachMultFactor: 0.85,
      cheerBonus: 4,
    };
  }
  if (pop >= 500) {
    return {
      label: '強豪ブランド',
      tierIndex: 3,
      cls: 'bg-purple-500/20 text-purple-300 border-purple-400/60',
      poachMultFactor: 0.9,
      cheerBonus: 3,
    };
  }
  if (pop >= 250) {
    return {
      label: '国内人気',
      tierIndex: 2,
      cls: 'bg-sky-500/20 text-sky-300 border-sky-400/60',
      poachMultFactor: 0.95,
      cheerBonus: 2,
    };
  }
  if (pop >= 100) {
    return {
      label: '地域注目',
      tierIndex: 1,
      cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60',
      poachMultFactor: 1.0,
      cheerBonus: 1,
    };
  }
  return {
    label: '無名',
    tierIndex: 0,
    cls: 'bg-slate-800 text-slate-400 border-slate-700',
    poachMultFactor: 1.0,
    cheerBonus: 0,
  };
}
