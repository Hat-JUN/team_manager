import { generatePatchMeta } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { calcOverall, generateSplitMatchesForLeague } from '@/engine/worldGenerator';
import {
  ActiveInternationalTournament,
  Club,
  GameState,
  InternationalStandingEntry,
  RegionId,
  Role,
  ScheduledMatch,
  SeasonPhase,
  SeriesFormat,
  TournamentRecord,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

/**
 * 試合が現在のフェーズに属するかを判定する（別フェーズの同じターン番号との混同防止）
 */
export function isMatchInPhase(match: ScheduledMatch, phase: SeasonPhase): boolean {
  const name = match.competitionName;
  switch (phase) {
    case 'SPLIT_1':
      return (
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
      return name.includes('MSI');
    case 'PROMOTION':
      return (
        name.includes('シーズンファイナル') ||
        name.includes('昇格入れ替え戦') ||
        name.includes('プロモーション')
      );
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

function makeIntlStandings(
  teams: Club[],
  groupName: string,
  totalGames: number,
  qualifyCount: number,
  clubsMap: Record<string, Club>,
  playerClubId: string,
  playerOverrideWins?: number,
  playerOverrideLosses?: number
): InternationalStandingEntry[] {
  const avg = teams.reduce((s, c) => s + c.clubPrestige, 0) / Math.max(1, teams.length);
  const entries = teams.map((c) => {
    if (c.id === playerClubId && playerOverrideWins !== undefined && playerOverrideLosses !== undefined) {
      return { clubId: c.id, group: groupName, wins: playerOverrideWins, losses: playerOverrideLosses, status: 'PLAYING' as const };
    }
    const wr = Math.max(0.15, Math.min(0.88, 0.5 + (c.clubPrestige - avg) / 35 + (Math.random() - 0.5) * 0.25));
    const w = Math.round(totalGames * wr);
    return { clubId: c.id, group: groupName, wins: w, losses: Math.max(0, totalGames - w), status: 'PLAYING' as const };
  });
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
  splitNum: 1 | 2 | 3
): void {
  const pClub = { ...nextClubs[state.playerClubId] };
  const rosterIds = [...ROLES.map((r) => pClub.starterIds[r]), ...pClub.subIds];

  const annualPlayerSalary = rosterIds.reduce((sum, id) => {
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
  const leagueDist = pClub.tier === 1 ? 15000 : pClub.tier === 2 ? 7500 : 3500;
  const goldTraitCount = rosterIds.reduce(
    (sum, id) => sum + (state.players[id]?.traits.goldTraits.length ?? 0),
    0
  );
  const mediaMult = 1 + (pClub.facilities.MEDIA_STUDIO - 1) * (1.0 / 7);
  const fanIncome = Math.round((pClub.fanPopularity * 120 + goldTraitCount * 400) * mediaMult);

  const netSplit = leagueDist + fanIncome - splitSalary;
  pClub.funds += netSplit;
  nextClubs[pClub.id] = pClub;

  logs.unshift({
    week: state.currentWeek,
    year: state.year,
    message: `💰 Split ${splitNum} 財務精算: 分配金 +${leagueDist.toLocaleString()} / ファン収益 +${fanIncome.toLocaleString()} / 年俸(1/3) -${splitSalary.toLocaleString()} → 収支 ${netSplit >= 0 ? '+' : ''}${netSplit.toLocaleString()} Cr`,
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
  const sp1Final = nextSchedule.find(
    (m) => m.competitionName.includes('Split 1 プレイオフ決勝') && m.isCompleted
  );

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
  const playerInClash = champions.some((c) => c.id === pClub.id);

  if (playerInClash) {
    const opp1 = champions.find((c) => c.id !== pClub.id) ?? champions[0];
    const opp2 = champions.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;

    if (region.category === 'MINOR') {
      const activeIntl: ActiveInternationalTournament = {
        name: 'Spring Clash',
        step: 1,
        stepLabel: 'STEP 1: プレイイン (マイナー6チーム → 2チーム突破)',
        isHardFearless: false,
        standings: [
          ...minorChamps.map((c) => ({ clubId: c.id, group: 'Play-In (6チーム→2突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...majorChamps.map((c) => ({ clubId: c.id, group: 'メイングループ直行 (メジャー6)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        ],
      };
      nextSchedule.push(
        makeMatch(1, 'Spring Clash STEP1 プレイイン第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
        makeMatch(1, 'Spring Clash STEP1 プレイイン第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', false)
      );
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name} が『Spring Clash』STEP1 プレイインへ出場！（Bo1×2戦）`,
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
      const main8 = [...majorChamps, ...piQualified];
      const half = Math.ceil(main8.length / 2);
      const activeIntl: ActiveInternationalTournament = {
        name: 'Spring Clash',
        step: 2,
        stepLabel: 'STEP 2: メイングループ (8チーム→4強突破)',
        isHardFearless: false,
        standings: [
          ...main8.slice(0, half).map((c) => ({ clubId: c.id, group: 'Group A (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...main8.slice(half).map((c) => ({ clubId: c.id, group: 'Group B (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ],
      };
      nextSchedule.push(
        makeMatch(1, 'Spring Clash STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp1.id, 'Bo3', false),
        makeMatch(2, 'Spring Clash STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
      );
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
  const sp2Final = nextSchedule.find(
    (m) =>
      (m.competitionName.includes('Split 2 プレイオフ決勝') ||
        m.competitionName.includes('Split 2 プレイオフ グランドファイナル')) &&
      m.isCompleted
  );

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
      nextSchedule.push(
        makeMatch(1, 'MSI STEP2 メイン・スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
        makeMatch(2, 'MSI STEP2 メイン・スイス突破戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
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
      nextSchedule.push(
        makeMatch(1, 'MSI STEP1 プレイイン第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
        makeMatch(1, 'MSI STEP1 プレイイン第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', false)
      );
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🌍 ${pClub.name} が『MSI』STEP1 プレイインから出場します（Bo1×2戦）！`,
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

  // Tier 1 (非最下位): Nations Festivalへ
  if (pClub.tier === 1) {
    logs.unshift({
      week: 1,
      year: state.year,
      message: `🌏 5大地域対抗戦『Nations Festival』が開幕しました！`,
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
      phaseMaxTurns: 1,
      totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }

  // Tier 2 / Tier 3: シーズンファイナル (CP上位4チーム) → 優勝チームがプロモーションシリーズへ
  const cpTop = pClub.tier === 2 ? tier2Sorted : tier3Sorted;

  if (cpTop.length >= 4 && cpTop.slice(0, 4).some((c) => c.id === pClub.id)) {
    nextSchedule.push(
      makeMatch(1, `${region.name} Tier ${pClub.tier} シーズンファイナル M1 (Bo5)`, cpTop[0].id, cpTop[1].id, 'Bo5', region.isAlwaysHardFearless),
      makeMatch(1, `${region.name} Tier ${pClub.tier} シーズンファイナル M2 (Bo5)`, cpTop[2].id, cpTop[3].id, 'Bo5', region.isAlwaysHardFearless)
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

  // シーズンファイナル不参加ならNations Festivalへ
  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    internationalBonuses: nextBonuses,
    activeInternational: null,
    currentPhase: 'NATIONS_FESTIVAL',
    currentWeek: 1,
    phaseMaxTurns: 1,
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

  const worldsTeams: Club[] = [];
  let playerWorldsSeed = 99;

  for (const rid of regionIds) {
    const reg = REGIONS[rid];
    const t1 = Object.values(nextClubs)
      .filter((c) => c.regionId === rid && c.tier === 1 && c.championshipPoints > 0)
      .sort((a, b) => b.championshipPoints - a.championshipPoints);
    const hasMajorExtra = nextBonuses.worldsExtraMajorRegions.includes(rid);
    const hasMinorExtra = nextBonuses.worldsExtraMinorRegions.includes(rid);
    const slots = reg.category === 'MAJOR' ? (hasMajorExtra ? 4 : 3) : hasMinorExtra ? 2 : 1;
    t1.slice(0, slots).forEach((c, idx) => {
      worldsTeams.push(c);
      if (c.id === pClub.id) playerWorldsSeed = idx + 1;
    });
  }

  const majorSeed4Teams: Club[] = [];
  const mainDirectTeams: Club[] = [];
  const minorTeams: Club[] = [];
  for (const c of worldsTeams) {
    const reg = REGIONS[c.regionId];
    if (reg.category === 'MINOR') {
      minorTeams.push(c);
    } else {
      const sameReg = worldsTeams.filter((x) => x.regionId === c.regionId);
      const seedIdx = sameReg.findIndex((x) => x.id === c.id);
      if (seedIdx === 3) majorSeed4Teams.push(c);
      else mainDirectTeams.push(c);
    }
  }
  const playInPool = [...majorSeed4Teams, ...minorTeams];
  const playerInWorlds = worldsTeams.some((c) => c.id === pClub.id);

  if (playerInWorlds) {
    const opp1 = worldsTeams.find((c) => c.id !== pClub.id) ?? worldsTeams[0];
    const opp2 = worldsTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
    const isPlayIn = (region.category === 'MAJOR' && playerWorldsSeed === 4) || region.category === 'MINOR';

    if (isPlayIn) {
      const activeIntl: ActiveInternationalTournament = {
        name: 'World Championship',
        step: 1,
        stepLabel: 'STEP 1: プレイイン (Bo5×3勝制)',
        isHardFearless: true,
        standings: [
          ...playInPool.map((c) => ({ clubId: c.id, group: 'STEP 1 Play-In (突破枠争奪)', wins: 0, losses: 0, status: 'PLAYING' as const })),
          ...mainDirectTeams.map((c) => ({ clubId: c.id, group: 'スイスステージ直行', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
        ],
      };
      nextSchedule.push(makeMatch(1, 'Worlds STEP1 プレイイン (Bo5)', pClub.id, opp1.id, 'Bo5', true));
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🏆 ${pClub.name} が『Worlds』STEP1 プレイイン (Bo5) に出場します！`,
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
        currentPhase: 'WORLDS',
        currentWeek: 1,
        phaseMaxTurns: undefined,
        totalTurns: (state.totalTurns ?? state.currentWeek) + 1,
        commandsRemainingThisWeek: 1,
        newsLog: logs,
      };
    } else {
      const piRes = makeIntlStandings(playInPool, 'Play-In', 5, Math.max(1, 16 - mainDirectTeams.length), nextClubs, pClub.id);
      const piQ = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const swiss16 = [...mainDirectTeams, ...piQ];
      const activeIntl: ActiveInternationalTournament = {
        name: 'World Championship',
        step: 2,
        stepLabel: 'STEP 2: スイスステージ (16チーム: 3勝突破 / 3敗敗退)',
        isHardFearless: true,
        standings: swiss16.map((c) => ({ clubId: c.id, group: 'Swiss Stage (16チーム→8突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
      };
      nextSchedule.push(
        makeMatch(1, 'Worlds STEP2 スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', true),
        makeMatch(1, 'Worlds STEP2 スイス第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', true)
      );
      logs.unshift({
        week: 1,
        year: state.year,
        message: `🏆 ${pClub.name}（${region.name} 第${playerWorldsSeed}シード）が『Worlds』スイスステージへ直行！`,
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
  let nextActiveIntl: ActiveInternationalTournament | null | undefined = state.activeInternational;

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
    if (!nextSchedule.some((m) => !m.isCompleted && m.competitionName.includes('Split 1'))) {
      const m = generateSplitMatchesForLeague(
        sameTierClubs(),
        1,
        10,
        `${region.name} Tier ${pClub.tier} - Split 1`,
        region.isAlwaysHardFearless,
        region.splitFormats.split1
      );
      nextSchedule = [...nextSchedule, ...m];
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
      schedule: nextSchedule,
      currentPhase: 'SPLIT_1',
      currentWeek: 1,
      phaseMaxTurns: undefined,
      totalTurns: nextTotalTurns,
      commandsRemainingThisWeek: 1,
      newsLog: logs,
    };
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
      !isPlayoff(m) &&
      (m.competitionName.includes(`Split ${splitNum}`) ||
        m.competitionName.includes('スイスステージ') ||
        m.competitionName.includes('登竜門グループ') ||
        m.competitionName.includes('涅槃グループ'));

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

    // SBL スイスステージ次節生成
    if (
      format === 'BO3_SWISS' &&
      !nextSchedule.some((m) => isPlayoff(m))
    ) {
      const activeSwiss = getSortedClubs(sameTierClubs()).filter(
        (c) => c.splitWins < 3 && c.splitLosses < 3
      );
      const swissPlayedCount = nextSchedule.filter((m) => m.competitionName.includes('スイスステージ')).length;
      if (activeSwiss.length >= 2 && swissPlayedCount < sameTierClubs().length * 2.5) {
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
      settleSplitFinancesAndCP(state, nextClubs, logs, splitNum);
      if (splitNum === 1) {
        return startSpringClashPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
      if (splitNum === 2) {
        return startMsiPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
      }
      return startPromotionOrNationsPhase(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    };

    // ========================================================================
    // VCL 固有プレイオフ: Split 1 (6チーム変則ステップラダー) / Split 2-3 (6チームDE)
    // ========================================================================
    if (pClub.regionId === 'VCL') {
      const poMatches = nextSchedule.filter((m) => isPlayoff(m));
      const anyPlayerPoRemaining = poMatches.filter(
        (m) => !m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      if (anyPlayerPoRemaining.length > 0) {
        const nextW = Math.min(...anyPlayerPoRemaining.map((m) => m.week));
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          currentWeek: Math.max(state.currentWeek + 1, nextW),
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
        };
      }

      // 現在のラウンドのAI未消化試合を完了させる
      nextSchedule = nextSchedule.map((m) =>
        !m.isCompleted && isPlayoff(m) ? simulateMatchInPlace(m, nextClubs, state, false) : m
      );

      if (splitNum === 1) {
        // VCL Split 1: 6チーム・変則ステップラダー (Bo5)
        const seedDecider = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ シード決定戦'));
        const r1a = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R1-A'));
        const r1b = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R1-B'));
        const r2 = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R2'));
        const sf = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ準決勝'));
        const fin = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ決勝'));

        if (!seedDecider) {
          simulateOtherLeaguesSplit(nextClubs, pClub.regionId, pClub.tier, 8);
          const allTier = sameTierClubs();
          const mid = Math.ceil(allTier.length / 2);
          const grpA = getSortedClubs(allTier.slice(0, mid));
          const grpB = getSortedClubs(allTier.slice(mid));
          const qualified6 = [...grpA.slice(0, 3), ...grpB.slice(0, 3)];
          const nextW = state.currentWeek + 1;
          const mSeed = makeMatch(nextW, `VCL Split 1 プレイオフ シード決定戦 (Bo5)`, grpA[0].id, grpB[0].id, 'Bo5', region.isAlwaysHardFearless);
          const mR1a = makeMatch(nextW, `VCL Split 1 プレイオフ R1-A (Bo5)`, grpA[1].id, grpB[2].id, 'Bo5', region.isAlwaysHardFearless);
          const mR1b = makeMatch(nextW, `VCL Split 1 プレイオフ R1-B (Bo5)`, grpB[1].id, grpA[2].id, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mSeed, mR1a, mR1b);
          if (qualified6.some((c) => c.id === pClub.id)) {
            logs.unshift({ week: nextW, year: state.year, message: `🏆 ${pClub.name} が VCL Split 1 プレイオフ（6チーム・変則ステップラダー）へ進出！`, type: 'AWARD' });
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1, newsLog: logs };
          }
          // プレイヤー圏外ならAIで残りを消化
          nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPlayoff(m) ? simulateMatchInPlace(m, nextClubs, state, false) : m));
        }

        const doneSeed = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ シード決定戦'));
        const doneR1a = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R1-A'));
        const doneR1b = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R1-B'));

        if (doneR1a?.winnerClubId && doneR1b?.winnerClubId && !r2) {
          const nextW = state.currentWeek + 1;
          const mR2 = makeMatch(nextW, `VCL Split 1 プレイオフ R2 (Bo5)`, doneR1a.winnerClubId, doneR1b.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mR2);
          if (mR2.homeClubId === pClub.id || mR2.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mR2, nextClubs, state, false);
        }

        const doneR2 = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ R2'));
        if (doneSeed?.winnerClubId && doneR2?.winnerClubId && !sf) {
          const seedLoser = doneSeed.winnerClubId === doneSeed.homeClubId ? doneSeed.awayClubId : doneSeed.homeClubId;
          const nextW = state.currentWeek + 1;
          const mSf = makeMatch(nextW, `VCL Split 1 プレイオフ準決勝 (Bo5)`, seedLoser, doneR2.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mSf);
          if (mSf.homeClubId === pClub.id || mSf.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mSf, nextClubs, state, false);
        }

        const doneSf = nextSchedule.find((m) => m.competitionName.includes('Split 1 プレイオフ準決勝'));
        if (doneSeed?.winnerClubId && doneSf?.winnerClubId && !fin) {
          const nextW = state.currentWeek + 1;
          const mFin = makeMatch(nextW, `VCL Split 1 プレイオフ決勝 (Bo5)`, doneSeed.winnerClubId, doneSf.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mFin);
          if (mFin.homeClubId === pClub.id || mFin.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mFin, nextClubs, state, false);
        }
        return finishSplit();
      } else {
        // VCL Split 2 / Split 3: 6チーム・ダブルエリミネーション (Bo5)
        const r1a = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ R1-A`));
        const ubSf1 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 勝者側SF1`));
        const lbR1 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側R1-A`));
        const ubFin = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 勝者側決勝`));
        const lbR2 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側R2`));
        const lbFin = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側決勝`));
        const gf = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ グランドファイナル`));

        if (!r1a) {
          simulateOtherLeaguesSplit(nextClubs, pClub.regionId, pClub.tier, 18);
          const sorted = getSortedClubs(sameTierClubs());
          const qualified6 = sorted.slice(0, 6);
          const nextW = state.currentWeek + 1;
          nextSchedule.push(
            makeMatch(nextW, `VCL Split ${splitNum} プレイオフ R1-A (Bo5)`, qualified6[2].id, qualified6[5].id, 'Bo5', region.isAlwaysHardFearless),
            makeMatch(nextW, `VCL Split ${splitNum} プレイオフ R1-B (Bo5)`, qualified6[3].id, qualified6[4].id, 'Bo5', region.isAlwaysHardFearless)
          );
          if (qualified6.some((c) => c.id === pClub.id)) {
            logs.unshift({ week: nextW, year: state.year, message: `🏆 ${pClub.name} が VCL Split ${splitNum} プレイオフ（6チーム・ダブルエリミネーション）へ進出！`, type: 'AWARD' });
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1, newsLog: logs };
          }
          nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPlayoff(m) ? simulateMatchInPlace(m, nextClubs, state, false) : m));
        }

        const doneR1a = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ R1-A`));
        const doneR1b = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ R1-B`));
        if (doneR1a?.winnerClubId && doneR1b?.winnerClubId && !ubSf1) {
          const sorted = getSortedClubs(sameTierClubs());
          const nextW = state.currentWeek + 1;
          const mSf1 = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 勝者側SF1 (Bo5)`, sorted[0].id, doneR1b.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          const mSf2 = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 勝者側SF2 (Bo5)`, sorted[1].id, doneR1a.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mSf1, mSf2);
          if (mSf1.homeClubId === pClub.id || mSf1.awayClubId === pClub.id || mSf2.homeClubId === pClub.id || mSf2.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPlayoff(m) ? simulateMatchInPlace(m, nextClubs, state, false) : m));
        }

        const doneSf1 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 勝者側SF1`));
        const doneSf2 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 勝者側SF2`));
        if (doneSf1?.winnerClubId && doneSf2?.winnerClubId && !lbR1 && doneR1a?.winnerClubId && doneR1b?.winnerClubId) {
          const r1aLoser = doneR1a.winnerClubId === doneR1a.homeClubId ? doneR1a.awayClubId : doneR1a.homeClubId;
          const r1bLoser = doneR1b.winnerClubId === doneR1b.homeClubId ? doneR1b.awayClubId : doneR1b.homeClubId;
          const sf1Loser = doneSf1.winnerClubId === doneSf1.homeClubId ? doneSf1.awayClubId : doneSf1.homeClubId;
          const sf2Loser = doneSf2.winnerClubId === doneSf2.homeClubId ? doneSf2.awayClubId : doneSf2.homeClubId;
          const nextW = state.currentWeek + 1;
          const mLbA = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 敗者側R1-A (Bo5)`, r1aLoser, sf1Loser, 'Bo5', region.isAlwaysHardFearless);
          const mLbB = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 敗者側R1-B (Bo5)`, r1bLoser, sf2Loser, 'Bo5', region.isAlwaysHardFearless);
          const mUbF = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 勝者側決勝 (Bo5)`, doneSf1.winnerClubId, doneSf2.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mLbA, mLbB, mUbF);
          if ([mLbA, mLbB, mUbF].some((m) => m.homeClubId === pClub.id || m.awayClubId === pClub.id)) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule = nextSchedule.map((m) => (!m.isCompleted && isPlayoff(m) ? simulateMatchInPlace(m, nextClubs, state, false) : m));
        }

        const doneLbA = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側R1-A`));
        const doneLbB = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側R1-B`));
        if (doneLbA?.winnerClubId && doneLbB?.winnerClubId && !lbR2) {
          const nextW = state.currentWeek + 1;
          const mLb2 = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 敗者側R2 (Bo5)`, doneLbA.winnerClubId, doneLbB.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mLb2);
          if (mLb2.homeClubId === pClub.id || mLb2.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLb2, nextClubs, state, false);
        }

        const doneUbF = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 勝者側決勝`));
        const doneLb2 = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側R2`));
        if (doneUbF?.winnerClubId && doneLb2?.winnerClubId && !lbFin) {
          const ubFLoser = doneUbF.winnerClubId === doneUbF.homeClubId ? doneUbF.awayClubId : doneUbF.homeClubId;
          const nextW = state.currentWeek + 1;
          const mLbF = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ 敗者側決勝 (Bo5)`, ubFLoser, doneLb2.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mLbF);
          if (mLbF.homeClubId === pClub.id || mLbF.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mLbF, nextClubs, state, false);
        }

        const doneLbF = nextSchedule.find((m) => m.competitionName.includes(`Split ${splitNum} プレイオフ 敗者側決勝`));
        if (doneUbF?.winnerClubId && doneLbF?.winnerClubId && !gf) {
          const nextW = state.currentWeek + 1;
          const mGf = makeMatch(nextW, `VCL Split ${splitNum} プレイオフ グランドファイナル (Bo5)`, doneUbF.winnerClubId, doneLbF.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
          nextSchedule.push(mGf);
          if (mGf.homeClubId === pClub.id || mGf.awayClubId === pClub.id) {
            return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
          }
          nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(mGf, nextClubs, state, false);
        }
        return finishSplit();
      }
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
      if (wins >= 1) {
        const opp1 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        const opp2 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== opp1.id) ?? opp1;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, 'Spring Clash STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp1.id, 'Bo3', false),
          makeMatch(nextW + 1, 'Spring Clash STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
        );
        if (region.category === 'MINOR' && !nextBonuses.msiExemptMinorRegions.includes(pClub.regionId)) {
          nextBonuses = { ...nextBonuses, msiExemptMinorRegions: [...nextBonuses.msiExemptMinorRegions, pClub.regionId] };
        }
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
        const majorDirect = nextActiveIntl.standings
          .filter((s) => s.group.includes('メイングループ直行'))
          .map((s) => nextClubs[s.clubId])
          .filter(Boolean);
        const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
        const main8 = Array.from(new Set([...majorDirect, ...piQualified, pClub]));
        const half = Math.ceil(main8.length / 2);
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 2,
          stepLabel: 'STEP 2: メイングループ (8チーム→4強突破)',
          standings: [
            ...main8.slice(0, half).map((c) => ({ clubId: c.id, group: 'Group A (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
            ...main8.slice(half).map((c) => ({ clubId: c.id, group: 'Group B (Bo3)', wins: 0, losses: 0, status: 'PLAYING' as const })),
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

      if (wins >= 1) {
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
        const playerWonSf = sf1.winnerClubId === pClub.id || sf2.winnerClubId === pClub.id;
        if (playerWonSf) {
          const nextW = state.currentWeek + 1;
          nextSchedule.push(
            makeMatch(nextW, 'Spring Clash 決勝 (Bo5)', sf1.winnerClubId, sf2.winnerClubId, 'Bo5', true)
          );
          if (region.category === 'MAJOR' && !nextBonuses.msiExemptMajorRegions.includes(pClub.regionId)) {
            nextBonuses = { ...nextBonuses, msiExemptMajorRegions: [...nextBonuses.msiExemptMajorRegions, pClub.regionId] };
          }
          return {
            ...state,
            clubs: nextClubs,
            schedule: nextSchedule,
            internationalBonuses: nextBonuses,
            currentWeek: nextW,
            totalTurns: nextTotalTurns,
            commandsRemainingThisWeek: 1,
          };
        }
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
      (m) => !m.isCompleted && m.competitionName.includes('MSI') && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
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

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 1) {
      const piDone = nextSchedule.filter(
        (m) => m.competitionName.includes('MSI STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = piDone.filter((m) => m.winnerClubId === pClub.id).length;
      if (wins >= 1) {
        const opp1 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        const opp2 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== opp1.id) ?? opp1;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, 'MSI STEP2 メイン・スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
          makeMatch(nextW + 1, 'MSI STEP2 メイン・スイス突破戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
        );
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 2,
          stepLabel: 'STEP 2: メイン・スイスステージ (16チーム: 3勝突破 / 3敗脱落)',
        };
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は MSI プレイインで敗退しました。`, type: 'INFO' });
      return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 2) {
      const swissDone = nextSchedule.filter(
        (m) => m.competitionName.includes('MSI STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
      );
      const wins = swissDone.filter((m) => m.winnerClubId === pClub.id).length;
      if (wins >= 1) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'MSI STEP3 ノックアウト準々決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
        const updatedIntl: ActiveInternationalTournament = {
          ...nextActiveIntl,
          step: 3,
          stepLabel: 'STEP 3: ノックアウトステージ (8チームDE Bo5 ハードフィアレス)',
          isHardFearless: true,
        };
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: updatedIntl,
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は MSI スイスステージで敗退しました。`, type: 'INFO' });
      return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'MSI' && nextActiveIntl.step === 3) {
      const qf = nextSchedule.find((m) => m.competitionName.includes('MSI STEP3 ノックアウト準々決勝'));
      const sf = nextSchedule.find((m) => m.competitionName.includes('MSI STEP3 ノックアウト準決勝'));
      const gf = nextSchedule.find((m) => m.competitionName.includes('MSI STEP3 グランドファイナル'));

      if (qf?.isCompleted && qf.winnerClubId === pClub.id && !sf) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== qf.awayClubId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'MSI STEP3 ノックアウト準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }
      if (sf?.isCompleted && sf.winnerClubId === pClub.id && !gf) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== sf.awayClubId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'MSI STEP3 グランドファイナル (Bo5)', pClub.id, opp.id, 'Bo5', true));
        if (region.category === 'MAJOR' && !nextBonuses.worldsExtraMajorRegions.includes(pClub.regionId)) {
          nextBonuses = { ...nextBonuses, worldsExtraMajorRegions: [...nextBonuses.worldsExtraMajorRegions, pClub.regionId] };
        }
        return { ...state, clubs: nextClubs, schedule: nextSchedule, internationalBonuses: nextBonuses, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }

      // 賞金精算
      if (gf?.isCompleted) {
        const prize = gf.winnerClubId === pClub.id ? 80000 : 45000;
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (gf.winnerClubId === pClub.id ? 70 : 40)),
        };
        logs.unshift({ week: state.currentWeek, year: state.year, message: `💰 MSI 賞金 +${prize.toLocaleString()} Cr を獲得！`, type: 'FINANCE' });
      } else if (sf?.isCompleted) {
        nextClubs[pClub.id] = { ...nextClubs[pClub.id], funds: nextClubs[pClub.id].funds + 25000 };
        logs.unshift({ week: state.currentWeek, year: state.year, message: `💰 MSI ベスト4賞金 +25,000 Cr を獲得！`, type: 'FINANCE' });
      } else if (qf?.isCompleted) {
        nextClubs[pClub.id] = { ...nextClubs[pClub.id], funds: nextClubs[pClub.id].funds + 15000 };
        logs.unshift({ week: state.currentWeek, year: state.year, message: `💰 MSI ベスト8賞金 +15,000 Cr を獲得！`, type: 'FINANCE' });
      }
    }

    return transitionToSplit(state, 3, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
  }

  // ==========================================================================
  // 5. PROMOTION (シーズンファイナル & プロモーションシリーズ)
  // ==========================================================================
  if (state.currentPhase === 'PROMOTION') {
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

    const m1 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M1'));
    const m2 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M2'));
    const m3 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M3'));
    const m4 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M4'));
    const promo = nextSchedule.find((m) => m.competitionName.includes('プロモーションシリーズ') || m.competitionName.includes('昇格入れ替え戦'));

    if (m1?.winnerClubId && m2?.winnerClubId && !m3) {
      const m1Loser = m1.winnerClubId === m1.homeClubId ? m1.awayClubId : m1.homeClubId;
      const nextW = state.currentWeek + 1;
      const nm3 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M3 敗者戦 (Bo5)`, m1Loser, m2.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
      nextSchedule.push(nm3);
      if (nm3.homeClubId === pClub.id || nm3.awayClubId === pClub.id) {
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(nm3, nextClubs, state, false);
    }

    const doneM3 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M3'));
    if (m1?.winnerClubId && doneM3?.winnerClubId && !m4) {
      const nextW = state.currentWeek + 1;
      const nm4 = makeMatch(nextW, `${region.name} Tier ${pClub.tier} シーズンファイナル M4 決勝 (Bo5)`, m1.winnerClubId, doneM3.winnerClubId, 'Bo5', region.isAlwaysHardFearless);
      nextSchedule.push(nm4);
      if (nm4.homeClubId === pClub.id || nm4.awayClubId === pClub.id) {
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }
      nextSchedule[nextSchedule.length - 1] = simulateMatchInPlace(nm4, nextClubs, state, false);
    }

    const doneM4 = nextSchedule.find((m) => m.competitionName.includes('シーズンファイナル M4'));
    if (doneM4?.isCompleted && !promo && (pClub.tier === 2 || pClub.tier === 3)) {
      const targetUpperTier = pClub.tier === 2 ? 1 : 2;
      const upperBottom = Object.values(nextClubs)
        .filter((c) => c.regionId === pClub.regionId && c.tier === targetUpperTier)
        .sort((a, b) => a.championshipPoints - b.championshipPoints)[0];
      if (upperBottom && doneM4.winnerClubId === pClub.id) {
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
        nextClubs[winnerId] = { ...winnerClub, tier: upperTier, championshipPoints: 0 };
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

    return {
      ...state,
      clubs: nextClubs,
      schedule: nextSchedule,
      currentPhase: 'NATIONS_FESTIVAL',
      currentWeek: 1,
      phaseMaxTurns: 1,
      totalTurns: nextTotalTurns,
      commandsRemainingThisWeek: 2,
      newsLog: logs,
    };
  }

  // ==========================================================================
  // 6. NATIONS_FESTIVAL (1ターン -> WORLDS)
  // ==========================================================================
  if (state.currentPhase === 'NATIONS_FESTIVAL') {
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
      week: 1,
      year: state.year,
      message: `🌏 5大地域対抗戦『Nations Festival』閉幕！優勝地域: ${winnerRegion.name}！`,
      type: 'AWARD',
    });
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
        currentWeek: Math.max(state.currentWeek + 1, nextW),
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 1) {
      const pi = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP1 プレイイン'));
      if (pi?.winnerClubId === pClub.id) {
        const opp1 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        const opp2 = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== opp1.id) ?? opp1;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(
          makeMatch(nextW, 'Worlds STEP2 スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', true),
          makeMatch(nextW, 'Worlds STEP2 スイス第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', true)
        );
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: { ...nextActiveIntl, step: 2, stepLabel: 'STEP 2: スイスステージ (16チーム: 3勝突破 / 3敗敗退)' },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds プレイインで敗退しました。`, type: 'INFO' });
      return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 2) {
      const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
      const nextW = state.currentWeek + 1;
      nextSchedule.push(makeMatch(nextW, 'Worlds STEP3 スイス突破/敗退決定戦 (Bo3)', pClub.id, opp.id, 'Bo3', true));
      return {
        ...state,
        clubs: nextClubs,
        schedule: nextSchedule,
        activeInternational: { ...nextActiveIntl, step: 3, stepLabel: 'STEP 3: スイス突破・敗退決定戦 (Bo3)' },
        currentWeek: nextW,
        totalTurns: nextTotalTurns,
        commandsRemainingThisWeek: 1,
      };
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 3) {
      const decider = nextSchedule.find((m) => m.competitionName.includes('Worlds STEP3 スイス突破'));
      if (decider?.winnerClubId === pClub.id) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== decider.awayClubId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'Worlds 準々決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
        return {
          ...state,
          clubs: nextClubs,
          schedule: nextSchedule,
          activeInternational: { ...nextActiveIntl, step: 4, stepLabel: 'STEP 4: ノックアウト・ファイナル8 (Bo5 / 決勝Bo7)' },
          currentWeek: nextW,
          totalTurns: nextTotalTurns,
          commandsRemainingThisWeek: 1,
        };
      }
      logs.unshift({ week: state.currentWeek, year: state.year, message: `😢 ${pClub.name} は Worlds スイスステージで敗退しました。`, type: 'INFO' });
      return transitionToAwardsSettlement(state, nextClubs, nextSchedule, nextHistory, nextBonuses, logs);
    }

    if (nextActiveIntl?.name === 'World Championship' && nextActiveIntl.step === 4) {
      const qf = nextSchedule.find((m) => m.competitionName.includes('Worlds 準々決勝'));
      const sf = nextSchedule.find((m) => m.competitionName.includes('Worlds 準決勝'));
      const gf = nextSchedule.find((m) => m.competitionName.includes('Worlds 決勝'));

      if (qf?.isCompleted && qf.winnerClubId === pClub.id && !sf) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== qf.awayClubId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'Worlds 準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }
      if (sf?.isCompleted && sf.winnerClubId === pClub.id && !gf) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== sf.awayClubId) ?? pClub;
        const nextW = state.currentWeek + 1;
        nextSchedule.push(makeMatch(nextW, 'Worlds 決勝 (Bo7 ブラインドピック)', pClub.id, opp.id, 'Bo7', true, true));
        return { ...state, clubs: nextClubs, schedule: nextSchedule, currentWeek: nextW, totalTurns: nextTotalTurns, commandsRemainingThisWeek: 1 };
      }

      if (qf?.isCompleted) {
        let prize = 50000;
        let label = 'ベスト8';
        if (gf?.winnerClubId === pClub.id) {
          prize = 300000;
          label = '🏆 世界王者（優勝）';
        } else if (sf?.winnerClubId === pClub.id) {
          prize = 180000;
          label = '🥈 準優勝';
        } else if (qf.winnerClubId === pClub.id) {
          prize = 100000;
          label = 'ベスト4';
        }
        nextClubs[pClub.id] = {
          ...nextClubs[pClub.id],
          funds: nextClubs[pClub.id].funds + prize,
          fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + 120),
        };
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `💰 Worlds 成績「${label}」により賞金 +${prize.toLocaleString()} Cr を獲得しました！`,
          type: 'FINANCE',
        });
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
      if (p.age >= 27) {
        p.stats = {
          ...p.stats,
          LAN: Math.max(400, p.stats.LAN - 5),
          MEC: Math.max(400, p.stats.MEC - 5),
        };
        p.overall = calcOverall(p.stats);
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

    for (const cid of Object.keys(nextClubs)) {
      nextClubs[cid] = {
        ...nextClubs[cid],
        championshipPoints: 0,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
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

    logs.unshift({
      week: 1,
      year: nextYear,
      message: `🌅 ${nextYear}年シーズン開幕！ストーブリーグ（全5ターン）が始まりました。`,
      type: 'INFO',
    });

    return {
      ...state,
      year: nextYear,
      currentWeek: 1,
      phaseMaxTurns: 5,
      totalTurns: nextTotalTurns,
      currentPhase: 'OFFSEASON',
      commandsRemainingThisWeek: 2,
      clubs: nextClubs,
      players: nextPlayers,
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
