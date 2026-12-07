import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { Club, GameState, RegionId, ScheduledMatch, SeriesFormat } from '@/types/game';

function getSortedClubs(clubs: Club[]): Club[] {
  return [...clubs].sort((a, b) => {
    if (b.splitWins !== a.splitWins) return b.splitWins - a.splitWins;
    if (b.splitGameDiff !== a.splitGameDiff) return b.splitGameDiff - a.splitGameDiff;
    return b.clubPrestige - a.clubPrestige;
  });
}

function makePoMatch(
  week: number,
  competitionName: string,
  homeClubId: string,
  awayClubId: string,
  format: SeriesFormat,
  isHardFearless: boolean
): ScheduledMatch {
  return {
    id: `po_${week}_${homeClubId}_${awayClubId}_${Math.random().toString(36).slice(2, 6)}`,
    week,
    competitionName,
    homeClubId,
    awayClubId,
    format,
    isHardFearless,
    isCompleted: false,
  };
}

function simPoMatch(
  match: ScheduledMatch,
  clubsMap: Record<string, Club>,
  state: GameState
): ScheduledMatch {
  if (match.isCompleted) return match;
  const home = clubsMap[match.homeClubId];
  const away = clubsMap[match.awayClubId];
  if (!home || !away) return match;
  const res = simulateSeries({
    homeClub: home,
    awayClub: away,
    players: state.players,
    format: match.format,
    isHardFearless: match.isHardFearless,
    isPlayoffOrInternational: true,
  });
  const winnerClub = { ...clubsMap[res.winnerClubId] };
  winnerClub.fanPopularity = Math.min(999, winnerClub.fanPopularity + 4);
  clubsMap[winnerClub.id] = winnerClub;
  return {
    ...match,
    isCompleted: true,
    winnerClubId: res.winnerClubId,
    homeScore: res.homeScore,
    awayScore: res.awayScore,
  };
}

function loserOf(m: ScheduledMatch): string {
  return m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId;
}

export type Tier1PlayoffArchetype =
  | 'VCL_S1_STEPLADDER_6'
  | 'DE_6'
  | 'DE_4'
  | 'SE_6'
  | 'SE_4'
  | 'KOTH_3'
  | 'STEPLADDER_5'
  | 'STEPLADDER_8'
  | 'ASL_DE_8'
  | 'ASL_HYBRID_10';

export function getTier1PlayoffArchetype(regionId: RegionId, splitNum: 1 | 2 | 3): Tier1PlayoffArchetype {
  switch (regionId) {
    case 'VCL':
      return splitNum === 1 ? 'VCL_S1_STEPLADDER_6' : 'DE_6';
    case 'ASL':
      return splitNum === 1 ? 'ASL_DE_8' : 'ASL_HYBRID_10';
    case 'FPL':
      return splitNum === 1 ? 'SE_6' : splitNum === 2 ? 'DE_6' : 'STEPLADDER_8';
    case 'ECL':
      return splitNum === 3 ? 'DE_6' : 'DE_4';
    case 'UPG':
      return splitNum === 1 ? 'SE_6' : 'DE_6';
    case 'NEC':
      return splitNum === 1 ? 'DE_4' : 'DE_6';
    case 'HGL':
      return 'STEPLADDER_5';
    case 'KCL':
      return 'DE_4';
    case 'SBL':
      return 'SE_4';
    case 'ZPL':
      return 'KOTH_3';
    case 'MBL':
      return 'DE_6';
    case 'RPL':
      return 'SE_6';
  }
}

export interface Tier1PlayoffResult {
  handled: boolean;
  finished: boolean;
  nextState?: GameState;
  schedule: ScheduledMatch[];
}

/**
 * Tier 1 固有プレイオフの進行処理
 */
