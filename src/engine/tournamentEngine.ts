import { generatePatchMeta } from '@/data/champions';
import { getHostRegionForTournament, getTravelDistanceTier, REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { clampFanPopularity } from '@/engine/fanSystem';
import { advanceTier1Playoff } from '@/engine/playoffEngine';
import { calcOverall, createAcademyRosterForClub, generatePlayer, generateSplitMatchesForLeague } from '@/engine/worldGenerator';
import {
  ActiveInternationalTournament,
  Club,
  ExpeditionState,
  GameState,
  InternationalStandingEntry,
  ItemId,
  RegionId,
  Role,
  ScheduledMatch,
  SeasonPhase,
  SeriesFormat,
  TournamentRecord,
} from '@/types/game';

type NationsUnionId = 'UNION_1' | 'UNION_2' | 'UNION_3' | 'UNION_4' | 'UNION_5' | 'UNION_6';

const UNION_LABELS: Record<NationsUnionId, string> = {
  UNION_1: 'VCL+HGL連合',
  UNION_2: 'ASL+KCL連合',
  UNION_3: 'FPL+SBL連合',
  UNION_4: 'ECL+ZPL連合',
  UNION_5: 'UPG+MBL連合',
  UNION_6: 'NEC+RPL連合',
};

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

/**
 * 試合が現在のフェーズに属するかを判定する（別フェーズの同じターン番号との混同防止）
 */
export function isMatchInPhase(match: ScheduledMatch, phase: SeasonPhase): boolean {
  const name = match.competitionName;
  switch (phase) {
    case 'KICKOFF':
      return name.includes('キックオフ');
    case 'BLOCK_CUP':
      return name.includes('ブロック杯');
    case 'SPLIT_1':
      return (
        !name.includes('キックオフ') &&
        !name.includes('ブロック杯') &&
        !name.includes('Spring Clash') &&
        !name.includes('MSI') &&
        !name.includes('Worlds') &&
        !name.includes('シーズンファイナル') &&
        !name.includes('昇格入れ替え戦') &&
        name.includes('Split 1')
      );
    case 'SPLIT_2':
      return (
        !name.includes('Spring Clash') &&
        !name.includes('MSI') &&
        !name.includes('Worlds') &&
        !name.includes('シーズンファイナル') &&
        !name.includes('昇格入れ替え戦') &&
        name.includes('Split 2')
      );
    case 'SPLIT_3':
      return (
        !name.includes('Spring Clash') &&
        !name.includes('MSI') &&
        !name.includes('Worlds') &&
        !name.includes('シーズンファイナル') &&
        !name.includes('昇格入れ替え戦') &&
        name.includes('Split 3')
      );
    case 'SPRING_CLASH':
      return name.includes('Spring Clash');
    case 'MSI':
      return name.includes('MSI') || name.includes('Tier 2 Cup');
    case 'PROMOTION':
      return (
        name.includes('シーズンファイナル') ||
        name.includes('昇格入れ替え戦') ||
        name.includes('プロモーション')
      );
    case 'NATIONS_FESTIVAL':
      return name.includes('Nations Festival');
    case 'WORLDS':
      return name.includes('Worlds');
    default:
      return false;
  }
}

function getSortedClubs(clubs: Club[]): Club[] {
  return [...clubs].sort((a, b) => {
    if (b.splitWins !== a.splitWins) return b.splitWins - a.splitWins;
    if (b.splitGameDiff !== a.splitGameDiff) return b.splitGameDiff - a.splitGameDiff;
    return b.clubPrestige - a.clubPrestige;
  });
}

/**
 * プレイヤー所属リーグ以外の全リージョン・全Tierの勝敗数をクラブ格に応じて自動シミュレート
 */
function simulateOtherLeaguesSplit(
  clubsMap: Record<string, Club>,
  playerRegionId: RegionId,
  playerTier: number,
  gamesPerTeam: number
): void {
  const all = Object.values(clubsMap);
  const grouped = new Map<string, Club[]>();
  for (const c of all) {
    if (c.regionId === playerRegionId && c.tier === playerTier) continue;
    const key = `${c.regionId}:${c.tier}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(c);
  }

  for (const list of grouped.values()) {
    const avgPrestige = list.reduce((s, c) => s + c.clubPrestige, 0) / Math.max(1, list.length);
    for (const c of list) {
      const diff = (c.clubPrestige - avgPrestige) / 40;
      const winRate = Math.max(0.15, Math.min(0.88, 0.5 + diff + (Math.random() - 0.5) * 0.25));
      const wins = Math.round(gamesPerTeam * winRate);
      const losses = Math.max(0, gamesPerTeam - wins);
      clubsMap[c.id] = {
        ...c,
        splitWins: wins,
        splitLosses: losses,
        splitGameDiff: (wins - losses) * 2,
      };
    }
  }
}

function makeMatch(
  week: number,
  competitionName: string,
  homeClubId: string,
  awayClubId: string,
  format: SeriesFormat,
  isHardFearless: boolean,
  isBlindPickGame7 = false
): ScheduledMatch {
  return {
    id: `trn_${week}_${homeClubId}_${awayClubId}_${Math.random().toString(36).slice(2, 6)}`,
    week,
    competitionName,
    homeClubId,
    awayClubId,
    format,
    isHardFearless,
    isBlindPickGame7,
    isCompleted: false,
  };
}

/**
 * AIのみで簡易トーナメントをシミュレートし、優勝・準優勝・ベスト8を返す
 */
function simulateBackgroundTournament(
  name: string,
  year: number,
  participants: Club[],
  state: GameState,
  isHardFearless: boolean,
  isBlindPickGame7 = false
): TournamentRecord {
  let round = [...participants].sort((a, b) => b.clubPrestige - a.clubPrestige);
  const top8ClubIds = round.slice(0, 8).map((c) => c.id);

  let runnerUp = round[1] ?? round[0];
  while (round.length > 1) {
    const nextRound: Club[] = [];
    for (let i = 0; i < round.length; i += 2) {
      const home = round[i];
      const away = round[i + 1];
      if (!away) {
        nextRound.push(home);
        continue;
      }
      const isFinal = round.length === 2;
      const res = simulateSeries({
        homeClub: home,
        awayClub: away,
        players: state.players,
        format: isFinal && isBlindPickGame7 ? 'Bo7' : 'Bo5',
        isHardFearless,
        isPlayoffOrInternational: true,
        isBlindPickGame7: isFinal && isBlindPickGame7,
      });
      const winner = res.winnerClubId === home.id ? home : away;
      const loser = res.winnerClubId === home.id ? away : home;
      if (isFinal) runnerUp = loser;
      nextRound.push(winner);
    }
    round = nextRound;
  }

  const champion = round[0];
  return {
    id: `hist_${year}_${name.replace(/\s+/g, '_')}`,
    year,
    name,
    championClubId: champion.id,
    championName: champion.name,
    runnerUpName: runnerUp.name,
    top8ClubIds,
  };
}

/**
 * 未完了のAIマッチを即時シミュレートして結果を反映する
 */
function simulateMatchInPlace(
  match: ScheduledMatch,
  clubsMap: Record<string, Club>,
  state: GameState,
  updateSplitRecord: boolean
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
    isPlayoffOrInternational: !updateSplitRecord,
    isBlindPickGame7: match.isBlindPickGame7,
  });
  const loserId = res.winnerClubId === home.id ? away.id : home.id;
  const winnerClub = { ...clubsMap[res.winnerClubId] };
  const loserClub = { ...clubsMap[loserId] };
  if (updateSplitRecord) {
    winnerClub.splitWins += 1;
    winnerClub.splitGameDiff += Math.abs(res.homeScore - res.awayScore);
    loserClub.splitLosses += 1;
    loserClub.splitGameDiff -= Math.abs(res.homeScore - res.awayScore);
  }
  winnerClub.fanPopularity = Math.min(999, winnerClub.fanPopularity + 4);
  clubsMap[winnerClub.id] = winnerClub;
  clubsMap[loserClub.id] = loserClub;
  return {
    ...match,
    isCompleted: true,
    winnerClubId: res.winnerClubId,
    homeScore: res.homeScore,
    awayScore: res.awayScore,
  };
}

function advanceAiGroupStandings(
  intl: ActiveInternationalTournament | null | undefined,
  clubsMap: Record<string, Club>,
  playerClubId: string,
  targetGames: number
): ActiveInternationalTournament | null | undefined {
  if (!intl) return intl;
  const isGroupStep =
    (intl.name === 'Spring Clash' && intl.step === 1) ||
    (intl.name === 'MSI' && (intl.step === 1 || intl.step === 2)) ||
    (intl.name === 'Tier 2 Cup' && (intl.step === 1 || intl.step === 2)) ||
    (intl.name === 'World Championship' && (intl.step === 1 || intl.step === 2));
  if (!isGroupStep) return intl;

  const isSwiss = intl.name === 'MSI' && intl.step === 2;
  const nextEntries = intl.standings.map((e) => ({ ...e }));
  const groups = Array.from(new Set(nextEntries.map((e) => e.group)));

  for (const grp of groups) {
    const pool = nextEntries.filter(
      (e) =>
        e.group === grp &&
        e.status === 'PLAYING' &&
        e.clubId !== playerClubId &&
        e.wins + e.losses < targetGames
    );
    if (isSwiss) {
      pool.sort((a, b) => (b.wins - b.losses) - (a.wins - a.losses) || Math.random() - 0.5);
    } else {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
    }
    for (let i = 0; i + 1 < pool.length; i += 2) {
      const a = pool[i];
      const b = pool[i + 1];
      const ca = clubsMap[a.clubId];
      const cb = clubsMap[b.clubId];
      const probA = Math.max(0.18, Math.min(0.82, 0.5 + ((ca?.clubPrestige ?? 70) - (cb?.clubPrestige ?? 70)) / 40));
      if (Math.random() < probA) {
        a.wins += 1;
        b.losses += 1;
      } else {
        b.wins += 1;
        a.losses += 1;
      }
      if (isSwiss) {
        if (a.wins >= 3) a.status = 'QUALIFIED';
        if (a.losses >= 3) a.status = 'ELIMINATED';
        if (b.wins >= 3) b.status = 'QUALIFIED';
        if (b.losses >= 3) b.status = 'ELIMINATED';
      }
    }
  }

  return { ...intl, standings: nextEntries };
}

function makeIntlStandings(
  teams: Club[],
  groupName: string,
  _totalGames: number,
  qualifyCount: number,
  clubsMap: Record<string, Club>,
  playerClubId: string,
  playerOverrideWins?: number,
  playerOverrideLosses?: number
): InternationalStandingEntry[] {
  const winsMap: Record<string, number> = {};
  const lossesMap: Record<string, number> = {};
  for (const c of teams) {
    winsMap[c.id] = 0;
    lossesMap[c.id] = 0;
  }

  const hasPlayerOverride =
    teams.some((c) => c.id === playerClubId) &&
    playerOverrideWins !== undefined &&
    playerOverrideLosses !== undefined;

  let pWinsLeft = playerOverrideWins ?? 0;
  let pLossesLeft = playerOverrideLosses ?? 0;

  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const a = teams[i];
      const b = teams[j];
      let aWins: boolean;

      if (hasPlayerOverride && (a.id === playerClubId || b.id === playerClubId)) {
        const playerIsA = a.id === playerClubId;
        if (pWinsLeft > 0) {
          aWins = playerIsA;
          pWinsLeft--;
        } else if (pLossesLeft > 0) {
          aWins = !playerIsA;
          pLossesLeft--;
        } else {
          const probA = Math.max(0.18, Math.min(0.82, 0.5 + (a.clubPrestige - b.clubPrestige) / 40));
          aWins = Math.random() < probA;
        }
      } else {
        const probA = Math.max(0.18, Math.min(0.82, 0.5 + (a.clubPrestige - b.clubPrestige) / 40));
        aWins = Math.random() < probA;
      }

      if (aWins) {
        winsMap[a.id] += 1;
        lossesMap[b.id] += 1;
      } else {
        winsMap[b.id] += 1;
        lossesMap[a.id] += 1;
      }
    }
  }

  const entries = teams.map((c) => ({
    clubId: c.id,
    group: groupName,
    wins: winsMap[c.id],
    losses: lossesMap[c.id],
    status: 'PLAYING' as const,
  }));
  entries.sort((a, b) => b.wins - a.wins || (clubsMap[b.clubId]?.clubPrestige ?? 0) - (clubsMap[a.clubId]?.clubPrestige ?? 0));
  return entries.map((e, idx) => ({
    ...e,
    status: idx < qualifyCount ? 'QUALIFIED' : 'ELIMINATED',
  }));
}

function resetAllSplitRecords(clubsMap: Record<string, Club>): void {
  for (const cid of Object.keys(clubsMap)) {
    clubsMap[cid] = {
      ...clubsMap[cid],
      splitWins: 0,
      splitLosses: 0,
      splitGameDiff: 0,
      academyWins: 0,
      academyLosses: 0,
    };
  }
}

/**
 * 案B: Split終了時に年俸(1/3)・リーグ分配金・ファン収益を一括精算し、CPを付与する
 */
function settleSplitFinancesAndCP(
  state: GameState,
  nextClubs: Record<string, Club>,
  logs: GameState['newsLog'],
  splitNum: 1 | 2 | 3,
  schedule: ScheduledMatch[] = []
): void {
  const pClub = { ...nextClubs[state.playerClubId] };
  const rosterIds = [...ROLES.map((r) => pClub.starterIds[r]), ...pClub.subIds];

  const academyIds =
    pClub.tier === 1 && pClub.academyRosterIds
      ? ROLES.map((r) => pClub.academyRosterIds?.[r]).filter((id): id is string => Boolean(id))
      : [];
  const allPayIds = [...rosterIds, ...academyIds];
  const annualPlayerSalary = allPayIds.reduce((sum, id) => {
    const p = state.players[id];
    if (!p) return sum;
    const mult = p.isFranchisePlayer ? 0.8 : 1.0;
    return sum + p.salaryPerYear * mult;
  }, 0);
  const annualStaffSalary = pClub.staffIds.reduce(
    (sum, id) => sum + (state.staff[id]?.salaryPerYear ?? 0),
    0
  );
  const splitSalary = Math.round((annualPlayerSalary + annualStaffSalary) / 3);
  const totalFacLv = Object.values(pClub.facilities).reduce((s, v) => s + v, 0);
  const academyUpkeep = pClub.tier === 1 ? 5000 : 0;
  const facilityUpkeep = totalFacLv * (pClub.tier === 1 ? 600 : pClub.tier === 2 ? 320 : 160) + academyUpkeep;
  const isMajorReg = REGIONS[pClub.regionId].category === 'MAJOR';
  const salaryCap =
    pClub.tier === 1 ? (isMajorReg ? 180000 : 120000) : pClub.tier === 2 ? 65000 : 35000;
  const luxuryTax =
    annualPlayerSalary > salaryCap
      ? Math.round(((annualPlayerSalary - salaryCap) * 0.5) / 3)
      : 0;

  const leagueDist = pClub.tier === 1 ? 15000 : pClub.tier === 2 ? 7500 : 4500;
  const goldTraitCount = rosterIds.reduce(
    (sum, id) => sum + (state.players[id]?.traits.goldTraits.length ?? 0),
    0
  );
  const mediaMult = 1 + (pClub.facilities.MEDIA_STUDIO - 1) * (1.0 / 7);
  const fanIncome = Math.round(
    (Math.sqrt(pClub.fanPopularity) * 420 + pClub.fanPopularity * 14 + goldTraitCount * 300) * mediaMult
  );

  const netSplit = leagueDist + fanIncome - splitSalary - facilityUpkeep - luxuryTax;
  pClub.funds += netSplit;
  nextClubs[pClub.id] = pClub;

  logs.unshift({
    week: state.currentWeek,
    year: state.year,
    message: `💰 Split ${splitNum} 財務精算: 収入 +${(leagueDist + fanIncome).toLocaleString()} / 年俸 -${splitSalary.toLocaleString()} / 維持費 -${facilityUpkeep.toLocaleString()}${luxuryTax > 0 ? ` / 豪華税 -${luxuryTax.toLocaleString()}` : ''} → 収支 ${netSplit >= 0 ? '+' : ''}${netSplit.toLocaleString()} Cr`,
    type: 'FINANCE',
  });

  // サーキットポイント (CP) 付与
  const spBonus = [100, 70, 50, 35, 25, 18, 12, 8];
  const regionIds = Object.keys(REGIONS) as RegionId[];
  for (const rid of regionIds) {
    for (const t of [1, 2, 3] as const) {
      const list = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === t)
      );
      list.forEach((c, idx) => {
        const rankPts = spBonus[idx] ?? c.splitWins * 5;
        nextClubs[c.id] = {
          ...nextClubs[c.id],
          championshipPoints: nextClubs[c.id].championshipPoints + rankPts + c.splitWins * 3,
        };
      });
    }
  }

  // プレイオフ優勝・準優勝ボーナスCP（レギュラー順位よりプレイオフ優勝の価値を重視）
  const poFinal = schedule
    .filter(
      (m) =>
        (m.competitionName.includes(`Split ${splitNum} プレイオフ決勝`) ||
          m.competitionName.includes(`Split ${splitNum} プレイオフ グランドファイナル`) ||
          (m.competitionName.includes(`Split ${splitNum} プレイオフ`) && m.competitionName.includes('決勝'))) &&
        !m.competitionName.includes('勝者側') &&
        !m.competitionName.includes('敗者側') &&
        m.isCompleted &&
        m.winnerClubId
    )
    .pop();
  if (poFinal?.winnerClubId && nextClubs[poFinal.winnerClubId]) {
    const winId = poFinal.winnerClubId;
    const loseId = winId === poFinal.homeClubId ? poFinal.awayClubId : poFinal.homeClubId;
    const champBonus = splitNum === 3 ? 120 : splitNum === 2 ? 80 : 60;
    const runnerBonus = Math.round(champBonus * 0.5);
    nextClubs[winId] = {
      ...nextClubs[winId],
      championshipPoints: nextClubs[winId].championshipPoints + champBonus,
    };
    if (nextClubs[loseId]) {
      nextClubs[loseId] = {
        ...nextClubs[loseId],
        championshipPoints: nextClubs[loseId].championshipPoints + runnerBonus,
      };
    }
  }
}

function drawGroupsWithRegionAvoidance(teams: Club[], groupCount: number): Club[][] {
  const sorted = [...teams].sort((a, b) => b.clubPrestige - a.clubPrestige);
  const groups: Club[][] = Array.from({ length: groupCount }, () => []);

  for (let p = 0; p < sorted.length; p += groupCount) {
    const pot = sorted.slice(p, p + groupCount);
    for (let i = pot.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pot[i], pot[j]] = [pot[j], pot[i]];
    }

    const potTargetSize = Math.floor(p / groupCount) + 1;
    const assign = (idx: number, allowCollision: boolean): boolean => {
      if (idx >= pot.length) return true;
      const team = pot[idx];
      const candidates = groups
        .map((g, gi) => ({ g, gi }))
        .filter(({ g }) => g.length < potTargetSize)
        .filter(({ g }) => allowCollision || !g.some((c) => c.regionId === team.regionId));

      candidates.sort((a, b) => a.g.length - b.g.length || Math.random() - 0.5);

      for (const { g } of candidates) {
        g.push(team);
        if (assign(idx + 1, allowCollision)) return true;
        g.pop();
      }
      return false;
    };

    if (!assign(0, false)) {
      assign(0, true);
    }
  }

  return groups;
}

function drawTier2Groups(pool1: Club[], pool2: Club[], pool3: Club[]): Club[][] {
  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const p1 = shuffle(pool1);
  const p2 = shuffle(pool2);
  const p3 = shuffle(pool3);
  const groups: Club[][] = Array.from({ length: 6 }, (_, i) => (p1[i] ? [p1[i]] : []));

  const assignPool = (pool: Club[], targetSize: number) => {
    const assign = (idx: number, allowCollision: boolean): boolean => {
      if (idx >= pool.length) return true;
      const team = pool[idx];
      const cands = groups
        .map((g, gi) => ({ g, gi }))
        .filter(({ g }) => g.length < targetSize)
        .filter(({ g }) => allowCollision || !g.some((c) => c.regionId === team.regionId))
        .sort((a, b) => a.g.length - b.g.length || Math.random() - 0.5);
      for (const { g } of cands) {
        g.push(team);
        if (assign(idx + 1, allowCollision)) return true;
        g.pop();
      }
      return false;
    };
    if (!assign(0, false)) assign(0, true);
  };

  assignPool(p2, 3);
  assignPool(p3, 4);
  return groups;
}

function decayTacticalMasteryOnPatch(nextClubs: Record<string, Club>, keepRatio = 0.65): void {
  for (const cid of Object.keys(nextClubs)) {
    const c = nextClubs[cid];
    if (!c.tacticalMastery) continue;
    const nextTac: Club['tacticalMastery'] = {};
    for (const [k, v] of Object.entries(c.tacticalMastery)) {
      if (typeof v === 'number') {
        nextTac[k as keyof NonNullable<Club['tacticalMastery']>] = Math.round(v * keepRatio);
      }
    }
    nextClubs[cid] = { ...c, tacticalMastery: nextTac };
  }
}

function recordIntlHistory(
  nextHistory: TournamentRecord[],
  record: TournamentRecord
): void {
  const idx = nextHistory.findIndex((r) => r.year === record.year && r.name === record.name);
  if (idx >= 0) {
    nextHistory[idx] = record;
  } else {
    nextHistory.unshift(record);
  }
}

const REGIONAL_BLOCKS: { id: string; name: string; regions: RegionId[] }[] = [
  { id: 'BLOCK_1', name: '東洋ブロック (VCL・ASL・HGL・KCL)', regions: ['VCL', 'ASL', 'HGL', 'KCL'] },
  { id: 'BLOCK_2', name: '西欧開拓ブロック (FPL・ECL・SBL・ZPL)', regions: ['FPL', 'ECL', 'SBL', 'ZPL'] },
  { id: 'BLOCK_3', name: '太平洋極北ブロック (UPG・NEC・MBL・RPL)', regions: ['UPG', 'NEC', 'MBL', 'RPL'] },
];

function buildExpeditionState(
  year: number,
  phase: 'BLOCK_CUP' | 'SPRING_CLASH' | 'MSI' | 'WORLDS',
  playerRegionId: RegionId,
  tournamentName: string,
  isTier2Scale = false
): ExpeditionState {
  const hostRegionId = getHostRegionForTournament(year, phase, playerRegionId);
  const distanceTier = getTravelDistanceTier(playerRegionId, hostRegionId);
  const isHome = distanceTier === 'HOME';
  return {
    tournamentName,
    hostRegionId,
    distanceTier,
    hotelTier: isHome ? 'CHARTER' : 'ECONOMY',
    bootcampTier: isHome ? 'GAMING_HOUSE' : 'CAFE',
    isConfigured: isHome,
    isTier2Scale,
  };
}

function transitionToSplit1(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const sameTierClubs = Object.values(nextClubs).filter(
    (c) => c.regionId === pClub.regionId && c.tier === pClub.tier
  );
  let schedule = [...nextSchedule];
  if (!schedule.some((m) => !m.isCompleted && m.competitionName.includes('Split 1'))) {
    const m = generateSplitMatchesForLeague(
      sameTierClubs,
      1,
      10,
      `${region.name} Tier ${pClub.tier} - Split 1`,
      region.isAlwaysHardFearless,
      region.splitFormats.split1
    );
    schedule = [...schedule, ...m];
  }
  logs.unshift({
    week: 1,
    year: state.year,
    message: `⚔️ ${state.year}年 Split 1 が開幕しました！`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    expedition: null,
    currentPhase: 'SPLIT_1',
    currentWeek: 1,
    phaseMaxTurns: undefined,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 1,
    newsLog: logs,
  };
}

function startKickoffPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const seeds = Object.values(nextClubs)
    .filter((c) => c.regionId === pClub.regionId && c.tier === 1)
    .sort((a, b) => b.clubPrestige - a.clubPrestige);
  const hf = region.isAlwaysHardFearless;

  const kickoffMatches: ScheduledMatch[] = [];
  let schedule = [...nextSchedule];
  let curWeek = 1;

  if (seeds.length > 8) {
    // 10 / 12 / 14チーム: 上位 (16 - N) チームが8強DEシード、残りで予備戦 R0 を実施
    const seedCount = Math.max(2, 16 - seeds.length);
    const directSeeds = seeds.slice(0, seedCount);
    const playInPool = seeds.slice(seedCount);
    const pairCount = Math.floor(playInPool.length / 2);
    for (let i = 0; i < pairCount; i++) {
      kickoffMatches.push(
        makeMatch(
          1,
          `${region.name} キックオフ 予備戦 R0-${i + 1} (Bo3)`,
          playInPool[i].id,
          playInPool[playInPool.length - 1 - i].id,
          'Bo3',
          hf
        )
      );
    }
    schedule = [...schedule, ...kickoffMatches];
    if (!kickoffMatches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
      schedule = schedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('キックオフ 予備戦')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const r0Winners = schedule
        .filter((m) => m.competitionName.includes('キックオフ 予備戦') && m.winnerClubId)
        .map((m) => nextClubs[m.winnerClubId!])
        .filter(Boolean);
      const main8 = [...directSeeds, ...r0Winners].slice(0, 8);
      if (main8.length >= 8) {
        schedule.push(
          makeMatch(1, `${region.name} キックオフ UB1 (Bo3)`, main8[0].id, main8[7].id, 'Bo3', hf),
          makeMatch(1, `${region.name} キックオフ UB2 (Bo3)`, main8[3].id, main8[4].id, 'Bo3', hf),
          makeMatch(1, `${region.name} キックオフ UB3 (Bo3)`, main8[1].id, main8[6].id, 'Bo3', hf),
          makeMatch(1, `${region.name} キックオフ UB4 (Bo3)`, main8[2].id, main8[5].id, 'Bo3', hf)
        );
      }
    }
  } else if (seeds.length >= 8) {
    kickoffMatches.push(
      makeMatch(1, `${region.name} キックオフ UB1 (Bo3)`, seeds[0].id, seeds[7].id, 'Bo3', hf),
      makeMatch(1, `${region.name} キックオフ UB2 (Bo3)`, seeds[3].id, seeds[4].id, 'Bo3', hf),
      makeMatch(1, `${region.name} キックオフ UB3 (Bo3)`, seeds[1].id, seeds[6].id, 'Bo3', hf),
      makeMatch(1, `${region.name} キックオフ UB4 (Bo3)`, seeds[2].id, seeds[5].id, 'Bo3', hf)
    );
    schedule = [...schedule, ...kickoffMatches];
  } else {
    // ZPL (6チーム) 用: #4 vs #5, #3 vs #6 を1回戦として、#1・#2はUB準決勝シード
    kickoffMatches.push(
      makeMatch(1, `${region.name} キックオフ UB1 (Bo3)`, seeds[3].id, seeds[4].id, 'Bo3', hf),
      makeMatch(1, `${region.name} キックオフ UB2 (Bo3)`, seeds[2].id, seeds[5].id, 'Bo3', hf)
    );
    schedule = [...schedule, ...kickoffMatches];
    if (!kickoffMatches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
      schedule = schedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('キックオフ')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const ub1 = schedule.find((m) => m.competitionName.includes('キックオフ UB1'));
      const ub2 = schedule.find((m) => m.competitionName.includes('キックオフ UB2'));
      if (ub1?.winnerClubId && ub2?.winnerClubId) {
        curWeek = 2;
        schedule.push(
          makeMatch(2, `${region.name} キックオフ UB準決勝 SF1 (Bo3)`, seeds[0].id, ub1.winnerClubId, 'Bo3', hf),
          makeMatch(2, `${region.name} キックオフ UB準決勝 SF2 (Bo3)`, seeds[1].id, ub2.winnerClubId, 'Bo3', hf)
        );
      }
    }
  }

  logs.unshift({
    week: curWeek,
    year: state.year,
    message: `⚡ ${region.name} 国内キックオフ（${seeds.length}チーム ダブルエリミネーション）開幕！上位${region.category === 'MAJOR' ? 3 : 2}チームが4地域ブロック杯へ進出！`,
    type: 'AWARD',
  });

  return {
    ...state,
    clubs: nextClubs,
    schedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    currentPhase: 'KICKOFF',
    currentWeek: curWeek,
    phaseMaxTurns: undefined,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 1,
    newsLog: logs,
  };
}

function startBlockCupPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  topByRegion: Partial<Record<RegionId, string[]>>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const block = REGIONAL_BLOCKS.find((b) => b.regions.includes(pClub.regionId)) ?? REGIONAL_BLOCKS[0];
  const blockTeams: Club[] = [];
  const seeded6: Club[] = [];
  const playIn4: Club[] = [];

  for (const rid of block.regions) {
    const reg = REGIONS[rid];
    const ids = topByRegion[rid] ?? [];
    const list = ids.map((id) => nextClubs[id]).filter(Boolean);
    list.forEach((c) => blockTeams.push(c));
    if (reg.category === 'MAJOR') {
      if (list[0]) seeded6.push(list[0]);
      if (list[1]) seeded6.push(list[1]);
      if (list[2]) playIn4.push(list[2]);
    } else {
      if (list[0]) seeded6.push(list[0]);
      if (list[1]) playIn4.push(list[1]);
    }
  }

  const playerQualified = blockTeams.some((c) => c.id === pClub.id);
  const nextPatch = generatePatchMeta(`${String(state.year).slice(-2)}.2`, 'ブロック杯メタ');

  if (playerQualified && playIn4.length >= 4 && seeded6.length >= 6) {
    const piMatches = [
      makeMatch(1, `ブロック杯 STEP1 プレイイン PI-1 (Bo3)`, playIn4[0].id, playIn4[3].id, 'Bo3', false),
      makeMatch(1, `ブロック杯 STEP1 プレイイン PI-2 (Bo3)`, playIn4[1].id, playIn4[2].id, 'Bo3', false),
    ];
    let schedule = [...nextSchedule, ...piMatches];
    let step: 1 | 2 = 1;
    let stepLabel = `STEP 1: プレイイン (4チーム Bo3 → 2チームが8強DEへ合流)`;
    let standings: InternationalStandingEntry[] = [
      ...playIn4.map((c) => ({ clubId: c.id, group: 'Play-In (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
      ...seeded6.map((c) => ({ clubId: c.id, group: 'STEP 2 8強DEシード (6チーム)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
    ];

    if (!piMatches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
      // プレイヤーがシード6チーム側ならプレイインを即消化してSTEP2(8強DE)へ直行
      schedule = schedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('ブロック杯 STEP1')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const pi1 = schedule.find((m) => m.competitionName.includes('ブロック杯 STEP1 プレイイン PI-1'));
      const pi2 = schedule.find((m) => m.competitionName.includes('ブロック杯 STEP1 プレイイン PI-2'));
      const winners = [pi1?.winnerClubId, pi2?.winnerClubId]
        .map((id) => (id ? nextClubs[id] : undefined))
        .filter((c): c is Club => Boolean(c));
      const main8 = [...seeded6.slice(0, 6), ...winners].slice(0, 8);
      if (main8.length >= 8) {
        schedule.push(
          makeMatch(1, 'ブロック杯 STEP2 UB1 (Bo3)', main8[0].id, main8[7].id, 'Bo3', false),
          makeMatch(1, 'ブロック杯 STEP2 UB2 (Bo3)', main8[3].id, main8[4].id, 'Bo3', false),
          makeMatch(1, 'ブロック杯 STEP2 UB3 (Bo3)', main8[1].id, main8[6].id, 'Bo3', false),
          makeMatch(1, 'ブロック杯 STEP2 UB4 (Bo3)', main8[2].id, main8[5].id, 'Bo3', false)
        );
        step = 2;
        stepLabel = `STEP 2: ${block.name} 8強ダブルエリミネーション (Bo3 / 決勝Bo5)`;
        standings = main8.map((c) => ({ clubId: c.id, group: 'STEP 2 8強DE', wins: 0, losses: 0, status: 'QUALIFIED' as const }));
      }
    }

    const activeIntl: ActiveInternationalTournament = {
      name: 'Regional Cup',
      step,
      stepLabel,
      isHardFearless: false,
      standings,
    };
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🌏 ${pClub.name} が『${block.name} ブロック杯（10チームDE）』に出場！`,
      type: 'AWARD',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      kickoffTopClubsByRegion: topByRegion,
      activeInternational: activeIntl,
      expedition: buildExpeditionState(state.year, 'BLOCK_CUP', state.playerRegionId, `${block.name} ブロック杯`),
      currentPatch: nextPatch,
      currentPhase: 'BLOCK_CUP',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
  }

  // 不参加時は3ターン調整キャンプ
  const activeIntl: ActiveInternationalTournament = {
    name: 'Regional Cup',
    step: 2,
    stepLabel: `${block.name} ブロック杯 観戦期間 — 3ターン調整可能（コマンド×2）`,
    isHardFearless: false,
    standings: blockTeams.map((c) => ({ clubId: c.id, group: '出場チーム (10T)', wins: 0, losses: 0, status: 'PLAYING' as const })),
  };
  logs.unshift({
    week: 1,
    year: state.year,
    message: `⛺ ブロック杯不参加のため、3ターンの春季キャンプ期間（コマンド×2）に入ります。`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    kickoffTopClubsByRegion: topByRegion,
    activeInternational: activeIntl,
    currentPatch: nextPatch,
    currentPhase: 'BLOCK_CUP',
    currentWeek: 1,
    phaseMaxTurns: 3,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 2,
    newsLog: logs,
  };
}

function transitionToSplit(
  state: GameState,
  splitNum: 2 | 3,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  resetAllSplitRecords(nextClubs);
  decayTacticalMasteryOnPatch(nextClubs, 0.65);
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const sameTier = Object.values(nextClubs).filter(
    (c) => c.regionId === pClub.regionId && c.tier === pClub.tier
  );
  const format = splitNum === 2 ? region.splitFormats.split2 : region.splitFormats.split3;
  const matches = generateSplitMatchesForLeague(
    sameTier,
    1,
    10,
    `${region.name} Tier ${pClub.tier} - Split ${splitNum}`,
    region.isAlwaysHardFearless,
    format
  );
  const nextPatch = generatePatchMeta(
    `${String(state.year).slice(-2)}.${splitNum === 2 ? 3 : 5}`,
    `Split ${splitNum} 開幕メタ`
  );
  logs.unshift({
    week: 1,
    year: state.year,
    message: `⚔️ Split ${splitNum} が開幕しました！ (Patch ${nextPatch.version}: ${nextPatch.favoredArchetype}有利)`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule: [...nextSchedule, ...matches],
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    expedition: null,
    currentPatch: nextPatch,
    currentPhase: splitNum === 2 ? 'SPLIT_2' : 'SPLIT_3',
    currentWeek: 1,
    phaseMaxTurns: undefined,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 1,
    newsLog: logs,
  };
}

function startSpringClashPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const regionIds = Object.keys(REGIONS) as RegionId[];
  const sp1Final = nextSchedule
    .filter(
      (m) =>
        (m.competitionName.includes('Split 1 プレイオフ決勝') ||
          m.competitionName.includes('Split 1 プレイオフ グランドファイナル') ||
          (m.competitionName.includes('Split 1 プレイオフ') && m.competitionName.includes('決勝'))) &&
        !m.competitionName.includes('勝者側') &&
        !m.competitionName.includes('敗者側') &&
        m.isCompleted
    )
    .pop();

  const champions: Club[] = [];
  for (const rid of regionIds) {
    const t1 = getSortedClubs(Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1));
    if (rid === pClub.regionId && pClub.tier === 1 && sp1Final?.winnerClubId && nextClubs[sp1Final.winnerClubId]) {
      champions.push(nextClubs[sp1Final.winnerClubId]);
    } else if (t1[0]) {
      champions.push(t1[0]);
    }
  }

  const minorChamps = champions.filter((c) => REGIONS[c.regionId].category === 'MINOR');
  const majorChamps = champions.filter((c) => REGIONS[c.regionId].category === 'MAJOR');
  const nextPatch = generatePatchMeta(`${String(state.year).slice(-2)}.2`, 'Spring Clash メタ');
  decayTacticalMasteryOnPatch(nextClubs, 0.7);
  const playerInClash = champions.some((c) => c.id === pClub.id);

  if (playerInClash) {
    const opp1 = champions.find((c) => c.id !== pClub.id) ?? champions[0];
    const opp2 = champions.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;

    if (region.category === 'MINOR') {
      const minorOpps = minorChamps.filter((c) => c.id !== pClub.id);
      const activeIntl: ActiveInternationalTournament = {
        name: 'Spring Clash',
        step: 1,
        stepLabel: 'STEP 1: プレイイン (マイナー6チームBo1総当たり → 上位2チーム突破)',
        isHardFearless: false,
        standings: [
          ...minorChamps.map((c) => ({ clubId: c.id, group: 'Play-In (6チーム→2突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...majorChamps.map((c) => ({ clubId: c.id, group: 'メイングループ直行 (メジャー6)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        ],
      };
      minorOpps.forEach((mOpp, idx) => {
        nextSchedule.push(
          makeMatch(idx + 1, `Spring Clash STEP1 プレイイン第${idx + 1}戦 (Bo1)`, pClub.id, mOpp.id, 'Bo1', false)
        );
      });
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name} が『Spring Clash』STEP1 プレイインへ出場！（マイナー6チームBo1総当たり）`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: nextBonuses,
        activeInternational: activeIntl,
        currentPatch: nextPatch,
        currentPhase: 'SPRING_CLASH',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    } else {
      const piRes = makeIntlStandings(minorChamps, 'Play-In', 5, 2, nextClubs, pClub.id);
      const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const exemptMinors = piQualified.map((c) => c.regionId).slice(0, 2);
      const updatedBonuses = {
        ...nextBonuses,
        msiExemptMinorRegions: Array.from(new Set([...nextBonuses.msiExemptMinorRegions, ...exemptMinors])).slice(0, 2),
      };
      const main8 = [...majorChamps, ...piQualified];
      const [grpA, grpB] = drawGroupsWithRegionAvoidance(main8, 2);
      const myGrp = grpA.some((c) => c.id === pClub.id) ? grpA : grpB;
      const gOpps = myGrp.filter((c) => c.id !== pClub.id).slice(0, 3);
      const activeIntl: ActiveInternationalTournament = {
        name: 'Spring Clash',
        step: 2,
        stepLabel: 'STEP 2: メイングループ (8チーム→4強突破)',
        isHardFearless: false,
        standings: [
          ...grpA.map((c) => ({ clubId: c.id, group: 'Group A (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...grpB.map((c) => ({ clubId: c.id, group: 'Group B (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ],
      };
      gOpps.forEach((gOpp, idx) => {
        nextSchedule.push(
          makeMatch(idx + 1, `Spring Clash STEP2 メイングループ第${idx + 1}戦 (Bo3)`, pClub.id, gOpp.id, 'Bo3', false)
        );
      });
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name}（メジャー王者）が『Spring Clash』STEP2 メイングループへ直行！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: updatedBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'SPRING_CLASH', state.playerRegionId, 'Spring Clash'),
        currentPatch: nextPatch,
        currentPhase: 'SPRING_CLASH',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }
  } else {
    const rec = simulateBackgroundTournament('Spring Clash', state.year, champions, state, true);
    nextHistory.unshift(rec);
    const champClub = nextClubs[rec.championClubId];
    const majors = champions.filter((c) => REGIONS[c.regionId].category === 'MAJOR').slice(0, 2).map((c) => c.regionId);
    const minors = champions.filter((c) => REGIONS[c.regionId].category === 'MINOR').slice(0, 2).map((c) => c.regionId);
    const updatedBonuses = {
      ...nextBonuses,
      msiExemptMajorRegions: champClub && REGIONS[champClub.regionId].category === 'MAJOR' ? [champClub.regionId, ...majors].slice(0, 2) : majors,
      msiExemptMinorRegions: minors,
    };
    const activeIntl: ActiveInternationalTournament = {
      name: 'Spring Clash',
      step: 3,
      stepLabel: `国際大会観戦期間（優勝: ${rec.championName}）— 5ターン育成可能`,
      isHardFearless: true,
      standings: champions.map((c) => ({
        clubId: c.id,
        group: '出場チーム',
        wins: c.id === rec.championClubId ? 5 : 2,
        losses: c.id === rec.championClubId ? 1 : 3,
        status: c.id === rec.championClubId ? ('QUALIFIED' as const) : ('ELIMINATED' as const),
      })),
    };
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🌍 『Spring Clash』開催（${rec.championName} 優勝）！不参加のため5ターンの強化期間（コマンド×2）に入ります。`,
      type: 'INFO',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: updatedBonuses,
      activeInternational: activeIntl,
      currentPatch: nextPatch,
      currentPhase: 'SPRING_CLASH',
      currentWeek: 1,
      phaseMaxTurns: 5,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }
}

function startMsiPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const regionIds = Object.keys(REGIONS) as RegionId[];
  const sp2Final = nextSchedule
    .filter(
      (m) =>
        (m.competitionName.includes('Split 2 プレイオフ決勝') ||
          m.competitionName.includes('Split 2 プレイオフ グランドファイナル') ||
          (m.competitionName.includes('Split 2 プレイオフ') && m.competitionName.includes('決勝'))) &&
        !m.competitionName.includes('勝者側') &&
        !m.competitionName.includes('敗者側') &&
        m.isCompleted
    )
    .pop();

  const msiTeams: Club[] = [];
  let playerSeedRank: 1 | 2 = 1;
  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const t1 = getSortedClubs(Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1));
    if (rid === pClub.regionId && pClub.tier === 1 && sp2Final?.winnerClubId) {
      const seed1 = nextClubs[sp2Final.winnerClubId];
      const loserId = sp2Final.winnerClubId === sp2Final.homeClubId ? sp2Final.awayClubId : sp2Final.homeClubId;
      const seed2 = nextClubs[loserId];
      if (seed1) msiTeams.push(seed1);
      if (reg.category === 'MAJOR' && seed2 && seed2.id !== seed1?.id) {
        msiTeams.push(seed2);
        if (seed2.id === pClub.id) playerSeedRank = 2;
      }
    } else {
      if (t1[0]) msiTeams.push(t1[0]);
      if (reg.category === 'MAJOR' && t1[1]) msiTeams.push(t1[1]);
    }
  }

  const directSwissClubs: Club[] = [];
  const playInClubs: Club[] = [];
  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const regClubs = msiTeams.filter((c) => c.regionId === rid);
    if (reg.category === 'MAJOR') {
      if (regClubs[0]) directSwissClubs.push(regClubs[0]);
      if (regClubs[1]) {
        if (nextBonuses.msiExemptMajorRegions.includes(rid)) directSwissClubs.push(regClubs[1]);
        else playInClubs.push(regClubs[1]);
      }
    } else if (regClubs[0]) {
      if (nextBonuses.msiExemptMinorRegions.includes(rid)) directSwissClubs.push(regClubs[0]);
      else playInClubs.push(regClubs[0]);
    }
  }

  const nextPatch = generatePatchMeta(`${String(state.year).slice(-2)}.4`, 'MSI 真夏メタ');
  decayTacticalMasteryOnPatch(nextClubs, 0.7);

  // Tier 2 プレイヤーの場合：MSI同時期に「Tier 2 Cup (24チーム)」を開催
  if (pClub.tier === 2) {
    const msiRec = simulateBackgroundTournament('MSI', state.year, msiTeams, state, true);
    recordIntlHistory(nextHistory, msiRec);
    const majors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MAJOR').slice(0, 2).map((c) => c.regionId);
    const minors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MINOR').slice(0, 2).map((c) => c.regionId);
    const updatedBonuses = {
      ...nextBonuses,
      worldsExtraMajorRegions: Array.from(new Set([...nextBonuses.worldsExtraMajorRegions, ...majors])).slice(0, 2),
      worldsExtraMinorRegions: Array.from(new Set([...nextBonuses.worldsExtraMinorRegions, ...minors])).slice(0, 2),
    };

    const pool1: Club[] = [];
    const pool2: Club[] = [];
    const pool3: Club[] = [];
    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t2List = getSortedClubs(Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 2));
      let s1 = t2List[0];
      let s2 = t2List[1];
      if (rid === pClub.regionId && sp2Final?.winnerClubId && nextClubs[sp2Final.winnerClubId]) {
        s1 = nextClubs[sp2Final.winnerClubId];
        const lId = sp2Final.winnerClubId === sp2Final.homeClubId ? sp2Final.awayClubId : sp2Final.homeClubId;
        if (nextClubs[lId] && lId !== s1.id) s2 = nextClubs[lId];
      }
      if (reg.category === 'MAJOR') {
        if (s1) pool1.push(s1);
        if (s2) pool2.push(s2);
      } else {
        if (s1) pool2.push(s1);
        if (s2) pool3.push(s2);
      }
    }

    const t2All = [...pool1, ...pool2, ...pool3];
    const inT2Cup = t2All.some((c) => c.id === pClub.id);
    if (inT2Cup) {
      const groups6 = drawTier2Groups(pool1, pool2, pool3);
      const grpLabels = ['Group A', 'Group B', 'Group C', 'Group D', 'Group E', 'Group F'];
      const myGrpIdx = Math.max(0, groups6.findIndex((g) => g.some((c) => c.id === pClub.id)));
      const myGrp = groups6[myGrpIdx];
      const g1 = myGrp[0];
      const g2a = myGrp[1];
      const g2b = myGrp[2];
      const g3 = myGrp[3];
      if (g1 && g2a && g2b && g3) {
        nextSchedule.push(
          makeMatch(1, 'Tier 2 Cup STEP1 グループR1-A (Bo3)', g1.id, g3.id, 'Bo3', false),
          makeMatch(1, 'Tier 2 Cup STEP1 グループR1-B (Bo3)', g2a.id, g2b.id, 'Bo3', false)
        );
      }
      const activeIntl: ActiveInternationalTournament = {
        name: 'Tier 2 Cup',
        step: 1,
        stepLabel: 'STEP 1: グループGSL (6×4組 Bo3・Pool1vs3 / Pool2vs2 → 各組上位2チーム突破)',
        isHardFearless: false,
        standings: groups6.flatMap((g, idx) =>
          g.map((c) => ({
            clubId: c.id,
            group: `${grpLabels[idx]} (GSL Bo3)`,
            wins: 0,
            losses: 0,
            status: 'PLAYING' as const,
          }))
        ),
      };
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name} が『Tier 2 Cup』に出場！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: updatedBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'MSI', state.playerRegionId, 'Tier 2 Cup', true),
        currentPatch: nextPatch,
        currentPhase: 'MSI',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    } else {
      const activeIntl: ActiveInternationalTournament = {
        name: 'Tier 2 Cup',
        step: 3,
        stepLabel: `Tier 2 Cup 観戦期間 — 5ターン育成可能（コマンド×2）`,
        isHardFearless: false,
        standings: t2All.map((c) => ({
          clubId: c.id,
          group: '出場チーム',
          wins: 0,
          losses: 0,
          status: 'PLAYING' as const,
        })),
      };
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 『Tier 2 Cup』開幕！不参加のため5ターンの強化期間（コマンド×2）に入ります。`,
        type: 'INFO',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: updatedBonuses,
        activeInternational: activeIntl,
        currentPatch: nextPatch,
        currentPhase: 'MSI',
        currentWeek: 1,
        phaseMaxTurns: 5,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 2,
        newsLog: logs,
      };
    }
  }

  const playerInMsi = msiTeams.some((c) => c.id === pClub.id);

  if (playerInMsi) {
    const opp1 = msiTeams.find((c) => c.id !== pClub.id) ?? msiTeams[0];
    const opp2 = msiTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
    const isDirectSwiss =
      (region.category === 'MAJOR' && (playerSeedRank === 1 || nextBonuses.msiExemptMajorRegions.includes(pClub.regionId))) ||
      (region.category === 'MINOR' && nextBonuses.msiExemptMinorRegions.includes(pClub.regionId));

    if (isDirectSwiss) {
      const piRes = makeIntlStandings(playInClubs, 'Play-In', 7, 6, nextClubs, pClub.id);
      const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const swiss16 = [...directSwissClubs, ...piQualified];
      const activeIntl: ActiveInternationalTournament = {
        name: 'MSI',
        step: 2,
        stepLabel: 'STEP 2: メイン・スイスステージ (16チーム: 3勝突破 / 3敗脱落)',
        isHardFearless: false,
        standings: swiss16.map((c) => ({ clubId: c.id, group: 'Main Swiss (16チーム→8突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
      };
      const swissOpp1 = swiss16.find((c) => c.id !== pClub.id) ?? opp1;
      nextSchedule.push(
        makeMatch(1, 'MSI STEP2 スイス第1戦 (Bo1)', pClub.id, swissOpp1.id, 'Bo1', false)
      );
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🏆 ${pClub.name} はプレイイン免除で『MSI』STEP2 メイン・スイスへ直行！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: nextBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'MSI', state.playerRegionId, 'MSI'),
        currentPatch: nextPatch,
        currentPhase: 'MSI',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    } else {
      const activeIntl: ActiveInternationalTournament = {
        name: 'MSI',
        step: 1,
        stepLabel: 'STEP 1: プレイイン (8チームBo1総当たり→6突破)',
        isHardFearless: false,
        standings: [
          ...playInClubs.map((c) => ({ clubId: c.id, group: 'STEP 1 Play-In (8チーム→6突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...directSwissClubs.map((c) => ({ clubId: c.id, group: 'メイン・スイス直行 (10チーム)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        ],
      };
      const piOpps = playInClubs.filter((c) => c.id !== pClub.id).slice(0, 7);
      piOpps.forEach((mOpp, idx) => {
        nextSchedule.push(
          makeMatch(idx + 1, `MSI STEP1 プレイイン第${idx + 1}戦 (Bo1)`, pClub.id, mOpp.id, 'Bo1', false)
        );
      });
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name} が『MSI』STEP1 プレイインから出場します（8チームBo1総当たり×${piOpps.length}戦）！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: nextBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'MSI', state.playerRegionId, 'MSI'),
        currentPatch: nextPatch,
        currentPhase: 'MSI',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }
  } else {
    const rec = simulateBackgroundTournament('MSI', state.year, msiTeams, state, true);
    nextHistory.unshift(rec);
    const majors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MAJOR').slice(0, 2).map((c) => c.regionId);
    const minors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MINOR').slice(0, 2).map((c) => c.regionId);
    const updatedBonuses = { ...nextBonuses, worldsExtraMajorRegions: majors, worldsExtraMinorRegions: minors };
    const activeIntl: ActiveInternationalTournament = {
      name: 'MSI',
      step: 3,
      stepLabel: `国際大会観戦期間（優勝: ${rec.championName}）— 5ターン育成可能`,
      isHardFearless: true,
      standings: msiTeams.map((c) => ({
        clubId: c.id,
        group: '出場チーム',
        wins: c.id === rec.championClubId ? 6 : 2,
        losses: c.id === rec.championClubId ? 1 : 3,
        status: c.id === rec.championClubId ? ('QUALIFIED' as const) : ('ELIMINATED' as const),
      })),
    };
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🌍 『MSI』開催（${rec.championName} 優勝）！不参加のため5ターンの強化期間（コマンド×2）に入ります。`,
      type: 'INFO',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: updatedBonuses,
      activeInternational: activeIntl,
      currentPatch: nextPatch,
      currentPhase: 'MSI',
      currentWeek: 1,
      phaseMaxTurns: 5,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }
}

function startPromotionOrNationsPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];

  // 同地域の現在のTier別CP順位
  const tier1Sorted = Object.values(nextClubs)
    .filter((c) => c.regionId === pClub.regionId && c.tier === 1)
    .sort((a, b) => b.championshipPoints - a.championshipPoints);
  const tier2Sorted = Object.values(nextClubs)
    .filter((c) => c.regionId === pClub.regionId && c.tier === 2)
    .sort((a, b) => b.championshipPoints - a.championshipPoints);
  const tier3Sorted = Object.values(nextClubs)
    .filter((c) => c.regionId === pClub.regionId && c.tier === 3)
    .sort((a, b) => b.championshipPoints - a.championshipPoints);

  const isTier1Bottom = pClub.tier === 1 && tier1Sorted[tier1Sorted.length - 1]?.id === pClub.id;
  const isTier2Bottom = pClub.tier === 2 && tier2Sorted[tier2Sorted.length - 1]?.id === pClub.id;

  // Tier 1最下位: Tier 2 シーズンファイナル勝者をバックグラウンド決定し、プロモーションシリーズ(Bo5)へ
  if (isTier1Bottom && tier2Sorted.length >= 2) {
    const t2Challenger = tier2Sorted[0];
    nextSchedule.push(
      makeMatch(1, `${region.name} Tier1 プロモーションシリーズ (Bo5)`, pClub.id, t2Challenger.id, 'Bo5', region.isAlwaysHardFearless)
    );
    logs.unshift({
      week: 1,
      year: state.year,
      message: `⚠️ ${pClub.name} はTier 1最下位のため、残留を懸けた『プロモーションシリーズ (Bo5)』へ出場します！`,
      type: 'AWARD',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: null,
      currentPhase: 'PROMOTION',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
  }

  // Tier 2最下位: Tier 3 1位との残留戦プロモーションシリーズ(Bo5)へ
  if (isTier2Bottom && tier3Sorted.length >= 1) {
    const t3Challenger = tier3Sorted[0];
    nextSchedule.push(
      makeMatch(1, `${region.name} Tier2 プロモーションシリーズ (Bo5)`, pClub.id, t3Challenger.id, 'Bo5', region.isAlwaysHardFearless)
    );
    logs.unshift({
      week: 1,
      year: state.year,
      message: `⚠️ ${pClub.name} はTier 2最下位のため、残留を懸けた『プロモーションシリーズ (Bo5)』へ出場します！`,
      type: 'AWARD',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: null,
      currentPhase: 'PROMOTION',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
  }

  // Tier 1 (非最下位): 他Tierの昇格・入替戦とスケジュールを揃えるため3ターンの調整期間へ
  if (pClub.tier === 1) {
    logs.unshift({
      week: 1,
      year: state.year,
      message: `📋 地域プロモーション期間（昇格・入替戦観戦）— 3ターンの調整期間（コマンド×2）に入ります。`,
      type: 'INFO',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: null,
      currentPhase: 'PROMOTION',
      currentWeek: 1,
      phaseMaxTurns: 3,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }

  // Tier 2 / Tier 3: シーズンファイナル (CP上位4チーム) → 優勝チームがプロモーションシリーズへ
  const cpTop = pClub.tier === 2 ? tier2Sorted : tier3Sorted;

  if (cpTop.length >= 4 && cpTop.slice(0, 4).some((c) => c.id === pClub.id)) {
    nextSchedule.push(
      makeMatch(1, `${region.name} Tier ${pClub.tier} シーズンファイナル M1 (Bo5)`, cpTop[0].id, cpTop[3].id, 'Bo5', region.isAlwaysHardFearless),
      makeMatch(1, `${region.name} Tier ${pClub.tier} シーズンファイナル M2 (Bo5)`, cpTop[1].id, cpTop[2].id, 'Bo5', region.isAlwaysHardFearless)
    );
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🔥 ${pClub.name} が Tier ${pClub.tier} シーズンファイナル（昇格挑戦権争奪）に進出しました！`,
      type: 'AWARD',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: null,
      currentPhase: 'PROMOTION',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
  }

  // シーズンファイナル不参加のTier2/3も3ターンの調整期間へ
  logs.unshift({
    week: 1,
    year: state.year,
    message: `📋 地域プロモーション期間（昇格戦観戦）— 3ターンの強化期間（コマンド×2）に入ります。`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    currentPhase: 'PROMOTION',
    currentWeek: 1,
    phaseMaxTurns: 3,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 2,
    newsLog: logs,
  };
}

/**
 * Nations Festival（6連合対抗戦）開始：
 * MSIシード無関係の基本Worlds枠（メジャー上位3 / マイナー上位1）に入った自チームなら出場、それ以外は2ターン休暇ラウンド
 */
function startNationsFestivalPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const regionIds = Object.keys(REGIONS) as RegionId[];

  const sp3Final = nextSchedule
    .filter(
      (m) =>
        m.competitionName.includes('Tier 1') &&
        (m.competitionName.includes('Split 3 プレイオフ決勝') ||
          m.competitionName.includes('Split 3 プレイオフ グランドファイナル') ||
          (m.competitionName.includes('Split 3 プレイオフ') && m.competitionName.includes('決勝'))) &&
        !m.competitionName.includes('勝者側') &&
        !m.competitionName.includes('敗者側') &&
        m.isCompleted
    )
    .pop();

  // 基本Worlds枠（メジャー上位3 / マイナー上位1）の計24チームを算出
  const eligibleTeams: Club[] = [];
  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const t1 = Object.values(nextClubs)
      .filter((c) => c.regionId === rid && c.tier === 1 && c.championshipPoints > 0)
      .sort((a, b) => b.championshipPoints - a.championshipPoints);
    const baseSlots = reg.category === 'MAJOR' ? 3 : 1;
    let ordered = t1;
    if (rid === pClub.regionId && pClub.tier === 1 && sp3Final?.winnerClubId && nextClubs[sp3Final.winnerClubId]) {
      const sp3Champ = nextClubs[sp3Final.winnerClubId];
      if (sp3Champ.championshipPoints > 0) {
        ordered = [sp3Champ, ...t1.filter((c) => c.id !== sp3Champ.id)];
      }
    }
    ordered.slice(0, baseSlots).forEach((c) => eligibleTeams.push(c));
  }

  const playerEligible = eligibleTeams.some((c) => c.id === pClub.id);
  if (playerEligible) {
    // 6連合（各連合＝メジャー3＋マイナー1の4チーム編成）を構築
    const unionIds: NationsUnionId[] = ['UNION_1', 'UNION_2', 'UNION_3', 'UNION_4', 'UNION_5', 'UNION_6'];
    const unionSquads: Record<NationsUnionId, Club[]> = {
      UNION_1: [],
      UNION_2: [],
      UNION_3: [],
      UNION_4: [],
      UNION_5: [],
      UNION_6: [],
    };
    for (const uid of unionIds) {
      const majors = eligibleTeams
        .filter((c) => REGIONS[c.regionId].nationsUnionId === uid && REGIONS[c.regionId].category === 'MAJOR')
        .sort((a, b) => b.championshipPoints - a.championshipPoints);
      const minors = eligibleTeams
        .filter((c) => REGIONS[c.regionId].nationsUnionId === uid && REGIONS[c.regionId].category === 'MINOR')
        .sort((a, b) => b.championshipPoints - a.championshipPoints);
      unionSquads[uid] = [...majors, ...minors];
    }

    const shuffledUnions = [...unionIds].sort(() => Math.random() - 0.5);
    const grpAUnions = shuffledUnions.slice(0, 3);
    const grpBUnions = shuffledUnions.slice(3, 6);
    const playerUnionId = REGIONS[pClub.regionId].nationsUnionId as NationsUnionId;
    const myUnions = grpAUnions.includes(playerUnionId) ? grpAUnions : grpBUnions;
    const oppUnions = myUnions.filter((u) => u !== playerUnionId);
    const mySquad = unionSquads[playerUnionId];

    oppUnions.forEach((oppUid, idx) => {
      const oppSquad = unionSquads[oppUid];
      const matchTag = `Nations Festival 第${idx + 1}戦 [${UNION_LABELS[playerUnionId]} vs ${UNION_LABELS[oppUid]}]`;
      for (let slot = 0; slot < Math.min(mySquad.length, oppSquad.length); slot++) {
        const home = mySquad[slot];
        const away = oppSquad[slot];
        const isPlayerSlot = home.id === pClub.id || away.id === pClub.id;
        nextSchedule.push(
          makeMatch(
            idx + 1,
            isPlayerSlot ? `${matchTag} (Bo3)` : `${matchTag} 連合戦#${slot + 1} (Bo3)`,
            home.id,
            away.id,
            'Bo3',
            false
          )
        );
      }
    });

    const standings: InternationalStandingEntry[] = [
      ...grpAUnions.flatMap((uid) =>
        unionSquads[uid].map((c) => ({
          clubId: c.id,
          group: `Group A｜${UNION_LABELS[uid]}`,
          wins: 0,
          losses: 0,
          status: 'PLAYING' as const,
        }))
      ),
      ...grpBUnions.flatMap((uid) =>
        unionSquads[uid].map((c) => ({
          clubId: c.id,
          group: `Group B｜${UNION_LABELS[uid]}`,
          wins: 0,
          losses: 0,
          status: 'PLAYING' as const,
        }))
      ),
    ];

    const activeIntl: ActiveInternationalTournament = {
      name: 'Nations Festival',
      step: 1,
      stepLabel: 'STEP 1: 6連合対抗 団体戦グループ (3連合×2組 / 各4戦合計で勝敗決定)',
      isHardFearless: false,
      standings,
    };
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🌏 ${pClub.name} が『${UNION_LABELS[playerUnionId]}』（メジャー3＋マイナー1の4チーム連合）の一員として Nations Festival に出場！`,
      type: 'AWARD',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: activeIntl,
      currentPhase: 'NATIONS_FESTIVAL',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
  }

  // 不参加チームは2ターンの休暇ラウンド
  logs.unshift({
    week: 1,
    year: state.year,
    message: `🌴 Nations Festival 不参加のため、2ターンの休暇ラウンド（コマンド×2）に入ります。`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    currentPhase: 'NATIONS_FESTIVAL',
    currentWeek: 1,
    phaseMaxTurns: 2,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 2,
    newsLog: logs,
  };
}

function startWorldsPhase(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const regionIds = Object.keys(REGIONS) as RegionId[];
  const nextPatch = generatePatchMeta(`${String(state.year).slice(-2)}.6`, 'Worlds 頂上決戦メタ');
  decayTacticalMasteryOnPatch(nextClubs, 0.7);

  const worldsTeams: Club[] = [];
  let playerWorldsSeed = 99;

  const majorRegionsAll = regionIds.filter((r) => REGIONS[r].category === 'MAJOR');
  const minorRegionsAll = regionIds.filter((r) => REGIONS[r].category === 'MINOR');
  const effectiveExtraMajors = Array.from(
    new Set([...nextBonuses.worldsExtraMajorRegions, ...majorRegionsAll])
  ).slice(0, 2);
  const effectiveExtraMinors = Array.from(
    new Set([...nextBonuses.worldsExtraMinorRegions, ...minorRegionsAll])
  ).slice(0, 2);

  const sp3Final = nextSchedule
    .filter(
      (m) =>
        m.competitionName.includes('Tier 1') &&
        (m.competitionName.includes('Split 3 プレイオフ決勝') ||
          m.competitionName.includes('Split 3 プレイオフ グランドファイナル') ||
          (m.competitionName.includes('Split 3 プレイオフ') && m.competitionName.includes('決勝'))) &&
        !m.competitionName.includes('勝者側') &&
        !m.competitionName.includes('敗者側') &&
        m.isCompleted
    )
    .pop();

  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const t1 = Object.values(nextClubs)
      .filter((c) => c.regionId === rid && c.tier === 1 && c.championshipPoints > 0)
      .sort((a, b) => b.championshipPoints - a.championshipPoints);
    const hasMajorExtra = effectiveExtraMajors.includes(rid);
    const hasMinorExtra = effectiveExtraMinors.includes(rid);
    const slots = reg.category === 'MAJOR' ? (hasMajorExtra ? 4 : 3) : hasMinorExtra ? 2 : 1;

    // Split 3 プレイオフ優勝チームは第1シードとしてWorlds出場権を確定
    let ordered: Club[] = t1;
    if (rid === pClub.regionId && pClub.tier === 1 && sp3Final?.winnerClubId && nextClubs[sp3Final.winnerClubId]) {
      const sp3Champ = nextClubs[sp3Final.winnerClubId];
      if (sp3Champ.championshipPoints > 0) {
        ordered = [sp3Champ, ...t1.filter((c) => c.id !== sp3Champ.id)];
      }
    }

    ordered.slice(0, slots).forEach((c, idx) => {
      worldsTeams.push(c);
      if (c.id === pClub.id) playerWorldsSeed = idx + 1;
    });
  }

  const playInPool: Club[] = [];
  const mainDirectTeams: Club[] = [];
  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const regClubs = worldsTeams.filter((c) => c.regionId === rid);
    if (regClubs.length === 0) continue;
    // PDF規定: 全12リージョンの最下位シード(各1枠)がSTEP1プレイインへ、残り16枠がSTEP2直行
    const lowestSeed = regClubs[regClubs.length - 1];
    playInPool.push(lowestSeed);
    regClubs.slice(0, regClubs.length - 1).forEach((c) => mainDirectTeams.push(c));
    void reg;
  }
  const playerInWorlds = worldsTeams.some((c) => c.id === pClub.id);

  if (playerInWorlds) {
    const isPlayIn = playInPool.some((c) => c.id === pClub.id);

    if (isPlayIn) {
      const gSize = Math.ceil(playInPool.length / 3);
      const grpA = playInPool.slice(0, gSize);
      const grpB = playInPool.slice(gSize, gSize * 2);
      const grpC = playInPool.slice(gSize * 2);
      const myGrp = grpA.some((c) => c.id === pClub.id) ? grpA : grpB.some((c) => c.id === pClub.id) ? grpB : grpC;
      const opp1 = myGrp.find((c) => c.id !== pClub.id) ?? playInPool.find((c) => c.id !== pClub.id) ?? pClub;
      const opp2 = myGrp.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;

      const activeIntl: ActiveInternationalTournament = {
        name: 'World Championship',
        step: 1,
        stepLabel: 'STEP 1: オープニング・プレイイン (12チーム: 4×3組GSL Bo3 → 4チーム突破)',
        isHardFearless: true,
        standings: [
          ...grpA.map((c) => ({ clubId: c.id, group: 'Play-In Group A (GSL Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...grpB.map((c) => ({ clubId: c.id, group: 'Play-In Group B (GSL Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...grpC.map((c) => ({ clubId: c.id, group: 'Play-In Group C (GSL Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...mainDirectTeams.map((c) => ({ clubId: c.id, group: 'STEP 2 メイングループ直行 (16チーム)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        ],
      };
      nextSchedule.push(
        makeMatch(1, 'Worlds STEP1 プレイイン第1戦 (Bo3)', pClub.id, opp1.id, 'Bo3', true),
        makeMatch(2, 'Worlds STEP1 プレイイン第2戦 (Bo3)', pClub.id, opp2.id, 'Bo3', true)
      );
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🏆 ${pClub.name} が『Worlds』STEP1 プレイイン（12チームGSL方式）に出場します！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: nextBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'WORLDS', state.playerRegionId, 'Worlds'),
        currentPatch: nextPatch,
        currentPhase: 'WORLDS',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    } else {
      const piRes = makeIntlStandings(playInPool, 'Play-In', 3, Math.max(1, 20 - mainDirectTeams.length), nextClubs, pClub.id);
      const piQ = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const main20 = Array.from(new Set([...mainDirectTeams, ...piQ])).slice(0, 20);
      const [wGrpA, wGrpB, wGrpC, wGrpD] = drawGroupsWithRegionAvoidance(main20, 4);
      const groups: [string, Club[]][] = [
        ['Group A (5チームBo3)', wGrpA],
        ['Group B (5チームBo3)', wGrpB],
        ['Group C (5チームBo3)', wGrpC],
        ['Group D (5チームBo3)', wGrpD],
      ];
      const myGroup = groups.find(([, list]) => list.some((c) => c.id === pClub.id))?.[1] ?? main20.slice(0, 5);
      const opps = myGroup.filter((c) => c.id !== pClub.id).slice(0, 4);
      opps.forEach((opp, idx) => {
        nextSchedule.push(
          makeMatch(idx + 1, `Worlds STEP2 グループ第${idx + 1}戦 (Bo3)`, pClub.id, opp.id, 'Bo3', true)
        );
      });
      const activeIntl: ActiveInternationalTournament = {
        name: 'World Championship',
        step: 2,
        stepLabel: 'STEP 2: メイン・グループステージ (20チーム: 5×4組 Bo3総当たり / 1位ベスト8直行・2〜4位STEP3)',
        isHardFearless: true,
        standings: groups.flatMap(([grpName, list]) =>
          list.map((c) => ({ clubId: c.id, group: grpName, wins: 0, losses: 0, status: 'PLAYING' as const }))
        ),
      };
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🏆 ${pClub.name}（${region.name} 第${playerWorldsSeed}シード）が『Worlds』STEP2 メイン・グループステージへ直行！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        tournamentHistory: nextHistory,
        internationalBonuses: nextBonuses,
        activeInternational: activeIntl,
        expedition: buildExpeditionState(state.year, 'WORLDS', state.playerRegionId, 'Worlds'),
        currentPatch: nextPatch,
        currentPhase: 'WORLDS',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }
  } else {
    const rec = simulateBackgroundTournament('Worlds', state.year, worldsTeams, state, true, true);
    nextHistory.unshift(rec);
    const activeIntl: ActiveInternationalTournament = {
      name: 'World Championship',
      step: 4,
      stepLabel: `国際大会観戦期間（世界王者: ${rec.championName}）— 5ターン育成可能`,
      isHardFearless: true,
      standings: worldsTeams.map((c) => ({
        clubId: c.id,
        group: '出場チーム',
        wins: c.id === rec.championClubId ? 7 : 2,
        losses: c.id === rec.championClubId ? 1 : 3,
        status: c.id === rec.championClubId ? ('QUALIFIED' as const) : ('ELIMINATED' as const),
      })),
    };
    logs.unshift({
      week: 1,
      year: state.year,
      message: `👑 『Worlds』開催（世界王者: ${rec.championName}）！不参加のため5ターンの強化期間（コマンド×2）に入ります。`,
      type: 'INFO',
    });
    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      tournamentHistory: nextHistory,
      internationalBonuses: nextBonuses,
      activeInternational: activeIntl,
      currentPatch: nextPatch,
      currentPhase: 'WORLDS',
      currentWeek: 1,
      phaseMaxTurns: 5,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }
}

function transitionToAwardsSettlement(
  state: GameState,
  nextClubs: Record<string, Club>,
  nextSchedule: ScheduledMatch[],
  nextHistory: TournamentRecord[],
  nextBonuses: NonNullable<GameState['internationalBonuses']>,
  logs: GameState['newsLog']
): GameState {
  logs.unshift({
    week: 1,
    year: state.year,
    message: `🏆 ${state.year}年 シーズン総括・年間財務決算（Awards & Settlement）へ進みます。`,
    type: 'INFO',
  });
  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    expedition: null,
    currentPhase: 'AWARDS_SETTLEMENT',
    currentWeek: 1,
    phaseMaxTurns: 1,
    totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
    commandsRemainingThisWeek: 2,
    newsLog: logs,
  };
}

/**
 * 現在のフェーズ・ターン終了時の進行・遷移処理（フェーズ＆ターン制）
 */
export function advancePhaseOrSubstep(state: GameState): GameState {
  const nextClubs = { ...state.clubs };
  const nextPlayers = { ...state.players };
  const nextHistory = [...(state.tournamentHistory ?? [])];
  const logs = [...state.newsLog];
  let nextSchedule = [...state.schedule];
  let nextBonuses = state.internationalBonuses ?? {
    msiExemptMajorRegions: [],
    msiExemptMinorRegions: [],
    worldsExtraMajorRegions: [],
    worldsExtraMinorRegions: [],
  };
  const nextActiveIntl: ActiveInternationalTournament | null | undefined = state.activeInternational;

  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const sameTierClubs = () =>
    Object.values(nextClubs).filter((c) => c.regionId === pClub.regionId && c.tier === pClub.tier);
  const nextTotalTurns = (state.totalTurns ?? state.currentWeek) + 1;

  // ==========================================================================
  // 1. OFFSEASON (5ターン, コマンド×2)
  // ==========================================================================
  if (state.currentPhase === 'OFFSEASON') {
    const maxTurns = state.phaseMaxTurns ?? 5;
    if (state.currentWeek < maxTurns) {
      return {
        ...state,
        currentWeek: state.currentWeek + 1,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 2,
      };
    }
    resetAllSplitRecords(nextClubs);
    decayTacticalMasteryOnPatch(nextClubs, 0.65);
    if (pClub.tier === 1) {
      return startKickoffPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }
    return transitionToSplit1(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 1.5 KICKOFF (Tier 1 全地域 8チーム/6チーム ダブルエリミネーション)
  // ==========================================================================
  if (state.currentPhase === 'KICKOFF') {
    nextSchedule = nextSchedule.map((m) =>
      !m.isCompleted && m.competitionName.includes('キックオフ')
        ? simulateMatchInPlace(m, nextClubs, state, false)
        : m
    );
    const findKO = (kw: string) =>
      nextSchedule.find((m) => m.competitionName.includes('キックオフ') && m.competitionName.includes(kw));
    const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
    const hasP = (ms: ScheduledMatch[]) => ms.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id);
    const hf = region.isAlwaysHardFearless;

    const playerRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && m.competitionName.includes('キックオフ') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    const r0Matches = nextSchedule.filter((m) => m.competitionName.includes('キックオフ 予備戦'));
    if (r0Matches.length > 0 && !findKO('UB1')) {
      const r0Winners = r0Matches.map((m) => m.winnerClubId).filter((id): id is string => Boolean(id));
      const t1Sorted = Object.values(nextClubs)
        .filter((c) => c.regionId === pClub.regionId && c.tier === 1)
        .sort((a, b) => b.clubPrestige - a.clubPrestige);
      const seedCount = Math.max(2, 16 - t1Sorted.length);
      const directSeeds = t1Sorted.slice(0, seedCount);
      const main8 = [...directSeeds, ...r0Winners.map((id) => nextClubs[id]).filter(Boolean)].slice(0, 8);
      if (!main8.some((c) => c.id === pClub.id)) {
        // プレイヤーが予備戦R0で敗退 → 自地域と他地域のブロック杯出場枠を確定してBLOCK_CUPへ
        const needCount = region.category === 'MAJOR' ? 3 : 2;
        const topByRegion: Partial<Record<RegionId, string[]>> = {
          [pClub.regionId]: main8.slice(0, needCount).map((c) => c.id),
        };
        for (const rid of Object.keys(REGIONS) as RegionId[]) {
          if (rid === pClub.regionId) continue;
          const reg = REGIONS[rid];
          const cnt = reg.category === 'MAJOR' ? 3 : 2;
          const t1 = Object.values(nextClubs)
            .filter((c) => c.regionId === rid && c.tier === 1)
            .sort((a, b) => (b.clubPrestige + Math.random() * 14) - (a.clubPrestige + Math.random() * 14));
          topByRegion[rid] = t1.slice(0, cnt).map((c) => c.id);
        }
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `😢 ${pClub.name} は ${region.name} 国内キックオフ予備戦で敗退しました。`,
          type: 'INFO',
        });
        return startBlockCupPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, topByRegion, logs);
      }
      const nextW = state.currentWeek + 1;
      const ubRound = [
        makeMatch(nextW, `${region.name} キックオフ UB1 (Bo3)`, main8[0].id, main8[7].id, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ UB2 (Bo3)`, main8[3].id, main8[4].id, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ UB3 (Bo3)`, main8[1].id, main8[6].id, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ UB4 (Bo3)`, main8[2].id, main8[5].id, 'Bo3', hf),
      ];
      nextSchedule.push(...ubRound);
      if (hasP(ubRound)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('キックオフ') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
    }

    const ub1 = findKO('UB1');
    const ub2 = findKO('UB2');
    const ub3 = findKO('UB3');
    const ub4 = findKO('UB4');
    if (ub1?.winnerClubId && ub2?.winnerClubId && ub3?.winnerClubId && ub4?.winnerClubId && !findKO('UB準決勝')) {
      const nextW = state.currentWeek + 1;
      const r2 = [
        makeMatch(nextW, `${region.name} キックオフ UB準決勝 SF1 (Bo3)`, ub1.winnerClubId, ub2.winnerClubId, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ UB準決勝 SF2 (Bo3)`, ub3.winnerClubId, ub4.winnerClubId, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ LB R1-1 (Bo3)`, loserOf(ub1), loserOf(ub2), 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ LB R1-2 (Bo3)`, loserOf(ub3), loserOf(ub4), 'Bo3', hf),
      ];
      nextSchedule.push(...r2);
      if (hasP(r2)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('キックオフ') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
    } else if (!ub3 && ub1?.winnerClubId && ub2?.winnerClubId && !findKO('UB準決勝')) {
      // ZPL (6チーム) 用: プレイヤーがUB1/UB2に出場していた場合のUB準決勝生成
      const t1Sorted = Object.values(nextClubs)
        .filter((c) => c.regionId === pClub.regionId && c.tier === 1)
        .sort((a, b) => b.clubPrestige - a.clubPrestige);
      const used = new Set([ub1.homeClubId, ub1.awayClubId, ub2.homeClubId, ub2.awayClubId]);
      const topSeeds = t1Sorted.filter((c) => !used.has(c.id));
      if (topSeeds.length >= 2) {
        const nextW = state.currentWeek + 1;
        const zSf = [
          makeMatch(nextW, `${region.name} キックオフ UB準決勝 SF1 (Bo3)`, topSeeds[0].id, ub1.winnerClubId, 'Bo3', hf),
          makeMatch(nextW, `${region.name} キックオフ UB準決勝 SF2 (Bo3)`, topSeeds[1].id, ub2.winnerClubId, 'Bo3', hf),
        ];
        nextSchedule.push(...zSf);
        if (hasP(zSf)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('キックオフ') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }
    }

    const ubSf1 = findKO('UB準決勝 SF1');
    const ubSf2 = findKO('UB準決勝 SF2');

    // ZPL (6チーム) 用 LB R1 生成（UB準決勝終了後）
    if (!ub3 && ubSf1?.winnerClubId && ubSf2?.winnerClubId && ub1?.winnerClubId && ub2?.winnerClubId && !findKO('LB R1-1')) {
      const nextW = state.currentWeek + 1;
      const zLb = [
        makeMatch(nextW, `${region.name} キックオフ LB R1-1 (Bo3)`, loserOf(ub1), loserOf(ubSf2), 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ LB R1-2 (Bo3)`, loserOf(ub2), loserOf(ubSf1), 'Bo3', hf),
      ];
      nextSchedule.push(...zLb);
      if (hasP(zLb)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('キックオフ') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
    }

    const curLb1a = findKO('LB R1-1');
    const curLb1b = findKO('LB R1-2');
    if (ub3 && ubSf1?.winnerClubId && ubSf2?.winnerClubId && curLb1a?.winnerClubId && curLb1b?.winnerClubId && !findKO('LB R2-1')) {
      const nextW = state.currentWeek + 1;
      const r3 = [
        makeMatch(nextW, `${region.name} キックオフ LB R2-1 (Bo3)`, loserOf(ubSf1), curLb1b.winnerClubId, 'Bo3', hf),
        makeMatch(nextW, `${region.name} キックオフ LB R2-2 (Bo3)`, loserOf(ubSf2), curLb1a.winnerClubId, 'Bo3', hf),
      ];
      nextSchedule.push(...r3);
      if (hasP(r3)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('キックオフ') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
    }

    const lbR2a = findKO('LB R2-1');
    const lbR2b = findKO('LB R2-2');
    if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && !findKO('UB決勝')) {
      const nextW = state.currentWeek + 1;
      const mUbFin = makeMatch(nextW, `${region.name} キックオフ UB決勝 (Bo3)`, ubSf1.winnerClubId, ubSf2.winnerClubId, 'Bo3', hf);
      nextSchedule.push(mUbFin);
      if (hasP([mUbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mUbFin, nextClubs, state, false);
    }

    const lbSfSrcA = ub3 ? lbR2a : curLb1a;
    const lbSfSrcB = ub3 ? lbR2b : curLb1b;
    if (lbSfSrcA?.winnerClubId && lbSfSrcB?.winnerClubId && !findKO('LB準決勝')) {
      const nextW = state.currentWeek + 1;
      const mLbSf = makeMatch(nextW, `${region.name} キックオフ LB準決勝 (Bo3)`, lbSfSrcA.winnerClubId, lbSfSrcB.winnerClubId, 'Bo3', hf);
      nextSchedule.push(mLbSf);
      if (hasP([mLbSf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbSf, nextClubs, state, false);
    }

    const ubFin = findKO('UB決勝');
    const lbSf = findKO('LB準決勝');
    if (ubFin?.winnerClubId && lbSf?.winnerClubId && !findKO('LB決勝')) {
      const nextW = state.currentWeek + 1;
      const mLbFin = makeMatch(nextW, `${region.name} キックオフ LB決勝 (Bo3)`, loserOf(ubFin), lbSf.winnerClubId, 'Bo3', hf);
      nextSchedule.push(mLbFin);
      if (hasP([mLbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbFin, nextClubs, state, false);
    }

    const lbFin = findKO('LB決勝');
    if (ubFin?.winnerClubId && lbFin?.winnerClubId && !findKO('グランドファイナル')) {
      const nextW = state.currentWeek + 1;
      const mGf = makeMatch(nextW, `${region.name} キックオフ グランドファイナル (Bo5)`, ubFin.winnerClubId, lbFin.winnerClubId, 'Bo5', hf);
      nextSchedule.push(mGf);
      if (hasP([mGf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
    }

    const gf = findKO('グランドファイナル');
    if (gf?.isCompleted && gf.winnerClubId) {
      const champId = gf.winnerClubId;
      const runnerId = loserOf(gf);
      const thirdId = lbFin ? loserOf(lbFin) : '';
      const myTop = Array.from(new Set([champId, runnerId, thirdId].filter(Boolean)));
      const needCount = region.category === 'MAJOR' ? 3 : 2;
      const topByRegion: Partial<Record<RegionId, string[]>> = {
        [pClub.regionId]: myTop.slice(0, needCount),
      };
      for (const rid of Object.keys(REGIONS) as RegionId[]) {
        if (rid === pClub.regionId) continue;
        const reg = REGIONS[rid];
        const cnt = reg.category === 'MAJOR' ? 3 : 2;
        const t1 = Object.values(nextClubs)
          .filter((c) => c.regionId === rid && c.tier === 1)
          .sort((a, b) => (b.clubPrestige + Math.random() * 14) - (a.clubPrestige + Math.random() * 14));
        topByRegion[rid] = t1.slice(0, cnt).map((c) => c.id);
      }

      if (champId === pClub.id) {
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + 15000,
          championshipPoints: nextClubs[pClub.id].championshipPoints + 30,
        };
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `🏆 ${pClub.name} が ${region.name} 国内キックオフ優勝！（+15,000 Cr / +30 CP）`,
          type: 'AWARD',
        });
      } else {
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `⚡ ${region.name} 国内キックオフ終了（優勝: ${nextClubs[champId]?.name ?? ''}）`,
          type: 'INFO',
        });
      }
      return startBlockCupPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, topByRegion, logs);
    }
    return transitionToSplit1(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 1.8 BLOCK_CUP (4地域ブロック国際大会: 10チームDE / 不参加時3Tキャンプ)
  // ==========================================================================
  if (state.currentPhase === 'BLOCK_CUP') {
    if (state.phaseMaxTurns === 3) {
      if (state.currentWeek < 3) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      return transitionToSplit1(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    const playerRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && m.competitionName.includes('ブロック杯') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'Regional Cup' && nextActiveIntl.step === 1) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('ブロック杯 STEP1')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const pi1 = nextSchedule.find((m) => m.competitionName.includes('ブロック杯 STEP1 プレイイン PI-1'));
      const pi2 = nextSchedule.find((m) => m.competitionName.includes('ブロック杯 STEP1 プレイイン PI-2'));
      const seeded6 = nextActiveIntl.standings
        .filter((s) => s.group.includes('シード'))
        .map((s) => nextClubs[s.clubId])
        .filter(Boolean);
      const piWinners = [pi1?.winnerClubId, pi2?.winnerClubId]
        .map((id) => (id ? nextClubs[id] : undefined))
        .filter((c): c is Club => Boolean(c));

      if (!piWinners.some((c) => c.id === pClub.id)) {
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `😢 ${pClub.name} は ブロック杯 プレイインで敗退しました。`,
          type: 'INFO',
        });
        return transitionToSplit1(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }

      const main8 = Array.from(new Set([...seeded6, ...piWinners])).slice(0, 8);
      const nextW = state.currentWeek + 1;
      nextSchedule.push(
        makeMatch(nextW, 'ブロック杯 STEP2 UB1 (Bo3)', main8[0].id, main8[7].id, 'Bo3', false),
        makeMatch(nextW, 'ブロック杯 STEP2 UB2 (Bo3)', main8[3].id, main8[4].id, 'Bo3', false),
        makeMatch(nextW, 'ブロック杯 STEP2 UB3 (Bo3)', main8[1].id, main8[6].id, 'Bo3', false),
        makeMatch(nextW, 'ブロック杯 STEP2 UB4 (Bo3)', main8[2].id, main8[5].id, 'Bo3', false)
      );
      const block = REGIONAL_BLOCKS.find((b) => b.regions.includes(pClub.regionId)) ?? REGIONAL_BLOCKS[0];
      logs.unshift({
        week: nextW,
        year: state.year,
        message: `🎉 ${pClub.name} がプレイイン突破！${block.name} ブロック杯 8強DE へ進出！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: {
          ...nextActiveIntl,
          step: 2,
          stepLabel: `STEP 2: ${block.name} 8強ダブルエリミネーション (Bo3 / 決勝Bo5)`,
          standings: main8.map((c) => ({ clubId: c.id, group: 'STEP 2 8強DE', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        },
        currentWeek: nextW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }

    if (nextActiveIntl?.name === 'Regional Cup' && nextActiveIntl.step === 2) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('ブロック杯 STEP2')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const findBC = (kw: string) =>
        nextSchedule.find((m) => m.competitionName.includes('ブロック杯 STEP2') && m.competitionName.includes(kw));
      const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
      const hasP = (ms: ScheduledMatch[]) => ms.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id);

      const ub1 = findBC('UB1'), ub2 = findBC('UB2'), ub3 = findBC('UB3'), ub4 = findBC('UB4');
      if (ub1?.winnerClubId && ub2?.winnerClubId && ub3?.winnerClubId && ub4?.winnerClubId && !findBC('UB準決勝')) {
        const nextW = state.currentWeek + 1;
        const r2 = [
          makeMatch(nextW, 'ブロック杯 STEP2 UB準決勝 SF1 (Bo3)', ub1.winnerClubId, ub2.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'ブロック杯 STEP2 UB準決勝 SF2 (Bo3)', ub3.winnerClubId, ub4.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'ブロック杯 STEP2 LB R1-1 (Bo3)', loserOf(ub1), loserOf(ub2), 'Bo3', false),
          makeMatch(nextW, 'ブロック杯 STEP2 LB R1-2 (Bo3)', loserOf(ub3), loserOf(ub4), 'Bo3', false),
        ];
        nextSchedule.push(...r2);
        if (hasP(r2)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('ブロック杯 STEP2') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const ubSf1 = findBC('UB準決勝 SF1'), ubSf2 = findBC('UB準決勝 SF2');
      const lb1a = findBC('LB R1-1'), lb1b = findBC('LB R1-2');
      if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && lb1a?.winnerClubId && lb1b?.winnerClubId && !findBC('LB R2-1')) {
        const nextW = state.currentWeek + 1;
        const r3 = [
          makeMatch(nextW, 'ブロック杯 STEP2 LB R2-1 (Bo3)', loserOf(ubSf1), lb1b.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'ブロック杯 STEP2 LB R2-2 (Bo3)', loserOf(ubSf2), lb1a.winnerClubId, 'Bo3', false),
        ];
        nextSchedule.push(...r3);
        if (hasP(r3)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('ブロック杯 STEP2') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const lbR2a = findBC('LB R2-1'), lbR2b = findBC('LB R2-2');
      if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && !findBC('UB決勝')) {
        const nextW = state.currentWeek + 1;
        const mUbFin = makeMatch(nextW, 'ブロック杯 STEP2 UB決勝 (Bo3)', ubSf1.winnerClubId, ubSf2.winnerClubId, 'Bo3', false);
        nextSchedule.push(mUbFin);
        if (hasP([mUbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mUbFin, nextClubs, state, false);
      }

      if (lbR2a?.winnerClubId && lbR2b?.winnerClubId && !findBC('LB準決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbSf = makeMatch(nextW, 'ブロック杯 STEP2 LB準決勝 (Bo3)', lbR2a.winnerClubId, lbR2b.winnerClubId, 'Bo3', false);
        nextSchedule.push(mLbSf);
        if (hasP([mLbSf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbSf, nextClubs, state, false);
      }

      const ubFin = findBC('UB決勝');
      const lbSf = findBC('LB準決勝');
      if (ubFin?.winnerClubId && lbSf?.winnerClubId && !findBC('LB決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbFin = makeMatch(nextW, 'ブロック杯 STEP2 LB決勝 (Bo3)', loserOf(ubFin), lbSf.winnerClubId, 'Bo3', false);
        nextSchedule.push(mLbFin);
        if (hasP([mLbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbFin, nextClubs, state, false);
      }

      const lbFin = findBC('LB決勝');
      if (ubFin?.winnerClubId && lbFin?.winnerClubId && !findBC('グランドファイナル')) {
        const nextW = state.currentWeek + 1;
        const mGf = makeMatch(nextW, 'ブロック杯 STEP2 グランドファイナル (Bo5)', ubFin.winnerClubId, lbFin.winnerClubId, 'Bo5', false);
        nextSchedule.push(mGf);
        if (hasP([mGf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
      }

      const gf = findBC('グランドファイナル');
      if (gf?.isCompleted && gf.winnerClubId) {
        const champ = nextClubs[gf.winnerClubId];
        const runnerUpId = loserOf(gf);
        const runnerUp = nextClubs[runnerUpId];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_RegionalCup`,
          year: state.year,
          name: 'Regional Cup',
          championClubId: champ?.id ?? gf.winnerClubId,
          championName: champ?.name ?? '',
          runnerUpName: runnerUp?.name ?? '',
          top8ClubIds: nextActiveIntl.standings.slice(0, 8).map((s) => s.clubId),
        });
        let prize = 10000;
        if (gf.winnerClubId === pClub.id) prize = 35000;
        else if (runnerUpId === pClub.id) prize = 20000;
        else if (lbFin && loserOf(lbFin) === pClub.id) prize = 15000;
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (gf.winnerClubId === pClub.id ? 50 : 25)),
        };
        const nextInv: Partial<Record<ItemId, number>> = { ...(state.inventory ?? {}) };
        let itemMsg = '';
        if (gf.winnerClubId === pClub.id) {
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 優勝報酬: 精密査定レポート×1！';
        }
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `🌏 4地域ブロック杯 終了（優勝: ${champ?.name ?? ''}）！賞金 +${prize.toLocaleString()} Cr を獲得！${itemMsg}`,
          type: 'FINANCE',
        });
        return transitionToSplit1({ ...state, inventory: nextInv }, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
    }

    return transitionToSplit1(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 2. SPLIT_1 / SPLIT_2 / SPLIT_3
  // ==========================================================================
  if (
    state.currentPhase === 'SPLIT_1' ||
    state.currentPhase === 'SPLIT_2' ||
    state.currentPhase === 'SPLIT_3'
  ) {
    const splitNum: 1 | 2 | 3 =
      state.currentPhase === 'SPLIT_1' ? 1 : state.currentPhase === 'SPLIT_2' ? 2 : 3;
    const isPlayoff = (m: ScheduledMatch) => m.competitionName.includes(`Split ${splitNum} プレイオフ`);
    const isRegular = (m: ScheduledMatch) =>
      !isPlayoff(m) && isMatchInPhase(m, state.currentPhase);

    // まだプレイヤーの未消化レギュラー試合があるなら次ターンへ
    const playerRegRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && isRegular(m) && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRegRemaining.length > 0) {
      const nextMatchWeek = Math.min(...playerRegRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: Math.max(state.currentWeek + 1, nextMatchWeek),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    // プレイヤーのレギュラー試合が終わっていたら、残りのAIレギュラー試合を一括消化
    nextSchedule = nextSchedule.map((m) =>
      !m.isCompleted && isRegular(m) ? simulateMatchInPlace(m, nextClubs, state, true) : m
    );

    const format =
      splitNum === 1
        ? region.splitFormats.split1
        : splitNum === 2
          ? region.splitFormats.split2
          : region.splitFormats.split3;

    // ASL Stage 2 上下グループ再編
    if (
      format === 'BO3_2STAGE_UPPER_LOWER' &&
      !nextSchedule.some((m) => m.competitionName.includes(`Split ${splitNum} [登竜門グループ]`))
    ) {
      const sorted = getSortedClubs(sameTierClubs());
      const upperCut = Math.max(2, Math.ceil(sorted.length * 0.57));
      const startW = state.currentWeek + 1;
      const upperMatches = generateSplitMatchesForLeague(
        sorted.slice(0, upperCut),
        startW,
        startW + 4,
        `${region.name} Split ${splitNum} [登竜門グループ]`,
        region.isAlwaysHardFearless,
        'BO3_SINGLE_RR'
      );
      const lowerMatches = generateSplitMatchesForLeague(
        sorted.slice(upperCut),
        startW,
        startW + 4,
        `${region.name} Split ${splitNum} [涅槃グループ]`,
        region.isAlwaysHardFearless,
        'BO3_SINGLE_RR'
      );
      nextSchedule = [...nextSchedule, ...upperMatches, ...lowerMatches];
      logs.unshift({
        week: startW,
        year: state.year,
        message: `🔀 ${region.name} Stage 2 再編！上位「登竜門グループ」・下位「涅槃グループ」が開幕！`,
        type: 'INFO',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: startW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }

    // SBL スイスステージ次節生成 (3勝突破 / 3敗脱落)
    if (
      format === 'BO3_SWISS' &&
      !nextSchedule.some((m) => isPlayoff(m))
    ) {
      const activeSwiss = getSortedClubs(sameTierClubs()).filter(
        (c) => c.splitWins < 3 && c.splitLosses < 3
      );
      const swissPlayedInThisSplit = nextSchedule.filter((m) => isRegular(m)).length;
      if (activeSwiss.length >= 2 && swissPlayedInThisSplit < sameTierClubs().length * 2.5) {
        const nextW = state.currentWeek + 1;
        const newMatches: ScheduledMatch[] = [];
        for (let i = 0; i + 1 < activeSwiss.length; i += 2) {
          newMatches.push(
            makeMatch(nextW, `${region.name} Split ${splitNum} スイスステージ次節`, activeSwiss[i].id, activeSwiss[i + 1].id, 'Bo3', region.isAlwaysHardFearless)
          );
        }
        if (newMatches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
          nextSchedule = [...nextSchedule, ...newMatches];
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
          };
        } else {
          // プレイヤーが既に3勝突破or3敗敗退済みなら残りのAIスイス戦も消化してプレイオフへ
          for (const m of newMatches) {
            nextSchedule.push(simulateMatchInPlace(m, nextClubs, state, true));
          }
        }
      }
    }

    const finishSplit = () => {
      settleSplitFinancesAndCP(state, nextClubs, logs, splitNum, nextSchedule);
      if (splitNum === 1) {
        return startSpringClashPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
      if (splitNum === 2) {
        return startMsiPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
      return startPromotionOrNationsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    };

    // ========================================================================
    // Tier 1 リージョン固有プレイオフ (PDF準拠) — Tier 2/3 は汎用4チームSE
    // ========================================================================
    const t1PoRes = advanceTier1Playoff(
      state,
      splitNum,
      nextClubs,
      nextSchedule,
      logs,
      () => simulateOtherLeaguesSplit(nextClubs, pClub.regionId, pClub.tier, splitNum === 2 ? 18 : 14)
    );
    nextSchedule = t1PoRes.schedule;
    if (t1PoRes.handled) {
      if (t1PoRes.nextState) return t1PoRes.nextState;
      if (t1PoRes.finished) return finishSplit();
    }

    // 他リージョン汎用 プレイオフ準決勝チェック
    const sfMatches = nextSchedule.filter((m) =>
      m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝`)
    );

    if (sfMatches.length === 0) {
      simulateOtherLeaguesSplit(nextClubs, pClub.regionId, pClub.tier, splitNum === 2 ? 18 : 14);
      const myLeague = getSortedClubs(sameTierClubs());
      if (myLeague.length >= 4) {
        const nextW = state.currentWeek + 1;
        const sf1 = makeMatch(nextW, `${region.name} Split ${splitNum} プレイオフ準決勝 SF1 (Bo5)`, myLeague[0].id, myLeague[3].id, 'Bo5', region.isAlwaysHardFearless);
        const sf2 = makeMatch(nextW, `${region.name} Split ${splitNum} プレイオフ準決勝 SF2 (Bo5)`, myLeague[1].id, myLeague[2].id, 'Bo5', region.isAlwaysHardFearless);
        const myRank = myLeague.findIndex((c) => c.id === pClub.id) + 1;
        if (myRank >= 1 && myRank <= 4) {
          nextSchedule.push(sf1, sf2);
          logs.unshift({
            week: nextW,
            year: state.year,
            message: `🏆 ${pClub.name}（${myRank}位）が Split ${splitNum} プレイオフ準決勝（Bo5）へ進出！`,
            type: 'AWARD',
          });
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
            newsLog: logs,
          };
        } else {
          // プレイヤー圏外ならAIプレイオフをバックグラウンド消化
          const doneSf1 = simulateMatchInPlace(sf1, nextClubs, state, false);
          const doneSf2 = simulateMatchInPlace(sf2, nextClubs, state, false);
          const fin = makeMatch(
            nextW + 1,
            `${region.name} Split ${splitNum} プレイオフ決勝 (Bo5)`,
            doneSf1.winnerClubId!,
            doneSf2.winnerClubId!,
            'Bo5',
            region.isAlwaysHardFearless
          );
          const doneFin = simulateMatchInPlace(fin, nextClubs, state, false);
          nextSchedule.push(doneSf1, doneSf2, doneFin);
          logs.unshift({
            week: state.currentWeek,
            year: state.year,
            message: `🏅 Split ${splitNum} プレイオフ結果: ${nextClubs[doneFin.winnerClubId!]?.name ?? ''} が優勝！`,
            type: 'INFO',
          });
          return finishSplit();
        }
      }
      return finishSplit();
    }

    // 準決勝が未消化なら次ターン
    const playerSfRemaining = sfMatches.filter(
      (m) => !m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerSfRemaining.length > 0) {
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: state.currentWeek + 1,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    // 残りのAI準決勝を消化
    nextSchedule = nextSchedule.map((m) =>
      !m.isCompleted && m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝`)
        ? simulateMatchInPlace(m, nextClubs, state, false)
        : m
    );

    const finalMatch = nextSchedule.find((m) =>
      m.competitionName.includes(`Split ${splitNum} プレイオフ決勝`)
    );
    if (!finalMatch) {
      const sf1 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝 SF1`));
      const sf2 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝 SF2`));
      if (sf1?.winnerClubId && sf2?.winnerClubId) {
        const nextW = state.currentWeek + 1;
        const fin = makeMatch(
          nextW,
          `${region.name} Split ${splitNum} プレイオフ決勝 (Bo5)`,
          sf1.winnerClubId,
          sf2.winnerClubId,
          'Bo5',
          region.isAlwaysHardFearless
        );
        if (fin.homeClubId === pClub.id || fin.awayClubId === pClub.id) {
          nextSchedule.push(fin);
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
          };
        } else {
          const doneFin = simulateMatchInPlace(fin, nextClubs, state, false);
          nextSchedule.push(doneFin);
          return finishSplit();
        }
      }
      return finishSplit();
    }

    if (!finalMatch.isCompleted && (finalMatch.homeClubId === pClub.id || finalMatch.awayClubId === pClub.id)) {
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: state.currentWeek + 1,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    return finishSplit();
  }

  // ==========================================================================
  // 3. SPRING_CLASH
  // ==========================================================================
  if (state.currentPhase === 'SPRING_CLASH') {
    if (state.phaseMaxTurns === 5) {
      if (state.currentWeek < 5) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      return transitionToSplit(state, 2, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    const playerRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && m.competitionName.includes('Spring Clash') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: advanceAiGroupStandings(nextActiveIntl, nextClubs, pClub.id, state.currentWeek),
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'Spring Clash' && nextActiveIntl.step === 1) {
      const piDone = nextSchedule.filter(
        (m) => m.competitionName.includes('Spring Clash STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = piDone.filter((m) => m.winnerClubId === pClub.id).length;
      const piRes = makeIntlStandings(
        nextActiveIntl.standings.filter((s) => s.group.includes('Play-In')).map((s) => nextClubs[s.clubId]).filter(Boolean),
        'Play-In',
        5,
        2,
        nextClubs,
        pClub.id,
        wins,
        piDone.length - wins
      );
      const playerQualifiedPi = piRes.find((e) => e.clubId === pClub.id)?.status === 'QUALIFIED';
      if (playerQualifiedPi) {
        const majorDirect = nextActiveIntl.standings
          .filter((s) => s.group.includes('メイングループ直行'))
          .map((s) => nextClubs[s.clubId])
          .filter(Boolean);
        const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const exemptMinors = piQualified.map((c) => c.regionId).slice(0, 2);
        nextBonuses = {
          ...nextBonuses,
          msiExemptMinorRegions: Array.from(new Set([...nextBonuses.msiExemptMinorRegions, ...exemptMinors])).slice(0, 2),
        };
        const main8 = Array.from(new Set([...majorDirect, ...piQualified, pClub]));
        const [grpA, grpB] = drawGroupsWithRegionAvoidance(main8, 2);
        const myGrp = grpA.some((c) => c.id === pClub.id) ? grpA : grpB;
        const gOpps = myGrp.filter((c) => c.id !== pClub.id).slice(0, 3);
        const nextW = state.currentWeek + 1;
        gOpps.forEach((gOpp, idx) => {
          nextSchedule.push(
            makeMatch(nextW + idx, `Spring Clash STEP2 メイングループ第${idx + 1}戦 (Bo3)`, pClub.id, gOpp.id, 'Bo3', false)
          );
        });
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 2,
          stepLabel: 'STEP 2: メイングループ (8チーム→4強突破)',
          standings: [
            ...grpA.map((c) => ({ clubId: c.id, group: 'Group A (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
            ...grpB.map((c) => ({ clubId: c.id, group: 'Group B (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ],
        };
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `🎉 ${pClub.name} が Spring Clash プレイイン突破！メイングループ (Bo3) へ進出！`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          internationalBonuses: nextBonuses,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Spring Clash プレイインで敗退しました。`, type: 'INFO' });
      const clashParticipants = nextActiveIntl.standings.map((s) => nextClubs[s.clubId]).filter(Boolean);
      if (clashParticipants.length > 0) {
        recordIntlHistory(nextHistory, simulateBackgroundTournament('Spring Clash', state.year, clashParticipants, state, true));
      }
      return transitionToSplit(state, 2, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'Spring Clash' && nextActiveIntl.step === 2) {
      const grpDone = nextSchedule.filter(
        (m) => m.competitionName.includes('Spring Clash STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = grpDone.filter((m) => m.winnerClubId === pClub.id).length;
      const losses = grpDone.length - wins;

      const gAClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Group A')).map((s) => nextClubs[s.clubId]).filter(Boolean);
      const gBClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Group B')).map((s) => nextClubs[s.clubId]).filter(Boolean);
      const playerInA = gAClubs.some((c) => c.id === pClub.id);
      const resA = makeIntlStandings(gAClubs, 'Group A (Bo3)', 3, 2, nextClubs, pClub.id, playerInA ? wins : undefined, playerInA ? losses : undefined);
      const resB = makeIntlStandings(gBClubs, 'Group B (Bo3)', 3, 2, nextClubs, pClub.id, !playerInA ? wins : undefined, !playerInA ? losses : undefined);
      const playerQualifiedGrp = [...resA, ...resB].find((e) => e.clubId === pClub.id)?.status === 'QUALIFIED';

      if (playerQualifiedGrp) {
        const qA = resA.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const qB = resB.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const fallbackPool = Object.values(nextClubs).filter((c) => c.tier === 1 && c.id !== pClub.id);
        const a1 = qA[0] ?? (playerInA ? pClub : fallbackPool[0]);
        const a2 = qA[1] ?? fallbackPool[1] ?? a1;
        const b1 = qB[0] ?? (!playerInA ? pClub : fallbackPool[2]);
        const b2 = qB[1] ?? fallbackPool[3] ?? b1;

        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, 'Spring Clash STEP3 プレイオフ準決勝 SF1 (Bo5)', a1.id, b2.id, 'Bo5', true),
          makeMatch(nextW, 'Spring Clash STEP3 プレイオフ準決勝 SF2 (Bo5)', b1.id, a2.id, 'Bo5', true)
        );
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 3,
          stepLabel: 'STEP 3: プレイオフ (4強トーナメント Bo5 ハードフィアレス)',
          isHardFearless: true,
          standings: [...resA, ...resB],
        };
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `🏆 ${pClub.name} が Spring Clash グループを突破し、STEP3 プレイオフ（4強トーナメント）へ進出！`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Spring Clash メイングループで敗退しました。`, type: 'INFO' });
      const clashParticipants = nextActiveIntl.standings.map((s) => nextClubs[s.clubId]).filter(Boolean);
      if (clashParticipants.length > 0) {
        recordIntlHistory(nextHistory, simulateBackgroundTournament('Spring Clash', state.year, clashParticipants, state, true));
      }
      return transitionToSplit(state, 2, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'Spring Clash' && nextActiveIntl.step === 3) {
      // AI側の準決勝が未消化なら消化
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Spring Clash STEP3 プレイオフ準決勝')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const sf1 = nextSchedule.find((m) => m.competitionName.includes('Spring Clash STEP3 プレイオフ準決勝 SF1'));
      const sf2 = nextSchedule.find((m) => m.competitionName.includes('Spring Clash STEP3 プレイオフ準決勝 SF2'));
      const clashFinal = nextSchedule.find((m) => m.competitionName.includes('Spring Clash 決勝'));

      if (!clashFinal && sf1?.winnerClubId && sf2?.winnerClubId) {
        const nextW = state.currentWeek + 1;
        const fin = makeMatch(nextW, 'Spring Clash 決勝 (Bo5)', sf1.winnerClubId, sf2.winnerClubId, 'Bo5', true);
        const playerWonSf = sf1.winnerClubId === pClub.id || sf2.winnerClubId === pClub.id;
        if (playerWonSf) {
          nextSchedule.push(fin);
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            internationalBonuses: nextBonuses,
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
          };
        } else {
          nextSchedule.push(simulateMatchInPlace(fin, nextClubs, state, false));
        }
      }
      const doneFinal = nextSchedule.find((m) => m.competitionName.includes('Spring Clash 決勝'));
      if (doneFinal?.isCompleted && doneFinal.winnerClubId) {
        const champ = nextClubs[doneFinal.winnerClubId];
        const runnerUpId = doneFinal.winnerClubId === doneFinal.homeClubId ? doneFinal.awayClubId : doneFinal.homeClubId;
        const runnerUp = nextClubs[runnerUpId];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_Spring_Clash`,
          year: state.year,
          name: 'Spring Clash',
          championClubId: champ?.id ?? doneFinal.winnerClubId,
          championName: champ?.name ?? '',
          runnerUpName: runnerUp?.name ?? '',
          top8ClubIds: Array.from(
            new Set([
              doneFinal.homeClubId,
              doneFinal.awayClubId,
              sf1?.homeClubId,
              sf1?.awayClubId,
              sf2?.homeClubId,
              sf2?.awayClubId,
            ].filter((id): id is string => Boolean(id)))
          ),
        });
        const finalistRegions = [doneFinal.homeClubId, doneFinal.awayClubId, sf1?.homeClubId, sf1?.awayClubId, sf2?.homeClubId, sf2?.awayClubId]
          .map((cid) => (cid ? nextClubs[cid]?.regionId : undefined))
          .filter((r): r is RegionId => Boolean(r && REGIONS[r].category === 'MAJOR'));
        nextBonuses = {
          ...nextBonuses,
          msiExemptMajorRegions: Array.from(new Set([...nextBonuses.msiExemptMajorRegions, ...finalistRegions])).slice(0, 2),
        };
      }
      // 賞金精算
      if (clashFinal?.isCompleted) {
        const prize = clashFinal.winnerClubId === pClub.id ? 40000 : 25000;
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (clashFinal.winnerClubId === pClub.id ? 50 : 30)),
        };
        logs.unshift({ week: state.currentWeek, year: state.year, message: `💰 Spring Clash 賞金 +${prize.toLocaleString()} Cr を獲得！`, type: 'FINANCE' });
      } else if (sf1?.isCompleted || sf2?.isCompleted) {
        nextClubs[pClub.id] = { ...nextClubs[pClub.id], funds: nextClubs[pClub.id].funds + 15000 };
        logs.unshift({ week: state.currentWeek, year: state.year, message: `💰 Spring Clash ベスト4賞金 +15,000 Cr を獲得！`, type: 'FINANCE' });
      }
    }

    return transitionToSplit(state, 2, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 4. MSI
  // ==========================================================================
  if (state.currentPhase === 'MSI') {
    if (state.phaseMaxTurns === 5) {
      if (state.currentWeek < 5) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    const playerRemaining = nextSchedule.filter(
      (m) =>
        !m.isCompleted &&
        (m.competitionName.includes('MSI') || m.competitionName.includes('Tier 2 Cup')) &&
        (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: advanceAiGroupStandings(nextActiveIntl, nextClubs, pClub.id, state.currentWeek),
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    // Tier 2 Cup 進行処理
    if (nextActiveIntl?.name === 'Tier 2 Cup' && nextActiveIntl.step === 1) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP1')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const findT2S1 = (kw: string) =>
        nextSchedule.find((m) => m.competitionName.includes('Tier 2 Cup STEP1') && m.competitionName.includes(kw));
      const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
      const r1a = findT2S1('R1-A');
      const r1b = findT2S1('R1-B');
      if (r1a?.winnerClubId && r1b?.winnerClubId && !findT2S1('WB決勝')) {
        const nextW = state.currentWeek + 1;
        const wb = makeMatch(nextW, 'Tier 2 Cup STEP1 グループWB決勝 (Bo3)', r1a.winnerClubId, r1b.winnerClubId, 'Bo3', false);
        const lb = makeMatch(nextW, 'Tier 2 Cup STEP1 グループLB1 (Bo3)', loserOf(r1a), loserOf(r1b), 'Bo3', false);
        nextSchedule.push(wb, lb);
        if ([wb, lb].some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP1') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }
      const wb = findT2S1('WB決勝');
      const lb = findT2S1('LB1');
      if (wb?.winnerClubId && lb?.winnerClubId && !findT2S1('敗者復活')) {
        const nextW = state.currentWeek + 1;
        const dec = makeMatch(nextW, 'Tier 2 Cup STEP1 グループ敗者復活戦 (Bo3)', loserOf(wb), lb.winnerClubId, 'Bo3', false);
        nextSchedule.push(dec);
        if (dec.homeClubId === pClub.id || dec.awayClubId === pClub.id) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(dec, nextClubs, state, false);
      }
      const dec = findT2S1('敗者復活');
      if (wb?.winnerClubId && dec?.winnerClubId) {
        const myQual = [wb.winnerClubId, dec.winnerClubId];
        if (!myQual.includes(pClub.id)) {
          logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Tier 2 Cup グループステージで敗退しました。`, type: 'INFO' });
          return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
        }
        const myGrpName = nextActiveIntl.standings.find((s) => s.clubId === pClub.id)?.group;
        const otherGrpNames = Array.from(new Set(nextActiveIntl.standings.map((s) => s.group))).filter((g) => g !== myGrpName);
        const qual12: Club[] = myQual.map((id) => nextClubs[id]).filter(Boolean);
        for (const gn of otherGrpNames) {
          const gClubs = nextActiveIntl.standings.filter((s) => s.group === gn).map((s) => nextClubs[s.clubId]).filter(Boolean);
          const gRes = makeIntlStandings(gClubs, gn, 3, 2, nextClubs, pClub.id);
          gRes.filter((e) => e.status === 'QUALIFIED').forEach((e) => {
            if (nextClubs[e.clubId]) qual12.push(nextClubs[e.clubId]);
          });
        }
        const groups4 = drawGroupsWithRegionAvoidance(qual12.slice(0, 12), 4);
        const grpLabels = ['STEP2 Group A (3チームBo3)', 'STEP2 Group B (3チームBo3)', 'STEP2 Group C (3チームBo3)', 'STEP2 Group D (3チームBo3)'];
        const myGrp3 = groups4.find((g) => g.some((c) => c.id === pClub.id)) ?? groups4[0];
        const opps = myGrp3.filter((c) => c.id !== pClub.id);
        const nextW = state.currentWeek + 1;
        opps.forEach((opp, idx) => {
          nextSchedule.push(makeMatch(nextW + idx, `Tier 2 Cup STEP2 グループ第${idx + 1}戦 (Bo3)`, pClub.id, opp.id, 'Bo3', false));
        });
        if (opps.length === 2) {
          nextSchedule.push(makeMatch(nextW, 'Tier 2 Cup STEP2 グループAI戦 (Bo3)', opps[0].id, opps[1].id, 'Bo3', false));
        }
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `🎉 ${pClub.name} が Tier 2 Cup STEP1 を突破！STEP2（3チーム×4組総当たり）へ進出！`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: {
            ...nextActiveIntl,
            step: 2,
            stepLabel: 'STEP 2: 2次グループ (3×4組 Bo3総当たり → 各組上位2チーム突破)',
            standings: groups4.flatMap((g, idx) =>
              g.map((c) => ({ clubId: c.id, group: grpLabels[idx], wins: 0, losses: 0, status: 'PLAYING' as const }))
            ),
          },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
    }

    if (nextActiveIntl?.name === 'Tier 2 Cup' && nextActiveIntl.step === 2) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP2')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const grpDone = nextSchedule.filter((m) => m.competitionName.includes('Tier 2 Cup STEP2') && m.isCompleted);
      const myGrpName = nextActiveIntl.standings.find((s) => s.clubId === pClub.id)?.group;
      const myGrpClubs = nextActiveIntl.standings.filter((s) => s.group === myGrpName).map((s) => nextClubs[s.clubId]).filter(Boolean);

      // 3チーム総当たりの勝敗＋セット得失差＋プレステージ順で順位確定（1-1三つ巴対応）
      const myTable = myGrpClubs.map((c) => {
        const ms = grpDone.filter((m) => m.homeClubId === c.id || m.awayClubId === c.id);
        let wins = 0;
        let losses = 0;
        let gameDiff = 0;
        for (const m of ms) {
          if (m.winnerClubId === c.id) wins += 1;
          else losses += 1;
          const myS = m.homeClubId === c.id ? m.homeScore ?? 0 : m.awayScore ?? 0;
          const opS = m.homeClubId === c.id ? m.awayScore ?? 0 : m.homeScore ?? 0;
          gameDiff += myS - opS;
        }
        return { club: c, wins, losses, gameDiff };
      }).sort((a, b) => b.wins - a.wins || b.gameDiff - a.gameDiff || b.club.clubPrestige - a.club.clubPrestige);

      const myRank = myTable.findIndex((x) => x.club.id === pClub.id) + 1;
      if (myRank >= 3 || myRank === 0) {
        logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Tier 2 Cup 2次グループ3位で敗退しました。`, type: 'INFO' });
        return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }

      const otherGrpNames = Array.from(new Set(nextActiveIntl.standings.map((s) => s.group))).filter((g) => g !== myGrpName);
      const top8: Club[] = [myTable[0].club, myTable[1].club];
      for (const gn of otherGrpNames) {
        const gClubs = nextActiveIntl.standings.filter((s) => s.group === gn).map((s) => nextClubs[s.clubId]).filter(Boolean);
        const gRes = makeIntlStandings(gClubs, gn, 2, 2, nextClubs, pClub.id);
        gRes.filter((e) => e.status === 'QUALIFIED').forEach((e) => {
          if (nextClubs[e.clubId]) top8.push(nextClubs[e.clubId]);
        });
      }

      const b = top8.slice(0, 8);
      const nextW = state.currentWeek + 1;
      const ubR1 = [
        makeMatch(nextW, 'Tier 2 Cup STEP3 UB1 (Bo3)', b[0].id, b[7].id, 'Bo3', false),
        makeMatch(nextW, 'Tier 2 Cup STEP3 UB2 (Bo3)', b[1].id, b[6].id, 'Bo3', false),
        makeMatch(nextW, 'Tier 2 Cup STEP3 UB3 (Bo3)', b[2].id, b[5].id, 'Bo3', false),
        makeMatch(nextW, 'Tier 2 Cup STEP3 UB4 (Bo3)', b[3].id, b[4].id, 'Bo3', false),
      ];
      nextSchedule.push(...ubR1);
      logs.unshift({
        week: nextW,
        year: state.year,
        message: `🏆 ${pClub.name} が Tier 2 Cup 8強ダブルエリミネーション進出！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: {
          ...nextActiveIntl,
          step: 3,
          stepLabel: 'STEP 3: ファイナル8 ダブルエリミネーション (Bo3 / 決勝Bo5)',
          standings: b.map((c) => ({ clubId: c.id, group: 'STEP 3 8強DE', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        },
        currentWeek: nextW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }

    if (nextActiveIntl?.name === 'Tier 2 Cup' && nextActiveIntl.step === 3) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP3')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const findT2 = (kw: string) =>
        nextSchedule.find((m) => m.competitionName.includes('Tier 2 Cup STEP3') && m.competitionName.includes(kw));
      const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
      const hasP = (ms: ScheduledMatch[]) => ms.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id);

      const ub1 = findT2('UB1'), ub2 = findT2('UB2'), ub3 = findT2('UB3'), ub4 = findT2('UB4');
      if (ub1?.winnerClubId && ub2?.winnerClubId && ub3?.winnerClubId && ub4?.winnerClubId && !findT2('UB準決勝')) {
        const nextW = state.currentWeek + 1;
        const r2 = [
          makeMatch(nextW, 'Tier 2 Cup STEP3 UB準決勝 SF1 (Bo3)', ub1.winnerClubId, ub4.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'Tier 2 Cup STEP3 UB準決勝 SF2 (Bo3)', ub2.winnerClubId, ub3.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'Tier 2 Cup STEP3 LB R1-1 (Bo3)', loserOf(ub1), loserOf(ub4), 'Bo3', false),
          makeMatch(nextW, 'Tier 2 Cup STEP3 LB R1-2 (Bo3)', loserOf(ub2), loserOf(ub3), 'Bo3', false),
        ];
        nextSchedule.push(...r2);
        if (hasP(r2)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP3') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const ubSf1 = findT2('UB準決勝 SF1'), ubSf2 = findT2('UB準決勝 SF2');
      const lb1a = findT2('LB R1-1'), lb1b = findT2('LB R1-2');
      if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && lb1a?.winnerClubId && lb1b?.winnerClubId && !findT2('LB R2-1')) {
        const nextW = state.currentWeek + 1;
        const r3 = [
          makeMatch(nextW, 'Tier 2 Cup STEP3 LB R2-1 (Bo3)', loserOf(ubSf1), lb1b.winnerClubId, 'Bo3', false),
          makeMatch(nextW, 'Tier 2 Cup STEP3 LB R2-2 (Bo3)', loserOf(ubSf2), lb1a.winnerClubId, 'Bo3', false),
        ];
        nextSchedule.push(...r3);
        if (hasP(r3)) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Tier 2 Cup STEP3') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const lbR2a = findT2('LB R2-1'), lbR2b = findT2('LB R2-2');
      if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && !findT2('UB決勝')) {
        const nextW = state.currentWeek + 1;
        const mUbFin = makeMatch(nextW, 'Tier 2 Cup STEP3 UB決勝 (Bo3)', ubSf1.winnerClubId, ubSf2.winnerClubId, 'Bo3', false);
        nextSchedule.push(mUbFin);
        if (hasP([mUbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mUbFin, nextClubs, state, false);
      }

      if (lbR2a?.winnerClubId && lbR2b?.winnerClubId && !findT2('LB準決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbSf = makeMatch(nextW, 'Tier 2 Cup STEP3 LB準決勝 (Bo3)', lbR2a.winnerClubId, lbR2b.winnerClubId, 'Bo3', false);
        nextSchedule.push(mLbSf);
        if (hasP([mLbSf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbSf, nextClubs, state, false);
      }

      const ubFin = findT2('UB決勝');
      const lbSf = findT2('LB準決勝');
      if (ubFin?.winnerClubId && lbSf?.winnerClubId && !findT2('LB決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbFin = makeMatch(nextW, 'Tier 2 Cup STEP3 LB決勝 (Bo3)', loserOf(ubFin), lbSf.winnerClubId, 'Bo3', false);
        nextSchedule.push(mLbFin);
        if (hasP([mLbFin])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbFin, nextClubs, state, false);
      }

      const lbFin = findT2('LB決勝');
      if (ubFin?.winnerClubId && lbFin?.winnerClubId && !findT2('グランドファイナル')) {
        const nextW = state.currentWeek + 1;
        const mGf = makeMatch(nextW, 'Tier 2 Cup STEP3 グランドファイナル (Bo5)', ubFin.winnerClubId, lbFin.winnerClubId, 'Bo5', false);
        nextSchedule.push(mGf);
        if (hasP([mGf])) return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
      }

      const gf = findT2('グランドファイナル');
      if (gf?.isCompleted && gf.winnerClubId) {
        const champ = nextClubs[gf.winnerClubId];
        const runnerUpId = loserOf(gf);
        const runnerUp = nextClubs[runnerUpId];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_Tier2Cup`,
          year: state.year,
          name: 'Tier 2 Cup',
          championClubId: champ?.id ?? gf.winnerClubId,
          championName: champ?.name ?? '',
          runnerUpName: runnerUp?.name ?? '',
          top8ClubIds: nextActiveIntl.standings.slice(0, 8).map((s) => s.clubId),
        });

        let prize = 6000;
        let cpBonus = 8;
        if (gf.winnerClubId === pClub.id) { prize = 25000; cpBonus = 50; }
        else if (runnerUpId === pClub.id) { prize = 16000; cpBonus = 35; }
        else if (lbFin && loserOf(lbFin) === pClub.id) { prize = 12000; cpBonus = 25; }
        else if (lbSf && loserOf(lbSf) === pClub.id) { prize = 10000; cpBonus = 18; }
        else if ((lbR2a && loserOf(lbR2a) === pClub.id) || (lbR2b && loserOf(lbR2b) === pClub.id)) { prize = 8000; cpBonus = 12; }

        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          championshipPoints: nextClubs[pClub.id].championshipPoints + cpBonus,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (gf.winnerClubId === pClub.id ? 40 : 20)),
        };
        const nextInv: Partial<Record<ItemId, number>> = { ...(state.inventory ?? {}) };
        let itemMsg = '';
        if (gf.winnerClubId === pClub.id) {
          nextInv.GOLD_AWAKEN_SCROLL = (nextInv.GOLD_AWAKEN_SCROLL ?? 0) + 1;
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 優勝報酬: 覚醒の秘伝書×1・精密査定レポート×1！';
        } else if (runnerUpId === pClub.id) {
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 準優勝報酬: 精密査定レポート×1！';
        }
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `💰 Tier 2 Cup 終了（優勝: ${champ?.name ?? ''}）！賞金 +${prize.toLocaleString()} Cr / +${cpBonus} CP を獲得！${itemMsg}`,
          type: 'FINANCE',
        });
        return transitionToSplit({ ...state, inventory: nextInv }, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
      return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 1) {
      const piDone = nextSchedule.filter(
        (m) => m.competitionName.includes('MSI STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = piDone.filter((m) => m.winnerClubId === pClub.id).length;
      const piClubs = nextActiveIntl.standings
        .filter((s) => s.group.includes('Play-In'))
        .map((s) => nextClubs[s.clubId])
        .filter(Boolean);
      const piRes = makeIntlStandings(piClubs, 'Play-In', 7, 6, nextClubs, pClub.id, wins, piDone.length - wins);
      const playerQualifiedPi = piRes.find((e) => e.clubId === pClub.id)?.status === 'QUALIFIED';
      if (playerQualifiedPi) {
        const directClubs = nextActiveIntl.standings
          .filter((s) => s.group.includes('直行'))
          .map((s) => nextClubs[s.clubId])
          .filter(Boolean);
        const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const swiss16 = Array.from(new Set([...directClubs, ...piQualified, pClub])).slice(0, 16);
        const opp1 = swiss16.find((c) => c.id !== pClub.id) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, 'MSI STEP2 スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false)
        );
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 2,
          stepLabel: 'STEP 2: メイン・スイスステージ (16チーム: 3勝突破 / 3敗脱落)',
          standings: swiss16.map((c) => ({ clubId: c.id, group: 'Main Swiss (16チーム→8突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        };
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `🎉 ${pClub.name} が MSI プレイイン突破！STEP2 メイン・スイスステージへ進出！`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は MSI プレイインで敗退しました。`, type: 'INFO' });
      return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 2) {
      // 今ラウンドのプレイヤー試合結果を取り込み、他スイス組も1節進める
      const updatedStandings = nextActiveIntl.standings.map((e) => ({ ...e }));
      const pDone = nextSchedule
        .filter((m) => m.competitionName.includes('MSI STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id))
        .sort((a, b) => a.week - b.week);
      const latestP = pDone[pDone.length - 1];

      if (latestP) {
        const oppId = latestP.homeClubId === pClub.id ? latestP.awayClubId : latestP.homeClubId;
        const pWins = pDone.filter((m) => m.winnerClubId === pClub.id).length;
        const pLosses = pDone.length - pWins;
        for (const e of updatedStandings) {
          if (e.clubId === pClub.id) {
            e.wins = pWins;
            e.losses = pLosses;
          }
        }
        // 他の進行中スイスチームを2人ずつ対戦させて1節進める
        const otherPlaying = updatedStandings
          .filter((e) => e.status === 'PLAYING' && e.clubId !== pClub.id && e.clubId !== oppId)
          .sort((a, b) => (b.wins - b.losses) - (a.wins - a.losses));
        for (let i = 0; i + 1 < otherPlaying.length; i += 2) {
          const a = otherPlaying[i];
          const b = otherPlaying[i + 1];
          const presA = nextClubs[a.clubId]?.clubPrestige ?? 70;
          const presB = nextClubs[b.clubId]?.clubPrestige ?? 70;
          const probA = Math.max(0.2, Math.min(0.8, 0.5 + (presA - presB) / 40));
          if (Math.random() < probA) {
            a.wins += 1;
            b.losses += 1;
          } else {
            b.wins += 1;
            a.losses += 1;
          }
        }
        for (const e of updatedStandings) {
          if (e.wins >= 3) e.status = 'QUALIFIED';
          else if (e.losses >= 3) e.status = 'ELIMINATED';
        }
      }

      const pEntry = updatedStandings.find((e) => e.clubId === pClub.id);
      if (pEntry && pEntry.status === 'PLAYING') {
        const playedOpps = new Set(
          pDone.map((m) => (m.homeClubId === pClub.id ? m.awayClubId : m.homeClubId))
        );
        const candidates = updatedStandings
          .filter((e) => e.status === 'PLAYING' && e.clubId !== pClub.id)
          .sort((a, b) => Math.abs((a.wins - a.losses) - (pEntry.wins - pEntry.losses)) - Math.abs((b.wins - b.losses) - (pEntry.wins - pEntry.losses)));
        const nextOppEntry = candidates.find((e) => !playedOpps.has(e.clubId)) ?? candidates[0];
        if (nextOppEntry) {
          const isDecider = pEntry.wins === 2 || pEntry.losses === 2;
          const fmt: SeriesFormat = isDecider ? 'Bo3' : 'Bo1';
          const roundNum = pEntry.wins + pEntry.losses + 1;
          const nextW = state.currentWeek + 1;
          nextSchedule.push(
            makeMatch(nextW, `MSI STEP2 スイス第${roundNum}戦 (${fmt})`, pClub.id, nextOppEntry.clubId, fmt, false)
          );
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            activeInternational: {
              ...nextActiveIntl,
              standings: updatedStandings,
            },
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
          };
        }
      }

      // プレイヤーが3敗で敗退
      if (!pEntry || pEntry.status === 'ELIMINATED') {
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `😢 ${pClub.name} は MSI スイスステージ (${pEntry?.wins ?? 0}勝${pEntry?.losses ?? 3}敗) で敗退しました。`,
          type: 'INFO',
        });
        return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }

      // プレイヤーが3勝突破！残りのスイス組を完了させて8チームを決定し、STEP3 8チームDEへ
      let guard = 0;
      while (updatedStandings.filter((e) => e.status === 'QUALIFIED').length < 8 && guard < 10) {
        guard++;
        const rem = updatedStandings
          .filter((e) => e.status === 'PLAYING')
          .sort((a, b) => (b.wins - b.losses) - (a.wins - a.losses));
        if (rem.length < 2) break;
        for (let i = 0; i + 1 < rem.length; i += 2) {
          const a = rem[i];
          const b = rem[i + 1];
          const presA = nextClubs[a.clubId]?.clubPrestige ?? 70;
          const presB = nextClubs[b.clubId]?.clubPrestige ?? 70;
          if (Math.random() < Math.max(0.2, Math.min(0.8, 0.5 + (presA - presB) / 40))) {
            a.wins += 1;
            b.losses += 1;
          } else {
            b.wins += 1;
            a.losses += 1;
          }
          if (a.wins >= 3) a.status = 'QUALIFIED';
          else if (a.losses >= 3) a.status = 'ELIMINATED';
          if (b.wins >= 3) b.status = 'QUALIFIED';
          else if (b.losses >= 3) b.status = 'ELIMINATED';
        }
      }

      const qualified8 = updatedStandings
        .filter((e) => e.status === 'QUALIFIED')
        .sort((a, b) => a.losses - b.losses || (nextClubs[b.clubId]?.clubPrestige ?? 0) - (nextClubs[a.clubId]?.clubPrestige ?? 0))
        .map((e) => nextClubs[e.clubId])
        .filter(Boolean)
        .slice(0, 8);
      while (qualified8.length < 8) {
        const extra = Object.values(nextClubs).find((c) => c.tier === 1 && !qualified8.some((q) => q.id === c.id));
        if (!extra) break;
        qualified8.push(extra);
      }

      const nextW = state.currentWeek + 1;
      const qfMatches = [
        makeMatch(nextW, 'MSI STEP3 UB準々決勝 QF1 (Bo5)', qualified8[0].id, qualified8[7].id, 'Bo5', true),
        makeMatch(nextW, 'MSI STEP3 UB準々決勝 QF2 (Bo5)', qualified8[3].id, qualified8[4].id, 'Bo5', true),
        makeMatch(nextW, 'MSI STEP3 UB準々決勝 QF3 (Bo5)', qualified8[1].id, qualified8[6].id, 'Bo5', true),
        makeMatch(nextW, 'MSI STEP3 UB準々決勝 QF4 (Bo5)', qualified8[2].id, qualified8[5].id, 'Bo5', true),
      ];
      nextSchedule.push(...qfMatches);
      logs.unshift({
        week: nextW,
        year: state.year,
        message: `🏆 ${pClub.name} が MSI スイスステージを ${pEntry.wins}勝${pEntry.losses}敗で突破！STEP3 8チーム・ダブルエリミネーションへ進出！`,
        type: 'AWARD',
      });
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: {
          ...nextActiveIntl,
          step: 3,
          stepLabel: 'STEP 3: ノックアウトステージ (8チームDE Bo5 ハードフィアレス)',
          isHardFearless: true,
          standings: updatedStandings,
        },
        currentWeek: nextW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 3) {
      // STEP 3: 8チーム・ダブルエリミネーション (Bo5 ハードフィアレス)
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('MSI STEP3')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const findMsi = (tag: string) => nextSchedule.find((m) => m.competitionName.includes(`MSI STEP3 ${tag}`));
      const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
      const hasP = (arr: ScheduledMatch[]) => arr.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id);

      const qf1 = findMsi('UB準々決勝 QF1');
      const qf2 = findMsi('UB準々決勝 QF2');
      const qf3 = findMsi('UB準々決勝 QF3');
      const qf4 = findMsi('UB準々決勝 QF4');

      // UB SF & LB R1
      if (qf1?.winnerClubId && qf2?.winnerClubId && qf3?.winnerClubId && qf4?.winnerClubId && !findMsi('UB準決勝 SF1')) {
        const nextW = state.currentWeek + 1;
        const roundMatches = [
          makeMatch(nextW, 'MSI STEP3 UB準決勝 SF1 (Bo5)', qf1.winnerClubId, qf2.winnerClubId, 'Bo5', true),
          makeMatch(nextW, 'MSI STEP3 UB準決勝 SF2 (Bo5)', qf3.winnerClubId, qf4.winnerClubId, 'Bo5', true),
          makeMatch(nextW, 'MSI STEP3 LB 1回戦 R1-A (Bo5)', loserOf(qf1), loserOf(qf2), 'Bo5', true),
          makeMatch(nextW, 'MSI STEP3 LB 1回戦 R1-B (Bo5)', loserOf(qf3), loserOf(qf4), 'Bo5', true),
        ];
        nextSchedule.push(...roundMatches);
        if (hasP(roundMatches)) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('MSI STEP3') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const ubSf1 = findMsi('UB準決勝 SF1');
      const ubSf2 = findMsi('UB準決勝 SF2');
      const lbR1a = findMsi('LB 1回戦 R1-A');
      const lbR1b = findMsi('LB 1回戦 R1-B');

      // UB Final & LB R2
      if (ubSf1?.winnerClubId && ubSf2?.winnerClubId && lbR1a?.winnerClubId && lbR1b?.winnerClubId && !findMsi('UB決勝')) {
        const nextW = state.currentWeek + 1;
        const roundMatches = [
          makeMatch(nextW, 'MSI STEP3 UB決勝 (Bo5)', ubSf1.winnerClubId, ubSf2.winnerClubId, 'Bo5', true),
          makeMatch(nextW, 'MSI STEP3 LB 2回戦 R2-A (Bo5)', loserOf(ubSf1), lbR1b.winnerClubId, 'Bo5', true),
          makeMatch(nextW, 'MSI STEP3 LB 2回戦 R2-B (Bo5)', loserOf(ubSf2), lbR1a.winnerClubId, 'Bo5', true),
        ];
        nextSchedule.push(...roundMatches);
        if (hasP(roundMatches)) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('MSI STEP3') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const lbR2a = findMsi('LB 2回戦 R2-A');
      const lbR2b = findMsi('LB 2回戦 R2-B');
      if (lbR2a?.winnerClubId && lbR2b?.winnerClubId && !findMsi('LB準決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbSf = makeMatch(nextW, 'MSI STEP3 LB準決勝 (Bo5)', lbR2a.winnerClubId, lbR2b.winnerClubId, 'Bo5', true);
        nextSchedule.push(mLbSf);
        if (hasP([mLbSf])) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbSf, nextClubs, state, false);
      }

      const ubFin = findMsi('UB決勝');
      const lbSf = findMsi('LB準決勝');
      if (ubFin?.winnerClubId && lbSf?.winnerClubId && !findMsi('LB決勝')) {
        const nextW = state.currentWeek + 1;
        const mLbFin = makeMatch(nextW, 'MSI STEP3 LB決勝 (Bo5)', loserOf(ubFin), lbSf.winnerClubId, 'Bo5', true);
        nextSchedule.push(mLbFin);
        if (hasP([mLbFin])) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbFin, nextClubs, state, false);
      }

      const lbFin = findMsi('LB決勝');
      if (ubFin?.winnerClubId && lbFin?.winnerClubId && !findMsi('グランドファイナル')) {
        const nextW = state.currentWeek + 1;
        const mGf = makeMatch(nextW, 'MSI STEP3 グランドファイナル (Bo5)', ubFin.winnerClubId, lbFin.winnerClubId, 'Bo5', true);
        nextSchedule.push(mGf);
        if (hasP([mGf])) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
      }

      const gf = findMsi('グランドファイナル');
      if (gf?.isCompleted && gf.winnerClubId) {
        const champ = nextClubs[gf.winnerClubId];
        const runnerUpId = loserOf(gf);
        const runnerUp = nextClubs[runnerUpId];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_MSI`,
          year: state.year,
          name: 'MSI',
          championClubId: champ?.id ?? gf.winnerClubId,
          championName: champ?.name ?? '',
          runnerUpName: runnerUp?.name ?? '',
          top8ClubIds: nextActiveIntl.standings.slice(0, 8).map((s) => s.clubId),
        });
        const rankedByIntl = [...nextActiveIntl.standings]
          .sort((a, b) => (b.wins - b.losses) - (a.wins - a.losses))
          .map((s) => nextClubs[s.clubId]?.regionId)
          .filter((r): r is RegionId => Boolean(r));
        const majors = [champ?.regionId, runnerUp?.regionId, ...rankedByIntl]
          .filter((r): r is RegionId => Boolean(r && REGIONS[r].category === 'MAJOR'));
        const minors = rankedByIntl.filter((r) => REGIONS[r].category === 'MINOR');
        const extraMajors = Array.from(new Set([...nextBonuses.worldsExtraMajorRegions, ...majors])).slice(0, 2);
        const extraMinors = Array.from(new Set([...nextBonuses.worldsExtraMinorRegions, ...minors])).slice(0, 2);
        nextBonuses = {
          ...nextBonuses,
          worldsExtraMajorRegions: extraMajors,
          worldsExtraMinorRegions: extraMinors,
        };

        let prize = 15000;
        if (gf.winnerClubId === pClub.id) prize = 80000;
        else if (runnerUpId === pClub.id) prize = 45000;
        else if (lbFin && loserOf(lbFin) === pClub.id) prize = 30000;
        else if (lbSf && loserOf(lbSf) === pClub.id) prize = 25000;
        else if ((lbR2a && loserOf(lbR2a) === pClub.id) || (lbR2b && loserOf(lbR2b) === pClub.id)) prize = 18000;

        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (gf.winnerClubId === pClub.id ? 70 : 35)),
        };
        const nextInv: Partial<Record<ItemId, number>> = { ...(state.inventory ?? {}) };
        let itemMsg = '';
        if (gf.winnerClubId === pClub.id) {
          nextInv.GOLD_AWAKEN_SCROLL = (nextInv.GOLD_AWAKEN_SCROLL ?? 0) + 1;
          nextInv.LIMIT_BREAK_BOOK = (nextInv.LIMIT_BREAK_BOOK ?? 0) + 1;
          itemMsg = ' 🎁 優勝報酬: 覚醒の秘伝書×1・限界突破の極意×1！';
        } else if (runnerUpId === pClub.id) {
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 準優勝報酬: 精密査定レポート×1！';
        }
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `💰 MSI 終了（優勝: ${champ?.name ?? ''}）！賞金 +${prize.toLocaleString()} Cr を獲得！${itemMsg}`,
          type: 'FINANCE',
        });
        return transitionToSplit({ ...state, inventory: nextInv }, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
    }

    return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 5. PROMOTION (シーズンファイナル & プロモーションシリーズ)
  // ==========================================================================
  if (state.currentPhase === 'PROMOTION') {
    if (state.phaseMaxTurns === 3) {
      if (state.currentWeek < 3) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    const playerRem = nextSchedule.filter(
      (m) =>
        !m.isCompleted &&
        isMatchInPhase(m, 'PROMOTION') &&
        (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRem.length > 0) {
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: state.currentWeek + 1,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    // 残りのAIマッチを消化
    nextSchedule = nextSchedule.map((m) =>
      !m.isCompleted && isMatchInPhase(m, 'PROMOTION')
        ? simulateMatchInPlace(m, nextClubs, state, false)
        : m
    );

    const findSF = (tag: string) => nextSchedule.find((m) => m.competitionName.includes(`シーズンファイナル ${tag}`));
    const loserOf = (m: ScheduledMatch) => (m.winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId);
    const m1 = findSF('M1');
    const m2 = findSF('M2');
    const m3 = findSF('M3');
    const promo = nextSchedule.find((m) => m.competitionName.includes('プロモーションシリーズ') || m.competitionName.includes('昇格入れ替え戦'));

    if (m1?.winnerClubId && m2?.winnerClubId && !m3) {
      const nextW = state.currentWeek + 1;
      const nm3 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M3 勝者側決勝 (Bo5)`, m1.winnerClubId, m2.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
      const nm4 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M4 敗者側1回戦 (Bo5)`, loserOf(m1), loserOf(m2), 'Bo5', region.isAlwaysHardFearless);
      nextSchedule.push(nm3, nm4);
      if ([nm3, nm4].some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && (m.id === nm3.id || m.id === nm4.id) ? simulateMatchInPlace(m, nextClubs, state, false) : m
      );
    }

    const doneM3 = findSF('M3');
    const isLegacyM3 = Boolean(doneM3?.competitionName.includes('M3 敗者戦'));
    if (isLegacyM3) {
      const m4 = findSF('M4');
      if (m1?.winnerClubId && doneM3?.winnerClubId && !m4) {
        const nextW = state.currentWeek + 1;
        const nm4 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M4 決勝 (Bo5)`, m1.winnerClubId, doneM3.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
        nextSchedule.push(nm4);
        if (nm4.homeClubId === pClub.id || nm4.awayClubId === pClub.id) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(nm4, nextClubs, state, false);
      }
    } else {
      const doneM4 = findSF('M4');
      const m5 = findSF('M5');
      if (doneM3?.winnerClubId && doneM4?.winnerClubId && !m5) {
        const nextW = state.currentWeek + 1;
        const nm5 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M5 敗者側決勝 (Bo5)`, loserOf(doneM3), doneM4.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
        nextSchedule.push(nm5);
        if (nm5.homeClubId === pClub.id || nm5.awayClubId === pClub.id) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(nm5, nextClubs, state, false);
      }

      const doneM5 = findSF('M5');
      const m6 = findSF('M6');
      if (doneM3?.winnerClubId && doneM5?.winnerClubId && !m6) {
        const nextW = state.currentWeek + 1;
        const nm6 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M6 決勝 (Bo5)`, doneM3.winnerClubId, doneM5.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
        nextSchedule.push(nm6);
        if (nm6.homeClubId === pClub.id || nm6.awayClubId === pClub.id) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(nm6, nextClubs, state, false);
      }
    }

    const doneFinal = isLegacyM3 ? findSF('M4') : findSF('M6');
    if (doneFinal?.isCompleted && !promo && (pClub.tier === 2 || pClub.tier === 3)) {
      const targetUpperTier = pClub.tier === 2 ? 1 : 2;
      const upperBottom = Object.values(nextClubs)
        .filter((c) => c.regionId === pClub.regionId && c.tier === targetUpperTier)
        .sort((a, b) => a.championshipPoints - b.championshipPoints)[0];
      if (upperBottom && doneFinal.winnerClubId === pClub.id) {
        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, `${region.name} Tier${targetUpperTier} プロモーションシリーズ (Bo5)`, upperBottom.id, pClub.id, 'Bo5', region.isAlwaysHardFearless)
        );
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `⚔️ ${pClub.name} がシーズンファイナルを制し、Tier ${targetUpperTier} 昇格を懸けた『プロモーションシリーズ (Bo5)』へ進出！`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
    }

    // プロモーションシリーズ結果反映（昇格・残留・降格）
    if (promo?.isCompleted && promo.winnerClubId) {
      const winnerId = promo.winnerClubId;
      const loserId = winnerId === promo.homeClubId ? promo.awayClubId : promo.homeClubId;
      const winnerClub = nextClubs[winnerId];
      const loserClub = nextClubs[loserId];
      if (winnerClub && loserClub && winnerClub.tier > loserClub.tier) {
        const upperTier = loserClub.tier;
        const lowerTier = winnerClub.tier;
        nextClubs[winnerId] = {
          ...winnerClub,
          tier: upperTier,
          championshipPoints: 0,
          academyRosterIds:
            upperTier === 1 && !winnerClub.academyRosterIds
              ? createAcademyRosterForClub(winnerClub.id, winnerClub.regionId, nextPlayers)
              : winnerClub.academyRosterIds,
          academyWins: 0,
          academyLosses: 0,
        };
        nextClubs[loserId] = { ...loserClub, tier: lowerTier, championshipPoints: 0 };
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `🎊 プロモーションシリーズ結果: ${winnerClub.name} が Tier ${upperTier} へ昇格し、${loserClub.name} が Tier ${lowerTier} へ降格しました！`,
          type: 'AWARD',
        });
      } else if (winnerClub && loserClub) {
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `🛡️ プロモーションシリーズ結果: ${winnerClub.name} が Tier ${winnerClub.tier} 残留を決めました！`,
          type: 'INFO',
        });
      }
    }

    return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 6. NATIONS_FESTIVAL (廃止済み・互換のため即時WORLDSへ遷移)
  // ==========================================================================
  if (state.currentPhase === 'NATIONS_FESTIVAL') {
    if (state.phaseMaxTurns === 2) {
      if (state.currentWeek < 2) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      const regionIds = Object.keys(REGIONS) as RegionId[];
      const clashScores: Record<string, number> = {};
      for (const rid of regionIds) {
        const t1 = Object.values(nextClubs)
          .filter((c) => c.regionId === rid && c.tier === 1)
          .sort((a, b) => b.clubPrestige - a.clubPrestige)
          .slice(0, 3);
        clashScores[rid] = t1.reduce((s, c) => s + c.clubPrestige, 0) + Math.random() * 40;
      }
      const sortedRegions = [...regionIds].sort((a, b) => clashScores[b] - clashScores[a]);
      const winnerRegion = REGIONS[sortedRegions[0]];
      logs.unshift({
        week: state.currentWeek,
        year: state.year,
        message: `🌏 6連合対抗戦『Nations Festival』閉幕！優勝地域: ${winnerRegion.name}！`,
        type: 'AWARD',
      });
      return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    // 同週・過去のNations Festival未消化AI試合（同連合メンバーの試合など）を消化
    nextSchedule = nextSchedule.map((m) =>
      !m.isCompleted &&
        m.competitionName.includes('Nations Festival') &&
        m.week <= state.currentWeek &&
        m.homeClubId !== pClub.id &&
        m.awayClubId !== pClub.id
        ? simulateMatchInPlace(m, nextClubs, state, false)
        : m
    );

    const playerRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && m.competitionName.includes('Nations Festival') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'Nations Festival' && nextActiveIntl.step === 1) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Nations Festival')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );

      // グループA / グループB の各連合（4チーム）を抽出
      const getGroupUnions = (grpPrefix: string): { uid: NationsUnionId; label: string; clubs: Club[] }[] => {
        const entries = nextActiveIntl.standings.filter((s) => s.group.startsWith(grpPrefix));
        const byGroupName = new Map<string, Club[]>();
        for (const e of entries) {
          const c = nextClubs[e.clubId];
          if (!c) continue;
          const list = byGroupName.get(e.group) ?? [];
          list.push(c);
          byGroupName.set(e.group, list);
        }
        return Array.from(byGroupName.entries()).map(([gName, clubs]) => {
          const uid = (clubs[0] ? REGIONS[clubs[0].regionId].nationsUnionId : 'UNION_1') as NationsUnionId;
          return { uid, label: gName, clubs };
        });
      };

      const grpAUnions = getGroupUnions('Group A');
      const grpBUnions = getGroupUnions('Group B');
      const playerUnionId = REGIONS[pClub.regionId].nationsUnionId as NationsUnionId;

      const simUnionClash = (
        u1: { uid: NationsUnionId; clubs: Club[] },
        u2: { uid: NationsUnionId; clubs: Club[] }
      ): { u1Win: boolean; u1Slots: number; u2Slots: number; u1GameDiff: number } => {
        // すでにスケジュール済みの試合（プレイヤー連合戦）があればそれを使用
        const existing = nextSchedule.filter(
          (m) =>
            m.isCompleted &&
            m.competitionName.includes('Nations Festival 第') &&
            ((u1.clubs.some((c) => c.id === m.homeClubId) && u2.clubs.some((c) => c.id === m.awayClubId)) ||
              (u2.clubs.some((c) => c.id === m.homeClubId) && u1.clubs.some((c) => c.id === m.awayClubId)))
        );
        const matches = existing.length > 0
          ? existing
          : Array.from({ length: Math.min(u1.clubs.length, u2.clubs.length) }, (_, idx) =>
            simulateMatchInPlace(
              makeMatch(state.currentWeek, `Nations Festival AI連合戦`, u1.clubs[idx].id, u2.clubs[idx].id, 'Bo3', false),
              nextClubs,
              state,
              false
            )
          );
        let u1Slots = 0;
        let u2Slots = 0;
        let u1GameDiff = 0;
        for (const m of matches) {
          const u1IsHome = u1.clubs.some((c) => c.id === m.homeClubId);
          const u1Won = u1IsHome ? m.winnerClubId === m.homeClubId : m.winnerClubId === m.awayClubId;
          if (u1Won) u1Slots += 1;
          else u2Slots += 1;
          const hs = m.homeScore ?? 0;
          const as = m.awayScore ?? 0;
          u1GameDiff += u1IsHome ? hs - as : as - hs;
        }
        const u1Win = u1Slots !== u2Slots ? u1Slots > u2Slots : u1GameDiff >= 0;
        return { u1Win, u1Slots, u2Slots, u1GameDiff };
      };

      const scoreGroup = (unions: { uid: NationsUnionId; label: string; clubs: Club[] }[]) => {
        const stats = new Map<NationsUnionId, { wins: number; losses: number; gameDiff: number; prestige: number }>();
        for (const u of unions) {
          stats.set(u.uid, {
            wins: 0,
            losses: 0,
            gameDiff: 0,
            prestige: u.clubs.reduce((s, c) => s + c.clubPrestige, 0),
          });
        }
        for (let i = 0; i < unions.length; i++) {
          for (let j = i + 1; j < unions.length; j++) {
            const res = simUnionClash(unions[i], unions[j]);
            const s1 = stats.get(unions[i].uid)!;
            const s2 = stats.get(unions[j].uid)!;
            if (res.u1Win) {
              s1.wins += 1;
              s2.losses += 1;
            } else {
              s2.wins += 1;
              s1.losses += 1;
            }
            s1.gameDiff += res.u1GameDiff;
            s2.gameDiff -= res.u1GameDiff;
          }
        }
        return [...unions].sort((a, b) => {
          const sa = stats.get(a.uid)!;
          const sb = stats.get(b.uid)!;
          return sb.wins - sa.wins || sb.gameDiff - sa.gameDiff || sb.prestige - sa.prestige;
        }).map((u) => ({ ...u, ...stats.get(u.uid)! }));
      };

      const rankedA = scoreGroup(grpAUnions);
      const rankedB = scoreGroup(grpBUnions);
      const winA = rankedA[0];
      const winB = rankedB[0];
      const unionStatsByUid = new Map([...rankedA, ...rankedB].map((r) => [r.uid, r]));

      const updatedStandings: InternationalStandingEntry[] = nextActiveIntl.standings.map((s) => {
        const c = nextClubs[s.clubId];
        if (!c) return s;
        const uid = REGIONS[c.regionId].nationsUnionId as NationsUnionId;
        const st = unionStatsByUid.get(uid);
        const qualified = winA?.uid === uid || winB?.uid === uid;
        return {
          ...s,
          wins: st?.wins ?? s.wins,
          losses: st?.losses ?? s.losses,
          status: qualified ? ('QUALIFIED' as const) : ('ELIMINATED' as const),
        };
      });

      const playerInFinal = winA?.uid === playerUnionId || winB?.uid === playerUnionId;
      if (playerInFinal && winA && winB) {
        const nextW = state.currentWeek + 1;
        const finTitle = `Nations Festival 決勝 [${UNION_LABELS[winA.uid]} vs ${UNION_LABELS[winB.uid]}]`;
        for (let slot = 0; slot < Math.min(winA.clubs.length, winB.clubs.length); slot++) {
          const home = winA.clubs[slot];
          const away = winB.clubs[slot];
          const isPlayerSlot = home.id === pClub.id || away.id === pClub.id;
          nextSchedule.push(
            makeMatch(
              nextW,
              isPlayerSlot ? `${finTitle} (Bo5)` : `${finTitle} 連合戦#${slot + 1} (Bo3)`,
              home.id,
              away.id,
              isPlayerSlot ? 'Bo5' : 'Bo3',
              false
            )
          );
        }
        logs.unshift({
          week: nextW,
          year: state.year,
          message: `🏆 ${UNION_LABELS[playerUnionId]} がグループ1位で Nations Festival 決勝団体戦へ進出！（vs ${UNION_LABELS[winA.uid === playerUnionId ? winB.uid : winA.uid]}）`,
          type: 'AWARD',
        });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: {
            ...nextActiveIntl,
            step: 2,
            stepLabel: `STEP 2: 連合グランドファイナル (${UNION_LABELS[winA.uid]} vs ${UNION_LABELS[winB.uid]})`,
            standings: updatedStandings,
          },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }

      if (winA && winB) {
        const finRes = simUnionClash(winA, winB);
        const champUid = finRes.u1Win ? winA.uid : winB.uid;
        const runnerUid = finRes.u1Win ? winB.uid : winA.uid;
        const champRep = (finRes.u1Win ? winA : winB).clubs[0];
        const runnerRep = (finRes.u1Win ? winB : winA).clubs[0];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_NationsFestival`,
          year: state.year,
          name: 'Nations Festival',
          championClubId: champRep?.id ?? '',
          championName: UNION_LABELS[champUid],
          runnerUpName: UNION_LABELS[runnerUid],
          top8ClubIds: [champRep?.id ?? '', runnerRep?.id ?? ''].filter(Boolean),
        });
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `🌏 『Nations Festival』閉幕！優勝連合: ${UNION_LABELS[champUid]}（${UNION_LABELS[playerUnionId]} はグループ敗退）。`,
          type: 'INFO',
        });
      }
      return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'Nations Festival' && nextActiveIntl.step === 2) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Nations Festival 決勝')
          ? simulateMatchInPlace(m, nextClubs, state, false)
          : m
      );
      const finMatches = nextSchedule.filter((m) => m.competitionName.includes('Nations Festival 決勝') && m.isCompleted);
      const playerUnionId = REGIONS[pClub.regionId].nationsUnionId as NationsUnionId;
      const qualifiedUnions = Array.from(
        new Set(
          nextActiveIntl.standings
            .filter((s) => s.status === 'QUALIFIED')
            .map((s) => nextClubs[s.clubId])
            .filter(Boolean)
            .map((c) => REGIONS[c.regionId].nationsUnionId as NationsUnionId)
        )
      );
      const oppUnionId = qualifiedUnions.find((u) => u !== playerUnionId) ?? playerUnionId;

      let mySlots = 0;
      let oppSlots = 0;
      let myGameDiff = 0;
      let playerWonSlot = false;
      for (const m of finMatches) {
        const homeClub = nextClubs[m.homeClubId];
        const homeUid = homeClub ? REGIONS[homeClub.regionId].nationsUnionId : playerUnionId;
        const myIsHome = homeUid === playerUnionId;
        const myWon = myIsHome ? m.winnerClubId === m.homeClubId : m.winnerClubId === m.awayClubId;
        if (myWon) mySlots += 1;
        else oppSlots += 1;
        const hs = m.homeScore ?? 0;
        const as = m.awayScore ?? 0;
        myGameDiff += myIsHome ? hs - as : as - hs;
        if (m.homeClubId === pClub.id || m.awayClubId === pClub.id) {
          playerWonSlot = m.winnerClubId === pClub.id;
        }
      }
      const won = mySlots !== oppSlots ? mySlots > oppSlots : myGameDiff !== 0 ? myGameDiff > 0 : playerWonSlot;
      const champUid = won ? playerUnionId : oppUnionId;
      const runnerUid = won ? oppUnionId : playerUnionId;
      const champRep = nextActiveIntl.standings
        .map((s) => nextClubs[s.clubId])
        .find((c) => c && REGIONS[c.regionId].nationsUnionId === champUid);
      const runnerRep = nextActiveIntl.standings
        .map((s) => nextClubs[s.clubId])
        .find((c) => c && REGIONS[c.regionId].nationsUnionId === runnerUid);

      recordIntlHistory(nextHistory, {
        id: `hist_${state.year}_NationsFestival`,
        year: state.year,
        name: 'Nations Festival',
        championClubId: champRep?.id ?? pClub.id,
        championName: UNION_LABELS[champUid],
        runnerUpName: UNION_LABELS[runnerUid],
        top8ClubIds: [champRep?.id ?? pClub.id, runnerRep?.id ?? ''].filter(Boolean),
      });

      const prize = won ? 45000 : 25000;
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (won ? 60 : 30)),
      };
      logs.unshift({
        week: state.currentWeek,
        year: state.year,
        message: `🌏 『Nations Festival』閉幕！優勝: ${UNION_LABELS[champUid]}（${mySlots}-${oppSlots}）！賞金 +${prize.toLocaleString()} Cr を獲得！`,
        type: 'FINANCE',
      });
      return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    return startWorldsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 7. WORLDS
  // ==========================================================================
  if (state.currentPhase === 'WORLDS') {
    if (state.phaseMaxTurns === 5) {
      if (state.currentWeek < 5) {
        return {
          ...state,
          currentWeek: state.currentWeek + 1,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 2,
        };
      }
      return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    const playerRemaining = nextSchedule.filter(
      (m) => !m.isCompleted && m.competitionName.includes('Worlds') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (playerRemaining.length > 0) {
      const nextW = Math.min(...playerRemaining.map((m) => m.week));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: advanceAiGroupStandings(nextActiveIntl, nextClubs, pClub.id, state.currentWeek),
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 1) {
      const piDone = nextSchedule.filter(
        (m) => m.competitionName.includes('Worlds STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = piDone.filter((m) => m.winnerClubId === pClub.id).length;
      const wildcardDone = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP1 ワイルドカード巴戦'));

      // 1勝1敗なら各組2位によるワイルドカード巴戦 (Bo1)
      if (wins === 1 && !wildcardDone) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'Worlds STEP1 ワイルドカード巴戦 (Bo1)', pClub.id, opp.id, 'Bo1', true));
        logs.unshift({ week: nextW, year: state.year, message: `⚔️ ${pClub.name} がグループ2位となり、ワイルドカード巴戦 (Bo1) へ進みます！`, type: 'INFO' });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }

      const qualifiedPi = wins >= 2 || (wildcardDone?.isCompleted && wildcardDone.winnerClubId === pClub.id);
      if (qualifiedPi) {
        const piClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Play-In')).map((s) => nextClubs[s.clubId]).filter(Boolean);
        const directClubs = nextActiveIntl.standings.filter((s) => s.group.includes('直行')).map((s) => nextClubs[s.clubId]).filter(Boolean);
        const piNeeded = Math.max(1, 20 - directClubs.length);
        const piRes = makeIntlStandings(piClubs, 'Play-In', 3, piNeeded, nextClubs, pClub.id, Math.max(2, wins), Math.max(0, piDone.length - wins));
        const piQ = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const main20 = Array.from(new Set([pClub, ...directClubs, ...piQ])).slice(0, 20);
        const [wGrpA, wGrpB, wGrpC, wGrpD] = drawGroupsWithRegionAvoidance(main20, 4);
        const groups: [string, Club[]][] = [
          ['Group A (5チームBo3)', wGrpA],
          ['Group B (5チームBo3)', wGrpB],
          ['Group C (5チームBo3)', wGrpC],
          ['Group D (5チームBo3)', wGrpD],
        ];
        const myGroup = groups.find(([, list]) => list.some((c) => c.id === pClub.id))?.[1] ?? main20.slice(0, 5);
        const nextW = state.currentWeek + 1;
        myGroup.filter((c) => c.id !== pClub.id).slice(0, 4).forEach((opp, idx) => {
          nextSchedule.push(makeMatch(nextW + idx, `Worlds STEP2 グループ第${idx + 1}戦 (Bo3)`, pClub.id, opp.id, 'Bo3', true));
        });
        logs.unshift({ week: nextW, year: state.year, message: `🎉 ${pClub.name} が Worlds プレイインを突破！STEP2 メイン・グループステージ (20チーム) へ進出！`, type: 'AWARD' });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: {
            ...nextActiveIntl,
            step: 2,
            stepLabel: 'STEP 2: メイン・グループステージ (20チーム: 5×4組 Bo3総当たり / 1位ベスト8直行・2〜4位STEP3)',
            standings: groups.flatMap(([grpName, list]) =>
              list.map((c) => ({ clubId: c.id, group: grpName, wins: 0, losses: 0, status: 'PLAYING' as const }))
            ),
          },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds プレイインで敗退しました。`, type: 'INFO' });
      return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 2) {
      const grpDone = nextSchedule.filter(
        (m) => m.competitionName.includes('Worlds STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const pWins = grpDone.filter((m) => m.winnerClubId === pClub.id).length;
      const pLosses = grpDone.length - pWins;

      const grpNames = ['Group A (5チームBo3)', 'Group B (5チームBo3)', 'Group C (5チームBo3)', 'Group D (5チームBo3)'];
      const resolvedStandings: InternationalStandingEntry[] = [];
      const firstSeeds: Club[] = [];
      const secondSeeds: Club[] = [];
      const thirdSeeds: Club[] = [];
      const fourthSeeds: Club[] = [];
      let playerRankInGrp = 5;

      grpNames.forEach((gName) => {
        const gClubs = nextActiveIntl.standings.filter((s) => s.group === gName).map((s) => nextClubs[s.clubId]).filter(Boolean);
        const hasP = gClubs.some((c) => c.id === pClub.id);
        const res = makeIntlStandings(gClubs, gName, 4, 4, nextClubs, pClub.id, hasP ? pWins : undefined, hasP ? pLosses : undefined);
        resolvedStandings.push(...res);
        if (hasP) {
          playerRankInGrp = res.findIndex((e) => e.clubId === pClub.id) + 1;
        }
        if (res[0] && nextClubs[res[0].clubId]) firstSeeds.push(nextClubs[res[0].clubId]);
        if (res[1] && nextClubs[res[1].clubId]) secondSeeds.push(nextClubs[res[1].clubId]);
        if (res[2] && nextClubs[res[2].clubId]) thirdSeeds.push(nextClubs[res[2].clubId]);
        if (res[3] && nextClubs[res[3].clubId]) fourthSeeds.push(nextClubs[res[3].clubId]);
      });

      if (playerRankInGrp >= 5) {
        logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds メイングループ5位で敗退しました。`, type: 'INFO' });
        return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }

      // STEP 3: ステップラダー R1 (別グループ 3位 vs 4位 Bo5×4試合)
      const nextW = state.currentWeek + 1;
      const r1Matches = [
        makeMatch(nextW, 'Worlds STEP3 R1-1 (Bo5)', thirdSeeds[0]?.id ?? pClub.id, fourthSeeds[1]?.id ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R1-2 (Bo5)', thirdSeeds[1]?.id ?? pClub.id, fourthSeeds[0]?.id ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R1-3 (Bo5)', thirdSeeds[2]?.id ?? pClub.id, fourthSeeds[3]?.id ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R1-4 (Bo5)', thirdSeeds[3]?.id ?? pClub.id, fourthSeeds[2]?.id ?? pClub.id, 'Bo5', true),
      ];
      nextSchedule.push(...r1Matches);

      const updatedIntl: ActiveInternationalTournament = {
        ...nextActiveIntl,
        step: 3,
        stepLabel: 'STEP 3: ステップラダー・ノックアウト (12チーム Bo5 / 1位4チームはベスト8直行)',
        standings: resolvedStandings,
      };

      if (playerRankInGrp === 1) {
        logs.unshift({ week: nextW, year: state.year, message: `🌟 ${pClub.name} がグループ1位通過！STEP3を免除されベスト8（ファイナル8）へ直行します！`, type: 'AWARD' });
      } else {
        logs.unshift({ week: nextW, year: state.year, message: `⚔️ ${pClub.name} がグループ${playerRankInGrp}位で STEP3 ステップラダーへ進出！`, type: 'AWARD' });
      }

      // もしプレイヤーが1位直行or2位待機でR1に出ないなら、R1を自動消化してR2へ進める
      if (r1Matches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }

      // プレイヤーが1位または2位のため R1 を自動消化して R2 を生成
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Worlds STEP3 R1') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      const r1Done = [1, 2, 3, 4].map((idx) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP3 R1-${idx}`))!);
      const r2Matches = [
        makeMatch(nextW, 'Worlds STEP3 R2-1 (Bo5)', secondSeeds[2]?.id ?? pClub.id, r1Done[0]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R2-2 (Bo5)', secondSeeds[3]?.id ?? pClub.id, r1Done[1]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R2-3 (Bo5)', secondSeeds[0]?.id ?? pClub.id, r1Done[2]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP3 R2-4 (Bo5)', secondSeeds[1]?.id ?? pClub.id, r1Done[3]?.winnerClubId ?? pClub.id, 'Bo5', true),
      ];
      nextSchedule.push(...r2Matches);
      if (r2Matches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      // 1位直行なので R2 も自動消化して STEP4 ファイナル8 (準々決勝) を生成
      nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Worlds STEP3 R2') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      const r2Done = [1, 2, 3, 4].map((idx) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP3 R2-${idx}`))!);
      const qfMatches = [
        makeMatch(nextW, 'Worlds STEP4 準々決勝 QF1 (Bo5)', firstSeeds[0]?.id ?? pClub.id, r2Done[1]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP4 準々決勝 QF2 (Bo5)', firstSeeds[1]?.id ?? pClub.id, r2Done[0]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP4 準々決勝 QF3 (Bo5)', firstSeeds[2]?.id ?? pClub.id, r2Done[3]?.winnerClubId ?? pClub.id, 'Bo5', true),
        makeMatch(nextW, 'Worlds STEP4 準々決勝 QF4 (Bo5)', firstSeeds[3]?.id ?? pClub.id, r2Done[2]?.winnerClubId ?? pClub.id, 'Bo5', true),
      ];
      nextSchedule.push(...qfMatches);
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: { ...updatedIntl, step: 4, stepLabel: 'STEP 4: ファイナル8 (準々決勝・準決勝Bo5 / 決勝Bo7ブラインドピック)' },
        currentWeek: nextW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 3) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Worlds STEP3') ? simulateMatchInPlace(m, nextClubs, state, false) : m
      );
      const grpNames = ['Group A (5チームBo3)', 'Group B (5チームBo3)', 'Group C (5チームBo3)', 'Group D (5チームBo3)'];
      const firstSeeds = grpNames.map((g) => nextClubs[nextActiveIntl.standings.find((s) => s.group === g)?.clubId ?? '']).filter(Boolean);
      const secondSeeds = grpNames.map((g) => nextClubs[nextActiveIntl.standings.filter((s) => s.group === g)[1]?.clubId ?? '']).filter(Boolean);

      const r2Check = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP3 R2-1'));
      if (!r2Check) {
        const r1Done = [1, 2, 3, 4].map((idx) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP3 R1-${idx}`))!);
        const nextW = state.currentWeek + 1;
        const r2Matches = [
          makeMatch(nextW, 'Worlds STEP3 R2-1 (Bo5)', secondSeeds[2]?.id ?? pClub.id, r1Done[0]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP3 R2-2 (Bo5)', secondSeeds[3]?.id ?? pClub.id, r1Done[1]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP3 R2-3 (Bo5)', secondSeeds[0]?.id ?? pClub.id, r1Done[2]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP3 R2-4 (Bo5)', secondSeeds[1]?.id ?? pClub.id, r1Done[3]?.winnerClubId ?? pClub.id, 'Bo5', true),
        ];
        nextSchedule.push(...r2Matches);
        if (r2Matches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds STEP3 R1 で敗退しました。`, type: 'INFO' });
        return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }

      const r2Done = [1, 2, 3, 4].map((idx) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP3 R2-${idx}`))!);
      const playerWonR2 = r2Done.some((m) => m?.winnerClubId === pClub.id);
      if (playerWonR2) {
        const nextW = state.currentWeek + 1;
        const qfMatches = [
          makeMatch(nextW, 'Worlds STEP4 準々決勝 QF1 (Bo5)', firstSeeds[0]?.id ?? pClub.id, r2Done[1]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP4 準々決勝 QF2 (Bo5)', firstSeeds[1]?.id ?? pClub.id, r2Done[0]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP4 準々決勝 QF3 (Bo5)', firstSeeds[2]?.id ?? pClub.id, r2Done[3]?.winnerClubId ?? pClub.id, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP4 準々決勝 QF4 (Bo5)', firstSeeds[3]?.id ?? pClub.id, r2Done[2]?.winnerClubId ?? pClub.id, 'Bo5', true),
        ];
        nextSchedule.push(...qfMatches);
        logs.unshift({ week: nextW, year: state.year, message: `🏆 ${pClub.name} がステップラダーを突破し、Worlds ファイナル8へ進出！`, type: 'AWARD' });
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: { ...nextActiveIntl, step: 4, stepLabel: 'STEP 4: ファイナル8 (準々決勝・準決勝Bo5 / 決勝Bo7ブラインドピック)' },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
          newsLog: logs,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds STEP3 で敗退しました。`, type: 'INFO' });
      return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 4) {
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && m.competitionName.includes('Worlds STEP4') ? simulateMatchInPlace(m, nextClubs, state, false) : m
      );
      const qfs = [1, 2, 3, 4].map((i) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP4 準々決勝 QF${i}`)));
      const sfs = [1, 2].map((i) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP4 準決勝 SF${i}`)));
      const gf = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP4 決勝'));

      if (qfs.every((q) => q?.winnerClubId) && !sfs[0]) {
        const nextW = state.currentWeek + 1;
        const sfMatches = [
          makeMatch(nextW, 'Worlds STEP4 準決勝 SF1 (Bo5)', qfs[0]!.winnerClubId!, qfs[1]!.winnerClubId!, 'Bo5', true),
          makeMatch(nextW, 'Worlds STEP4 準決勝 SF2 (Bo5)', qfs[2]!.winnerClubId!, qfs[3]!.winnerClubId!, 'Bo5', true),
        ];
        nextSchedule.push(...sfMatches);
        if (sfMatches.some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule = nextSchedule.map((m) => (!m.isCompleted && m.competitionName.includes('Worlds STEP4') ? simulateMatchInPlace(m, nextClubs, state, false) : m));
      }

      const sfDone = [1, 2].map((i) => nextSchedule.find((m) => m.competitionName.includes(`Worlds STEP4 準決勝 SF${i}`)));
      if (sfDone[0]?.winnerClubId && sfDone[1]?.winnerClubId && !gf) {
        const nextW = state.currentWeek + 1;
        const mGf = makeMatch(nextW, 'Worlds STEP4 決勝 (Bo7 ブラインドピック)', sfDone[0].winnerClubId, sfDone[1].winnerClubId, 'Bo7', true, true);
        nextSchedule.push(mGf);
        if (mGf.homeClubId === pClub.id || mGf.awayClubId === pClub.id) {
          return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
        }
        nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
      }

      const finalGf = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP4 決勝'));
      if (finalGf?.isCompleted && finalGf.winnerClubId) {
        const champ = nextClubs[finalGf.winnerClubId];
        const runnerUpId = finalGf.winnerClubId === finalGf.homeClubId ? finalGf.awayClubId : finalGf.homeClubId;
        const runnerUp = nextClubs[runnerUpId];
        recordIntlHistory(nextHistory, {
          id: `hist_${state.year}_Worlds`,
          year: state.year,
          name: 'Worlds',
          championClubId: champ?.id ?? finalGf.winnerClubId,
          championName: champ?.name ?? '',
          runnerUpName: runnerUp?.name ?? '',
          top8ClubIds: qfs.flatMap((q) => (q ? [q.homeClubId, q.awayClubId] : [])).slice(0, 8),
        });
      }
      if (qfs[0]?.isCompleted) {
        let prize = 50000;
        let label = 'ベスト8';
        if (finalGf?.winnerClubId === pClub.id) {
          prize = 300000;
          label = '🏆 世界王者（優勝）';
        } else if (sfDone.some((s) => s?.winnerClubId === pClub.id)) {
          prize = 180000;
          label = '🥈 準優勝';
        } else if (qfs.some((q) => q?.winnerClubId === pClub.id)) {
          prize = 100000;
          label = 'ベスト4';
        }
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + 120),
        };
        const nextInv: Partial<Record<ItemId, number>> = { ...(state.inventory ?? {}) };
        let itemMsg = '';
        if (finalGf?.winnerClubId === pClub.id) {
          nextInv.GOLD_AWAKEN_SCROLL = (nextInv.GOLD_AWAKEN_SCROLL ?? 0) + 1;
          nextInv.LIMIT_BREAK_BOOK = (nextInv.LIMIT_BREAK_BOOK ?? 0) + 1;
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 世界王者報酬: 覚醒の秘伝書×1・限界突破の極意×1・精密査定レポート×1！';
        } else if (sfDone.some((s) => s?.winnerClubId === pClub.id) || qfs.some((q) => q?.winnerClubId === pClub.id)) {
          nextInv.PRECISION_REPORT = (nextInv.PRECISION_REPORT ?? 0) + 1;
          itemMsg = ' 🎁 上位進出報酬: 精密査定レポート×1！';
        }
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `💰 Worlds 成績「${label}」により賞金 +${prize.toLocaleString()} Cr を獲得しました！${itemMsg}`,
          type: 'FINANCE',
        });
        return transitionToAwardsSettlement({ ...state, inventory: nextInv }, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
    }

    return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 8. AWARDS_SETTLEMENT (期末決算：破産判定・加齢・次年度へ)
  // ==========================================================================
  if (state.currentPhase === 'AWARDS_SETTLEMENT') {
    if (pClub.funds < 0) {
      logs.unshift({
        week: 1,
        year: state.year,
        message: `💀 期末決算: 資金がマイナス（${pClub.funds.toLocaleString()} Cr）となりクラブは破産しました…`,
        type: 'FINANCE',
      });
      return {
        ...state,
        clubs: nextClubs,
        isGameOver: true,
        newsLog: logs,
      };
    }

    for (const pid of Object.keys(nextPlayers)) {
      const p = { ...nextPlayers[pid] };
      p.age += 1;
      if (p.clubId && p.clubId !== pClub.id && p.age <= 24) {
        const aiClub = nextClubs[p.clubId];
        const isMajorT1 = aiClub && aiClub.tier === 1 && REGIONS[aiClub.regionId].category === 'MAJOR';
        const baseGain = p.age <= 20 ? 14 + Math.floor(Math.random() * 10) : 6 + Math.floor(Math.random() * 8);
        const aiGain = baseGain + (isMajorT1 ? 4 : 0);
        const capBase = p.potential === 'S' ? 960 : p.potential === 'A' ? 895 : p.potential === 'B' ? 820 : 750;
        const nextStats = { ...p.stats };
        for (const k of ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const) {
          const cap = p.statCaps?.[k] ?? capBase;
          nextStats[k] = Math.min(cap, nextStats[k] + aiGain);
        }
        p.stats = nextStats;
        p.overall = calcOverall(nextStats);
      }
      if (p.age >= 26) {
        const drop = p.age >= 29 ? 6 : 3;
        p.stats = {
          ...p.stats,
          LAN: Math.max(400, p.stats.LAN - drop),
          MEC: Math.max(400, p.stats.MEC - (drop + 1)),
          MOV: Math.max(400, p.stats.MOV - Math.max(2, drop - 1)),
        };
        p.overall = calcOverall(p.stats);
      }
      // 神域が3体以上ある場合、メタ変化により一部が◎へ風化することがある
      const godEntries = Object.entries(p.masteries).filter(([, m]) => m.rank === 'GOD');
      if (godEntries.length > 2) {
        const nextM = { ...p.masteries };
        for (const [cid, entry] of godEntries.slice(2)) {
          if (Math.random() < 0.25) {
            nextM[cid] = { ...entry, rank: 'DOUBLE_O', progress: 60 };
          }
        }
        p.masteries = nextM;
      }
      if (p.age >= 26 && Math.random() < (p.age >= 30 ? 0.45 : 0.15)) {
        p.retiringThisYear = true;
        if (p.clubId === pClub.id) {
          logs.unshift({
            week: 1,
            year: state.year,
            message: `📣 ${p.name} (${p.age}歳) が現役引退の意向を表明しました。ロスター画面からコーチ転身が可能です。`,
            type: 'INFO',
          });
        }
      }
      if (p.clubId) {
        p.yearsAtClub += 1;
        if (p.joinedAge <= 18 && p.yearsAtClub >= 2) p.isFranchisePlayer = true;
        if (p.contractYearsLeft > 0) p.contractYearsLeft -= 1;
      }
      nextPlayers[pid] = p;
    }

    // AIクラブの引退スターターを次世代ルーキーへ世代交代
    for (const cid of Object.keys(nextClubs)) {
      const c = nextClubs[cid];
      if (c.isPlayerControlled) continue;
      const nextStarters = { ...c.starterIds };
      let changed = false;
      for (const r of ROLES) {
        const sid = nextStarters[r];
        const sp = nextPlayers[sid];
        if (sp && sp.retiringThisYear && sp.age >= 28) {
          const isMajorT1 = c.tier === 1 && REGIONS[c.regionId].category === 'MAJOR';
          const minOvr = isMajorT1 ? 785 : c.tier === 1 ? 750 : c.tier === 2 ? 690 : 635;
          const maxOvr = isMajorT1 ? 865 : c.tier === 1 ? 835 : c.tier === 2 ? 765 : 710;
          const rookie = generatePlayer({
            role: r,
            regionId: c.regionId,
            clubId: c.id,
            minOvr,
            maxOvr,
            ageMin: 17,
            ageMax: 19,
            potential: c.tier === 1 ? (Math.random() < 0.4 ? 'S' : 'A') : c.tier === 2 ? 'A' : 'B',
          });
          nextPlayers[rookie.id] = rookie;
          nextStarters[r] = rookie.id;
          delete nextPlayers[sid];
          changed = true;
        }
      }
      if (changed) {
        nextClubs[cid] = { ...c, starterIds: nextStarters };
      }

      // AIクラブのオフシーズン育成＆熟練度強化（強豪も毎年成長する）
      const tierGrowth = c.tier === 1 ? (REGIONS[c.regionId].category === 'MAJOR' ? 12 : 9) : 6;
      for (const r of ROLES) {
        const sid = nextStarters[r];
        const sp = nextPlayers[sid];
        if (!sp) continue;
        const potCap =
          sp.potential === 'S' ? 999 : sp.potential === 'A' ? 929 : sp.potential === 'B' ? 849 : 779;
        if (sp.age <= 25) {
          const ageGain = sp.age <= 20 ? tierGrowth + 5 : tierGrowth;
          const nextStats = { ...sp.stats };
          for (const k of ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const) {
            const cap = sp.statCaps?.[k] ?? potCap;
            nextStats[k] = Math.min(cap, nextStats[k] + Math.round(ageGain * (0.7 + Math.random() * 0.6)));
          }
          nextPlayers[sid] = {
            ...sp,
            stats: nextStats,
            overall: calcOverall(nextStats),
          };
        }
        // Tier1 AIは毎年1〜2枠の熟練度も少し底上げ
        if (c.tier === 1 && Math.random() < 0.45) {
          const curP = nextPlayers[sid];
          const entries = Object.values(curP.masteries);
          const candidate = entries.find((m) => m.rank === 'DOUBLE_O') ?? entries.find((m) => m.rank === 'SINGLE_O');
          if (candidate) {
            const nextRank = candidate.rank === 'DOUBLE_O' ? 'GOD' : 'DOUBLE_O';
            nextPlayers[sid] = {
              ...curP,
              masteries: {
                ...curP.masteries,
                [candidate.championId]: { ...candidate, rank: nextRank, progress: 0 },
              },
            };
          }
        }
      }

      // Tier1 AI強豪はオフシーズンに弱点ロールを大型補強する
      if (c.tier === 1 && Math.random() < 0.6) {
        const isMajorT1 = REGIONS[c.regionId].category === 'MAJOR';
        let weakestRole: Role | null = null;
        let weakestOvr = 9999;
        for (const r of ROLES) {
          const sp = nextPlayers[nextClubs[cid].starterIds[r]];
          if (sp && sp.overall < weakestOvr) {
            weakestOvr = sp.overall;
            weakestRole = r;
          }
        }
        const threshold = isMajorT1 ? 860 : 825;
        if (weakestRole && weakestOvr < threshold) {
          const oldId = nextClubs[cid].starterIds[weakestRole];
          const signing = generatePlayer({
            role: weakestRole,
            regionId: c.regionId,
            clubId: c.id,
            minOvr: isMajorT1 ? 830 : 795,
            maxOvr: isMajorT1 ? 905 : 865,
            ageMin: 18,
            ageMax: 23,
            potential: Math.random() < 0.45 ? 'S' : 'A',
          });
          nextPlayers[signing.id] = signing;
          nextClubs[cid] = {
            ...nextClubs[cid],
            starterIds: { ...nextClubs[cid].starterIds, [weakestRole]: signing.id },
          };
          delete nextPlayers[oldId];
        }
      }
    }

    // プレイヤークラブの契約切れ選手（残0年）をFA市場へ放出
    const nextFreeAgentIds = [...state.freeAgentIds];
    const pClubUpdated = { ...nextClubs[pClub.id], starterIds: { ...nextClubs[pClub.id].starterIds }, subIds: [...nextClubs[pClub.id].subIds] };
    for (const role of ROLES) {
      const sid = pClubUpdated.starterIds[role];
      const sp = nextPlayers[sid];
      if (sp && sp.contractYearsLeft <= 0 && !sp.retiringThisYear) {
        nextPlayers[sid] = { ...sp, clubId: null, contractYearsLeft: 0 };
        nextFreeAgentIds.unshift(sid);
        const subMatchIdx = pClubUpdated.subIds.findIndex((id) => nextPlayers[id]?.primaryRole === role);
        if (subMatchIdx >= 0) {
          const subId = pClubUpdated.subIds.splice(subMatchIdx, 1)[0];
          pClubUpdated.starterIds[role] = subId;
          logs.unshift({ week: 1, year: state.year + 1, message: `📤 ${sp.name} (${role}) が契約満了でFA流出！控えの ${nextPlayers[subId]?.name} が昇格しました。`, type: 'INFO' });
        } else {
          const fallback = generatePlayer({
            role,
            regionId: pClub.regionId,
            clubId: pClub.id,
            minOvr: pClub.tier === 1 ? 730 : 655,
            maxOvr: pClub.tier === 1 ? 790 : 715,
            ageMin: 17,
            ageMax: 20,
            potential: 'B',
          });
          nextPlayers[fallback.id] = fallback;
          pClubUpdated.starterIds[role] = fallback.id;
          logs.unshift({ week: 1, year: state.year + 1, message: `📤 ${sp.name} (${role}) が契約満了でFA流出！緊急昇格の ${fallback.name} が加入しました。`, type: 'INFO' });
        }
      }
    }
    pClubUpdated.subIds = pClubUpdated.subIds.filter((id) => {
      const sp = nextPlayers[id];
      if (sp && sp.contractYearsLeft <= 0 && !sp.retiringThisYear) {
        nextPlayers[id] = { ...sp, clubId: null, contractYearsLeft: 0 };
        nextFreeAgentIds.unshift(id);
        logs.unshift({ week: 1, year: state.year + 1, message: `📤 控え ${sp.name} が契約満了によりFA市場へ移籍しました。`, type: 'INFO' });
        return false;
      }
      return true;
    });
    nextClubs[pClub.id] = pClubUpdated;

    // 全Tier1クラブのU-20アカデミー：21歳以上を卒業→国内FA市場へ放出し、新ルーキーを補充
    for (const cid of Object.keys(nextClubs)) {
      const c = nextClubs[cid];
      if (c.tier !== 1) continue;
      if (!c.academyRosterIds) {
        nextClubs[cid] = {
          ...c,
          academyRosterIds: createAcademyRosterForClub(c.id, c.regionId, nextPlayers),
          academyWins: 0,
          academyLosses: 0,
        };
        continue;
      }
      const nextAcad = { ...c.academyRosterIds };
      let acadChanged = false;
      for (const role of ROLES) {
        const aid = nextAcad[role];
        const ap = aid ? nextPlayers[aid] : undefined;
        if (ap && ap.age >= 21) {
          nextPlayers[aid!] = { ...ap, clubId: null, contractYearsLeft: 0, isScouted: true };
          nextFreeAgentIds.unshift(aid!);
          const rookie = generatePlayer({
            role,
            regionId: c.regionId,
            clubId: c.id,
            minOvr: 630,
            maxOvr: 725,
            ageMin: 16,
            ageMax: 18,
            potential: Math.random() < 0.08 ? 'S' : Math.random() < 0.45 ? 'A' : 'B',
          });
          nextPlayers[rookie.id] = rookie;
          nextAcad[role] = rookie.id;
          acadChanged = true;
          if (c.id === pClub.id) {
            logs.unshift({
              week: 1,
              year: state.year + 1,
              message: `🎓 アカデミーの ${ap.name} (${role}, 21歳, OVR ${ap.overall}) が卒業し国内FA市場へ移籍しました（新加入: ${rookie.name}）。`,
              type: 'INFO',
            });
          }
        }
      }
      if (acadChanged) {
        nextClubs[cid] = { ...c, academyRosterIds: nextAcad };
      }
    }

    for (const cid of Object.keys(nextClubs)) {
      nextClubs[cid] = {
        ...nextClubs[cid],
        championshipPoints: 0,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
        // 年度末のファン熱自然減衰（-10% & Tier別上限適用）
        fanPopularity: clampFanPopularity(nextClubs[cid], nextClubs[cid].fanPopularity * 0.9),
      };
    }

    const nextYear = state.year + 1;
    const newSchedule = generateSplitMatchesForLeague(
      sameTierClubs(),
      1,
      10,
      `${region.name} Tier ${pClub.tier} - Split 1`,
      region.isAlwaysHardFearless,
      region.splitFormats.split1
    );

    const offseasonTurns = pClub.tier === 1 ? 3 : 5;
    logs.unshift({
      week: 1,
      year: nextYear,
      message: `🌅 ${nextYear}年シーズン開幕！ストーブリーグ（全${offseasonTurns}ターン）が始まりました。`,
      type: 'INFO',
    });

    return {
      ...state,
      year: nextYear,
      currentWeek: 1,
      phaseMaxTurns: offseasonTurns,
      totalTurns: nextTotalTurns,
      currentPhase: 'OFFSEASON',
      commandsRemainingThisWeek: 2,
      traitCoachingsUsedThisYear: 0,
      shopPurchasesThisYear: {},
      kickoffTopClubsByRegion: undefined,
      clubs: nextClubs,
      players: nextPlayers,
      freeAgentIds: nextFreeAgentIds,
      schedule: newSchedule,
      internationalBonuses: {
        msiExemptMajorRegions: [],
        msiExemptMinorRegions: [],
        worldsExtraMajorRegions: [],
        worldsExtraMinorRegions: [],
      },
      activeInternational: null,
      newsLog: logs,
    };
  }

  return state;
}