export function advanceTier1Playoff(
  state: GameState,
  splitNum: 1 | 2 | 3,
  nextClubs: Record<string, Club>,
  initialSchedule: ScheduledMatch[],
  logs: GameState['newsLog'],
  simulateOtherLeagues: () => void
): Tier1PlayoffResult {
  const pClub = nextClubs[state.playerClubId];
  if (pClub.tier !== 1) {
    return { handled: false, finished: false, schedule: initialSchedule };
  }

  const archetype = getTier1PlayoffArchetype(pClub.regionId, splitNum);
  if (archetype === 'SE_4') {
    return { handled: false, finished: false, schedule: initialSchedule };
  }

  const region = REGIONS[pClub.regionId];
  const hf = region.isAlwaysHardFearless;
  const prefix = `${region.name} Split ${splitNum} プレイオフ`;
  const isPo = (m: ScheduledMatch) => m.competitionName.includes(`Split ${splitNum} プレイオフ`);
  let nextSchedule = [...initialSchedule];
  const nextTotalTurns = (state.totalTurns ?? state.currentWeek) + 1;

  // 1. プレイヤーの未消化プレイオフ試合があれば次ターンへ
  const playerRemaining = nextSchedule.filter(
    (m) => !m.isCompleted && isPo(m) && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
  );
  if (playerRemaining.length > 0) {
    const nextW = Math.min(...playerRemaining.map((m) => m.week));
    return {
      handled: true,
      finished: false,
      schedule: nextSchedule,
      nextState: {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      },
    };
  }

  // AI側の未消化試合を完了
  nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPo(m) ? simPoMatch(m, nextClubs, state) : m));

  const sameTier = Object.values(nextClubs).filter((c) => c.regionId === pClub.regionId && c.tier === 1);
  const findPo = (tag: string) => nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ ${tag}`));
  const hasPlayer = (matches: ScheduledMatch[]) =>
    matches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id);

  const pushAndReturnOrSim = (newMatches: ScheduledMatch[], week: number, titleMsg?: string): Tier1PlayoffResult | null => {
    nextSchedule.push(...newMatches);
    if (hasPlayer(newMatches)) {
      if (titleMsg) {
        logs.unshift({ week, year: state.year, message: titleMsg, type: 'AWARD' });
      }
      return {
        handled: true,
        finished: false,
        schedule: nextSchedule,
        nextState: {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          currentWeek: week,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        },
      };
    }
    nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPo(m) ? simPoMatch(m, nextClubs, state) : m));
    return null;
  };

  // ==========================================================================
  // VCL Split 1: 6チーム変則ステップラダー
  // ==========================================================================
  if (archetype === 'VCL_S1_STEPLADDER_6') {
    if (!findPo('シード決定戦')) {
      simulateOtherLeagues();
      const mid = Math.ceil(sameTier.length / 2);
      const grpA = getSortedClubs(sameTier.slice(0, mid));
      const grpB = getSortedClubs(sameTier.slice(mid));
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} シード決定戦 (Bo5)`, grpA[0].id, grpB[0].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} R1-A (Bo5)`, grpA[1].id, grpB[2].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} R1-B (Bo5)`, grpB[1].id, grpA[2].id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ${region.name} Split 1 プレイオフ（6チーム・変則ステップラダー）へ進出！`
      );
      if (res) return res;
    }
    const seed = findPo('シード決定戦');
    const r1a = findPo('R1-A');
    const r1b = findPo('R1-B');
    if (r1a?.winnerClubId && r1b?.winnerClubId && !findPo('R2')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} R2 (Bo5)`, r1a.winnerClubId, r1b.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const r2 = findPo('R2');
    if (seed?.winnerClubId && r2?.winnerClubId && !findPo('準決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 準決勝 (Bo5)`, loserOf(seed), r2.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const sf = findPo('準決勝');
    if (seed?.winnerClubId && sf?.winnerClubId && !findPo('決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 決勝 (Bo5)`, seed.winnerClubId, sf.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  // ==========================================================================
  // 6チーム・ダブルエリミネーション (VCL S2/3, FPL S2, UPG S2/3, NEC S2/3, MBL, ECL S3)
  // ==========================================================================
  if (archetype === 'DE_6') {
    if (!findPo('R1-A')) {
      simulateOtherLeagues();
      const sorted = pClub.regionId === 'ECL' && splitNum === 3
        ? [...sameTier].sort((a, b) => b.championshipPoints - a.championshipPoints)
        : getSortedClubs(sameTier);
      const q6 = sorted.slice(0, 6);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} R1-A (Bo5)`, q6[2].id, q6[5].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} R1-B (Bo5)`, q6[3].id, q6[4].id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ${region.name} Split ${splitNum} プレイオフ（6チーム・ダブルエリミ）へ進出！`
      );
      if (res) return res;
    }
    const r1a = findPo('R1-A');
    const r1b = findPo('R1-B');
    if (r1a?.winnerClubId && r1b?.winnerClubId && !findPo('勝者側SF1')) {
      const sorted = pClub.regionId === 'ECL' && splitNum === 3
        ? [...sameTier].sort((a, b) => b.championshipPoints - a.championshipPoints)
        : getSortedClubs(sameTier);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側SF1 (Bo5)`, sorted[0].id, r1b.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 勝者側SF2 (Bo5)`, sorted[1].id, r1a.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const sf1 = findPo('勝者側SF1');
    const sf2 = findPo('勝者側SF2');
    if (r1a?.winnerClubId && r1b?.winnerClubId && sf1?.winnerClubId && sf2?.winnerClubId && !findPo('敗者側R1-A')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 敗者側R1-A (Bo5)`, loserOf(r1a), loserOf(sf1), 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側R1-B (Bo5)`, loserOf(r1b), loserOf(sf2), 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 勝者側決勝 (Bo5)`, sf1.winnerClubId, sf2.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const lbA = findPo('敗者側R1-A');
    const lbB = findPo('敗者側R1-B');
    if (lbA?.winnerClubId && lbB?.winnerClubId && !findPo('敗者側R2')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側R2 (Bo5)`, lbA.winnerClubId, lbB.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const ubF = findPo('勝者側決勝');
    const lb2 = findPo('敗者側R2');
    if (ubF?.winnerClubId && lb2?.winnerClubId && !findPo('敗者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側決勝 (Bo5)`, loserOf(ubF), lb2.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const lbF = findPo('敗者側決勝');
    if (ubF?.winnerClubId && lbF?.winnerClubId && !findPo('グランドファイナル')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} グランドファイナル (Bo5)`, ubF.winnerClubId, lbF.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  // ==========================================================================
  // 4チーム・ダブルエリミネーション (NEC S1, KCL, ECL S1/2)
  // ==========================================================================
  if (archetype === 'DE_4') {
    if (!findPo('勝者側R1-A')) {
      simulateOtherLeagues();
      const sorted = getSortedClubs(sameTier);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側R1-A (Bo5)`, sorted[0].id, sorted[3].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 勝者側R1-B (Bo5)`, sorted[1].id, sorted[2].id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ${region.name} Split ${splitNum} プレイオフ（4チーム・ダブルエリミ）へ進出！`
      );
      if (res) return res;
    }
    const ubA = findPo('勝者側R1-A');
    const ubB = findPo('勝者側R1-B');
    if (ubA?.winnerClubId && ubB?.winnerClubId && !findPo('勝者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側決勝 (Bo5)`, ubA.winnerClubId, ubB.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側R1 (Bo5)`, loserOf(ubA), loserOf(ubB), 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const ubF = findPo('勝者側決勝');
    const lb1 = findPo('敗者側R1');
    if (ubF?.winnerClubId && lb1?.winnerClubId && !findPo('敗者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側決勝 (Bo5)`, loserOf(ubF), lb1.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const lbF = findPo('敗者側決勝');
    if (ubF?.winnerClubId && lbF?.winnerClubId && !findPo('グランドファイナル')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} グランドファイナル (Bo5)`, ubF.winnerClubId, lbF.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  // ==========================================================================
  // 6チーム・シングルエリミネーション (FPL S1, RPL, UPG S1 クロスオーバー)
  // ==========================================================================
  if (archetype === 'SE_6') {
    if (!findPo('準々決勝 QF1')) {
      simulateOtherLeagues();
      let s1: Club, s2: Club, qf1A: Club, qf1B: Club, qf2A: Club, qf2B: Club;
      if (pClub.regionId === 'UPG' && splitNum === 1) {
        const mid = Math.ceil(sameTier.length / 2);
        const north = getSortedClubs(sameTier.slice(0, mid));
        const south = getSortedClubs(sameTier.slice(mid));
        s1 = north[0]; s2 = south[0];
        qf1A = north[1]; qf1B = south[2];
        qf2A = south[1]; qf2B = north[2];
      } else {
        const sorted = getSortedClubs(sameTier);
        [s1, s2, qf1A, qf2A, qf2B, qf1B] = sorted;
      }
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 準々決勝 QF1 (Bo5)`, qf1A.id, qf1B.id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 準々決勝 QF2 (Bo5)`, qf2A.id, qf2B.id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ${region.name} Split ${splitNum} プレイオフ（6チーム・シングルエリミ）へ進出！`
      );
      if (res) return res;
    }
    const qf1 = findPo('準々決勝 QF1');
    const qf2 = findPo('準々決勝 QF2');
    if (qf1?.winnerClubId && qf2?.winnerClubId && !findPo('準決勝 SF1')) {
      const sorted = getSortedClubs(sameTier);
      const upgHalf = Math.ceil(sameTier.length / 2);
      const seed1 = pClub.regionId === 'UPG' && splitNum === 1 ? getSortedClubs(sameTier.slice(0, upgHalf))[0] : sorted[0];
      const seed2 = pClub.regionId === 'UPG' && splitNum === 1 ? getSortedClubs(sameTier.slice(upgHalf))[0] : sorted[1];
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 準決勝 SF1 (Bo5)`, seed1.id, qf2.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 準決勝 SF2 (Bo5)`, seed2.id, qf1.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const sf1 = findPo('準決勝 SF1');
    const sf2 = findPo('準決勝 SF2');
    if (sf1?.winnerClubId && sf2?.winnerClubId && !findPo('決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 決勝 (Bo5)`, sf1.winnerClubId, sf2.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  // ==========================================================================
  // ステップラダー系 (ZPL 3T KOTH / HGL 5T / FPL S3 8T)
  // ==========================================================================
  if (archetype === 'KOTH_3' || archetype === 'STEPLADDER_5' || archetype === 'STEPLADDER_8') {
    const sorted =
      archetype === 'STEPLADDER_8'
        ? [...sameTier].sort((a, b) => b.championshipPoints - a.championshipPoints)
        : getSortedClubs(sameTier);
    const totalTeams = archetype === 'KOTH_3' ? 3 : archetype === 'STEPLADDER_5' ? 5 : 8;
    const stepsNeeded = totalTeams - 1;

    if (!findPo('ステップ1')) {
      simulateOtherLeagues();
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [makePoMatch(nextW, `${prefix} ステップ1 (${totalTeams - 1}位 vs ${totalTeams}位) (Bo5)`, sorted[totalTeams - 2].id, sorted[totalTeams - 1].id, 'Bo5', hf)],
        nextW,
        `🏆 ${pClub.name} が ${region.name} Split ${splitNum} プレイオフ（${totalTeams}チーム・ステップラダー）へ進出！`
      );
      if (res) return res;
    }

    for (let s = 2; s <= stepsNeeded; s++) {
      const prev = findPo(`ステップ${s - 1}`);
      const cur = findPo(`ステップ${s}`);
      if (prev?.winnerClubId && !cur) {
        const defenderSeed = totalTeams - s; // 1-indexed rank: e.g. s=2 -> totalTeams-2 -> index totalTeams-1-s
        const defender = sorted[defenderSeed - 1];
        const nextW = state.currentWeek + 1;
        const label = s === stepsNeeded ? `ステップ${s} 決勝 (1位 vs 勝者)` : `ステップ${s} (${defenderSeed}位 vs 勝者)`;
        const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} ${label} (Bo5)`, defender.id, prev.winnerClubId, 'Bo5', hf)], nextW);
        if (res) return res;
      }
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  // ==========================================================================
  // ASL Split 1 (8チームDE) & Split 2/3 (10チームハイブリッド)
  // ==========================================================================
  if (archetype === 'ASL_DE_8') {
    if (!findPo('勝者側1回戦-A')) {
      simulateOtherLeagues();
      const mid = Math.ceil(sameTier.length / 2);
      const grpA = getSortedClubs(sameTier.slice(0, mid));
      const grpB = getSortedClubs(sameTier.slice(mid));
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側1回戦-A (Bo5)`, grpA[0].id, grpB[1].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 勝者側1回戦-B (Bo5)`, grpB[0].id, grpA[1].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側1回戦-A (Bo5)`, grpA[2].id, grpB[3].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側1回戦-B (Bo5)`, grpB[2].id, grpA[3].id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ASL Split 1 プレイオフ（8チーム・変則DE）へ進出！`
      );
      if (res) return res;
    }
    const ub1a = findPo('勝者側1回戦-A');
    const ub1b = findPo('勝者側1回戦-B');
    const lb1a = findPo('敗者側1回戦-A');
    const lb1b = findPo('敗者側1回戦-B');
    if (ub1a?.winnerClubId && ub1b?.winnerClubId && lb1a?.winnerClubId && lb1b?.winnerClubId && !findPo('勝者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側決勝 (Bo5)`, ub1a.winnerClubId, ub1b.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側2回戦-A (Bo5)`, loserOf(ub1a), lb1b.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側2回戦-B (Bo5)`, loserOf(ub1b), lb1a.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const lb2a = findPo('敗者側2回戦-A');
    const lb2b = findPo('敗者側2回戦-B');
    if (lb2a?.winnerClubId && lb2b?.winnerClubId && !findPo('敗者側準決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側準決勝 (Bo5)`, lb2a.winnerClubId, lb2b.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const ubF = findPo('勝者側決勝');
    const lbSf = findPo('敗者側準決勝');
    if (ubF?.winnerClubId && lbSf?.winnerClubId && !findPo('敗者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側決勝 (Bo5)`, loserOf(ubF), lbSf.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const lbF = findPo('敗者側決勝');
    if (ubF?.winnerClubId && lbF?.winnerClubId && !findPo('グランドファイナル')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} グランドファイナル (Bo5)`, ubF.winnerClubId, lbF.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  if (archetype === 'ASL_HYBRID_10') {
    if (!findPo('1回戦-A')) {
      simulateOtherLeagues();
      const sorted = getSortedClubs(sameTier);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 1回戦-A (Bo5)`, sorted[6].id, sorted[9].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 1回戦-B (Bo5)`, sorted[7].id, sorted[8].id, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 1回戦-C (Bo5)`, sorted[4].id, sorted[5].id, 'Bo5', hf),
        ],
        nextW,
        `🏆 ${pClub.name} が ASL Split ${splitNum} ハイブリッドプレイオフ（10チーム）へ進出！`
      );
      if (res) return res;
    }
    const r1a = findPo('1回戦-A');
    const r1b = findPo('1回戦-B');
    const r1c = findPo('1回戦-C');
    if (r1a?.winnerClubId && r1b?.winnerClubId && r1c?.winnerClubId && !findPo('ベスト4決定戦-A')) {
      const sorted = getSortedClubs(sameTier);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} ベスト4決定戦-A (Bo5)`, sorted[2].id, r1b.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} ベスト4決定戦-B (Bo5)`, sorted[3].id, r1a.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const qfA = findPo('ベスト4決定戦-A');
    const qfB = findPo('ベスト4決定戦-B');
    if (qfA?.winnerClubId && qfB?.winnerClubId && !findPo('勝者側R1-A')) {
      const sorted = getSortedClubs(sameTier);
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側R1-A (Bo5)`, sorted[0].id, qfB.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 勝者側R1-B (Bo5)`, sorted[1].id, qfA.winnerClubId, 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const ubA = findPo('勝者側R1-A');
    const ubB = findPo('勝者側R1-B');
    if (ubA?.winnerClubId && ubB?.winnerClubId && !findPo('勝者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim(
        [
          makePoMatch(nextW, `${prefix} 勝者側決勝 (Bo5)`, ubA.winnerClubId, ubB.winnerClubId, 'Bo5', hf),
          makePoMatch(nextW, `${prefix} 敗者側R1 (Bo5)`, loserOf(ubA), loserOf(ubB), 'Bo5', hf),
        ],
        nextW
      );
      if (res) return res;
    }
    const ubF = findPo('勝者側決勝');
    const lb1 = findPo('敗者側R1');
    if (ubF?.winnerClubId && lb1?.winnerClubId && !findPo('敗者側決勝')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} 敗者側決勝 (Bo5)`, loserOf(ubF), lb1.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    const lbF = findPo('敗者側決勝');
    if (ubF?.winnerClubId && lbF?.winnerClubId && !findPo('グランドファイナル')) {
      const nextW = state.currentWeek + 1;
      const res = pushAndReturnOrSim([makePoMatch(nextW, `${prefix} グランドファイナル (Bo5)`, ubF.winnerClubId, lbF.winnerClubId, 'Bo5', hf)], nextW);
      if (res) return res;
    }
    return { handled: true, finished: true, schedule: nextSchedule };
  }

  return { handled: false, finished: false, schedule: nextSchedule };
}
