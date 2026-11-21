import { generatePatchMeta } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { generateSplitMatchesForLeague } from '@/engine/worldGenerator';
import {
  ActiveInternationalTournament,
  Club,
  GameState,
  InternationalStandingEntry,
  RegionId,
  ScheduledMatch,
  SeriesFormat,
  TournamentRecord,
} from '@/types/game';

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
 * 週の境界（Split終了・国際大会・プロモーション開始時）で次のスケジュールと大会結果を生成する
 */
export function processSeasonTransitions(
  state: GameState,
  completedWeek: number
): GameState {
  const nextClubs = { ...state.clubs };
  const nextHistory = [...(state.tournamentHistory ?? [])];
  const logs = [...state.newsLog];
  let nextSchedule = [...state.schedule];

  const pClub = nextClubs[state.playerClubId];
  const region = REGIONS[state.playerRegionId];
  const regionIds = Object.keys(REGIONS) as RegionId[];

  const sameTierClubs = () =>
    Object.values(nextClubs).filter(
      (c) => c.regionId === pClub.regionId && c.tier === pClub.tier
    );

  // ========================================================================
  // リージョン固有：ASL Stage 2 上下グループ再編 (W21->W22 Split2 / W35->W36 Split3)
  // ========================================================================
  const currentFormat =
    completedWeek <= 12
      ? region.splitFormats.split1
      : completedWeek <= 28
      ? region.splitFormats.split2
      : region.splitFormats.split3;

  if (currentFormat === 'BO3_2STAGE_UPPER_LOWER' && (completedWeek === 21 || completedWeek === 35)) {
    const splitNum = completedWeek === 21 ? 2 : 3;
    const endW = completedWeek === 21 ? 25 : 38;
    const sorted = getSortedClubs(sameTierClubs());
    const upperCut = Math.max(2, Math.ceil(sorted.length * 0.57));
    const upperGroup = sorted.slice(0, upperCut);
    const lowerGroup = sorted.slice(upperCut);
    const upperMatches = generateSplitMatchesForLeague(
      upperGroup,
      completedWeek + 1,
      endW,
      `${region.name} Split ${splitNum} [登竜門グループ]`,
      region.isAlwaysHardFearless,
      'BO3_SINGLE_RR'
    );
    const lowerMatches = generateSplitMatchesForLeague(
      lowerGroup,
      completedWeek + 1,
      endW,
      `${region.name} Split ${splitNum} [涅槃グループ]`,
      region.isAlwaysHardFearless,
      'BO3_SINGLE_RR'
    );
    nextSchedule = [...nextSchedule, ...upperMatches, ...lowerMatches];
    logs.unshift({
      week: completedWeek + 1,
      year: state.year,
      message: `🔀 ${region.name} Stage 2 再編！上位「登竜門グループ」・下位「涅槃グループ」の戦いが始まります。`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // リージョン固有：SBL スイスステージ次節マッチング (3勝突破 / 3敗脱落)
  // ========================================================================
  if (
    currentFormat === 'BO3_SWISS' &&
    ((completedWeek >= 6 && completedWeek <= 9) ||
      (completedWeek >= 17 && completedWeek <= 20) ||
      (completedWeek >= 33 && completedWeek <= 36))
  ) {
    const active = getSortedClubs(sameTierClubs()).filter(
      (c) => c.splitWins < 3 && c.splitLosses < 3
    );
    for (let i = 0; i + 1 < active.length; i += 2) {
      nextSchedule.push(
        makeMatch(
          completedWeek + 1,
          `${region.name} スイスステージ次節`,
          active[i].id,
          active[i + 1].id,
          'Bo3',
          region.isAlwaysHardFearless
        )
      );
    }
  }

  // ========================================================================
  // 国内プレイオフ Bo5 生成 (W10->W11 Split1 / W25->W26 Split2 / W38->W39 Split3)
  // ========================================================================
  if (completedWeek === 10 || completedWeek === 25 || completedWeek === 38) {
    const splitNum = completedWeek === 10 ? 1 : completedWeek === 25 ? 2 : 3;
    const gamesCount = splitNum === 2 ? 18 : 14;
    simulateOtherLeaguesSplit(nextClubs, pClub.regionId, pClub.tier, gamesCount);

    const targetWeek = completedWeek + 1;
    const myLeague = getSortedClubs(sameTierClubs());
    if (myLeague.length >= 4) {
      nextSchedule.push(
        makeMatch(targetWeek, `${region.name} Split ${splitNum} プレイオフ準決勝 SF1 (Bo5)`, myLeague[0].id, myLeague[3].id, 'Bo5', region.isAlwaysHardFearless),
        makeMatch(targetWeek, `${region.name} Split ${splitNum} プレイオフ準決勝 SF2 (Bo5)`, myLeague[1].id, myLeague[2].id, 'Bo5', region.isAlwaysHardFearless)
      );
      const myRank = myLeague.findIndex((c) => c.id === pClub.id) + 1;
      if (myRank >= 1 && myRank <= 4) {
        logs.unshift({
          week: targetWeek,
          year: state.year,
          message: `🏆 ${pClub.name}（${myRank}位）が Split ${splitNum} プレイオフ準決勝（Bo5）へ進出しました！`,
          type: 'AWARD',
        });
      }
    }
  }

  // 準決勝勝者同士で決勝 (W11->W12 / W26->W27 / W39->W40)
  if (completedWeek === 11 || completedWeek === 26 || completedWeek === 39) {
    const splitNum = completedWeek === 11 ? 1 : completedWeek === 26 ? 2 : 3;
    const targetWeek = completedWeek + 1;
    const sf1 = nextSchedule.find((m) => m.week === completedWeek && m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝 SF1`));
    const sf2 = nextSchedule.find((m) => m.week === completedWeek && m.competitionName.includes(`Split ${splitNum} プレイオフ準決勝 SF2`));
    if (sf1?.winnerClubId && sf2?.winnerClubId) {
      nextSchedule.push(
        makeMatch(targetWeek, `${region.name} Split ${splitNum} プレイオフ決勝 (Bo5)`, sf1.winnerClubId, sf2.winnerClubId, 'Bo5', region.isAlwaysHardFearless)
      );
    }
  }

  // ========================================================================
  // W12終了 -> W13: Spring Clash (12チーム: 3STEP制)
  // ========================================================================
  let nextBonuses = state.internationalBonuses ?? {
    msiExemptMajorRegions: [],
    msiExemptMinorRegions: [],
    worldsExtraMajorRegions: [],
    worldsExtraMinorRegions: [],
  };
  let nextActiveIntl: ActiveInternationalTournament | null | undefined = state.activeInternational;

  const makeIntlStandings = (
    teams: Club[],
    groupName: string,
    totalGames: number,
    qualifyCount: number,
    playerOverrideWins?: number,
    playerOverrideLosses?: number
  ): InternationalStandingEntry[] => {
    const avg = teams.reduce((s, c) => s + c.clubPrestige, 0) / Math.max(1, teams.length);
    const entries = teams.map((c) => {
      if (c.id === pClub.id && playerOverrideWins !== undefined && playerOverrideLosses !== undefined) {
        return { clubId: c.id, group: groupName, wins: playerOverrideWins, losses: playerOverrideLosses, status: 'PLAYING' as const };
      }
      const wr = Math.max(0.15, Math.min(0.88, 0.5 + (c.clubPrestige - avg) / 35 + (Math.random() - 0.5) * 0.25));
      const w = Math.round(totalGames * wr);
      return { clubId: c.id, group: groupName, wins: w, losses: Math.max(0, totalGames - w), status: 'PLAYING' as const };
    });
    entries.sort((a, b) => b.wins - a.wins || (nextClubs[b.clubId]?.clubPrestige ?? 0) - (nextClubs[a.clubId]?.clubPrestige ?? 0));
    return entries.map((e, idx) => ({
      ...e,
      status: idx < qualifyCount ? 'QUALIFIED' : 'ELIMINATED',
    }));
  };

  if (completedWeek === 12) {
    const sp1Final = nextSchedule.find(
      (m) => m.week === 12 && m.competitionName.includes('Split 1 プレイオフ決勝') && m.isCompleted
    );
    const champions: Club[] = [];
    for (const rid of regionIds) {
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      if (rid === pClub.regionId && pClub.tier === 1 && sp1Final?.winnerClubId && nextClubs[sp1Final.winnerClubId]) {
        champions.push(nextClubs[sp1Final.winnerClubId]);
      } else if (t1[0]) {
        champions.push(t1[0]);
      }
    }
    const minorChamps = champions.filter((c) => REGIONS[c.regionId].category === 'MINOR');
    const majorChamps = champions.filter((c) => REGIONS[c.regionId].category === 'MAJOR');
    nextActiveIntl = {
      name: 'Spring Clash',
      step: 1,
      stepLabel: 'STEP 1: プレイイン (マイナー6チーム → 2チーム突破)',
      isHardFearless: false,
      standings: [
        ...minorChamps.map((c) => ({ clubId: c.id, group: 'Play-In (6チーム→2突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ...majorChamps.map((c) => ({ clubId: c.id, group: 'メイングループ直行 (メジャー6)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
      ],
    };
    const playerInClash = champions.some((c) => c.id === pClub.id);
    if (playerInClash) {
      const opp1 = champions.find((c) => c.id !== pClub.id) ?? champions[0];
      const opp2 = champions.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
      if (region.category === 'MINOR') {
        nextSchedule.push(
          makeMatch(13, 'Spring Clash STEP1 プレイイン (Bo1)', pClub.id, opp1.id, 'Bo1', false),
          makeMatch(13, 'Spring Clash STEP1 プレイイン第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', false)
        );
        logs.unshift({
          week: 13,
          year: state.year,
          message: `🌍 ${pClub.name} が『Spring Clash』STEP1 プレイインへ出場！上位2枠でメイン＆MSI免除権獲得！`,
          type: 'AWARD',
        });
      } else {
        nextSchedule.push(
          makeMatch(14, 'Spring Clash STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp1.id, 'Bo3', false),
          makeMatch(14, 'Spring Clash STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
        );
        logs.unshift({
          week: 13,
          year: state.year,
          message: `🌍 ${pClub.name}（メジャー王者）が『Spring Clash』STEP2 メイングループへ直行します！`,
          type: 'AWARD',
        });
      }
    } else {
      const rec = simulateBackgroundTournament('Spring Clash', state.year, champions, state, true);
      nextHistory.unshift(rec);
      const majorRegions = champions.filter((c) => REGIONS[c.regionId].category === 'MAJOR').slice(0, 2).map((c) => c.regionId);
      const minorRegions = champions.filter((c) => REGIONS[c.regionId].category === 'MINOR').slice(0, 2).map((c) => c.regionId);
      nextBonuses = { ...nextBonuses, msiExemptMajorRegions: majorRegions, msiExemptMinorRegions: minorRegions };
      logs.unshift({
        week: 13,
        year: state.year,
        message: `🌍 Spring Clash 開幕！優勝候補は ${rec.championName}。`,
        type: 'INFO',
      });
    }
  }

  // W13終了 -> W14: Spring Clash マイナープレイイン突破判定
  if (completedWeek === 13) {
    const piMatches = nextSchedule.filter(
      (m) => m.week === 13 && m.competitionName.includes('Spring Clash STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (piMatches.length > 0) {
      const wins = piMatches.filter((m) => m.winnerClubId === pClub.id).length;
      if (wins >= 1) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(
          makeMatch(14, 'Spring Clash STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp.id, 'Bo3', false),
          makeMatch(14, 'Spring Clash STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp.id, 'Bo3', false)
        );
        if (!nextBonuses.msiExemptMinorRegions.includes(pClub.regionId)) {
          nextBonuses = { ...nextBonuses, msiExemptMinorRegions: [...nextBonuses.msiExemptMinorRegions, pClub.regionId] };
        }
        logs.unshift({
          week: 14,
          year: state.year,
          message: `🎉 ${pClub.name} がプレイイン突破！メイングループ進出＆自地域にMSIプレイイン免除権をもたらしました！`,
          type: 'AWARD',
        });
      } else {
        logs.unshift({ week: 14, year: state.year, message: `😢 ${pClub.name} は Spring Clash プレイインで敗退しました。`, type: 'INFO' });
      }
    }
  }

  // W13終了 -> W14: Spring Clash メイングループ (8チーム: 4チーム×2組) 更新
  if (completedWeek === 13 && nextActiveIntl?.name === 'Spring Clash') {
    const minorPool = nextActiveIntl.standings
      .filter((s) => s.group.includes('Play-In'))
      .map((s) => nextClubs[s.clubId])
      .filter(Boolean);
    const majorPool = nextActiveIntl.standings
      .filter((s) => s.group.includes('直行'))
      .map((s) => nextClubs[s.clubId])
      .filter(Boolean);
    const piRes = makeIntlStandings(minorPool, 'Play-In', 5, 2);
    const piWinners = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
    const main8 = [...majorPool, ...piWinners];
    const gA = main8.filter((_, i) => i % 2 === 0);
    const gB = main8.filter((_, i) => i % 2 === 1);
    nextActiveIntl = {
      name: 'Spring Clash',
      step: 2,
      stepLabel: 'STEP 2: メイングループ (4チーム×2組 Bo3 → 各組上位2チーム突破)',
      isHardFearless: false,
      standings: [
        ...gA.map((c) => ({ clubId: c.id, group: 'Group A (4チーム→2突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ...gB.map((c) => ({ clubId: c.id, group: 'Group B (4チーム→2突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
      ],
    };
  }

  // W14終了 -> W15: Spring Clash STEP3 プレイオフ (4チームDE Bo5 ハードフィアレス)
  if (completedWeek === 14 && nextActiveIntl?.name === 'Spring Clash') {
    const gAClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Group A')).map((s) => nextClubs[s.clubId]).filter(Boolean);
    const gBClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Group B')).map((s) => nextClubs[s.clubId]).filter(Boolean);
    const resA = makeIntlStandings(gAClubs, 'Group A', 3, 2);
    const resB = makeIntlStandings(gBClubs, 'Group B', 3, 2);
    nextActiveIntl = {
      name: 'Spring Clash',
      step: 3,
      stepLabel: 'STEP 3: プレイオフ (4チーム・ダブルエリミネーション Bo5 ハードフィアレス)',
      isHardFearless: true,
      standings: [...resA, ...resB],
    };
  }
  if (completedWeek === 14) {
    const grpMatches = nextSchedule.filter(
      (m) => m.week === 14 && m.competitionName.includes('Spring Clash STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (grpMatches.length > 0) {
      const wins = grpMatches.filter((m) => m.winnerClubId === pClub.id).length;
      if (wins >= 1) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(makeMatch(15, 'Spring Clash STEP3 プレイオフ準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
      } else {
        logs.unshift({ week: 15, year: state.year, message: `😢 ${pClub.name} は Spring Clash メイングループで敗退しました。`, type: 'INFO' });
      }
    }
  }

  // W15終了 -> W16: Spring Clash 決勝 (Bo5) & 勝利でMSI第2シード免除権確定
  if (completedWeek === 15) {
    const sf = nextSchedule.find((m) => m.week === 15 && m.competitionName.includes('Spring Clash STEP3') && m.isCompleted);
    if (sf?.winnerClubId === pClub.id) {
      const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== sf.awayClubId) ?? pClub;
      nextSchedule.push(makeMatch(16, 'Spring Clash 決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
      if (region.category === 'MAJOR' && !nextBonuses.msiExemptMajorRegions.includes(pClub.regionId)) {
        nextBonuses = { ...nextBonuses, msiExemptMajorRegions: [...nextBonuses.msiExemptMajorRegions, pClub.regionId] };
      }
    }
  }

  // ========================================================================
  // W16終了 -> W17: Split 2 開幕 (Spring Clash 賞金精算 & Split 1 CP 付与)
  // ========================================================================
  if (completedWeek === 16) {
    if (nextActiveIntl?.name === 'Spring Clash') {
      nextActiveIntl = null;
    }
    const clashFinal = nextSchedule.find((m) => m.week === 16 && m.competitionName.includes('Spring Clash 決勝') && m.isCompleted);
    const clashSf = nextSchedule.find((m) => m.week === 15 && m.competitionName.includes('Spring Clash STEP3') && m.isCompleted);
    if (clashFinal && (clashFinal.homeClubId === pClub.id || clashFinal.awayClubId === pClub.id)) {
      const prize = clashFinal.winnerClubId === pClub.id ? 40000 : 25000;
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (clashFinal.winnerClubId === pClub.id ? 50 : 30)),
      };
      logs.unshift({ week: 16, year: state.year, message: `💰 Spring Clash 賞金 +${prize.toLocaleString()} Cr を獲得！`, type: 'FINANCE' });
    } else if (clashSf && (clashSf.homeClubId === pClub.id || clashSf.awayClubId === pClub.id)) {
      nextClubs[pClub.id] = { ...nextClubs[pClub.id], funds: nextClubs[pClub.id].funds + 15000 };
      logs.unshift({ week: 16, year: state.year, message: `💰 Spring Clash ベスト4賞金 +15,000 Cr を獲得！`, type: 'FINANCE' });
    }
    const sp1Bonus = [100, 70, 50, 35, 25, 18, 12, 8];
    for (const rid of regionIds) {
      for (const t of [1, 2, 3] as const) {
        const list = getSortedClubs(
          Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === t)
        );
        list.forEach((c, idx) => {
          const rankPts = sp1Bonus[idx] ?? c.splitWins * 5;
          nextClubs[c.id] = {
            ...c,
            championshipPoints: c.championshipPoints + rankPts + c.splitWins * 3,
            splitWins: 0,
            splitLosses: 0,
            splitGameDiff: 0,
          };
        });
      }
    }
    const matches = generateSplitMatchesForLeague(
      sameTierClubs(),
      17,
      25,
      `${region.name} Tier ${pClub.tier} - Split 2`,
      region.isAlwaysHardFearless,
      region.splitFormats.split2
    );
    nextSchedule = [...nextSchedule, ...matches];
    logs.unshift({
      week: 17,
      year: state.year,
      message: `⚔️ Split 2（Spring）が開幕しました！（Split 1 サーキットポイント確定）`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // W28終了 -> W29: MSI (18チーム: 3STEP制・Spring Clash免除権連動)
  // ========================================================================
  if (completedWeek === 28) {
    const sp2Final = nextSchedule.find(
      (m) => m.week === 27 && m.competitionName.includes('Split 2 プレイオフ決勝') && m.isCompleted
    );
    const msiTeams: Club[] = [];
    let playerSeedRank: 1 | 2 = 1;

    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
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

    // 18チームを直行10チームとプレイイン8チームに分類して activeInternational へ登録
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
    nextActiveIntl = {
      name: 'MSI',
      step: 1,
      stepLabel: 'STEP 1: プレイイン (8チームBo1総当たり→6突破 / 直行10チーム待機)',
      isHardFearless: false,
      standings: [
        ...playInClubs.map((c) => ({ clubId: c.id, group: 'STEP 1 Play-In (8チーム→6突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ...directSwissClubs.map((c) => ({ clubId: c.id, group: 'メイン・スイス直行 (10チーム)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
      ],
    };

    const playerInMsi = msiTeams.some((c) => c.id === pClub.id);
    if (playerInMsi) {
      const opp1 = msiTeams.find((c) => c.id !== pClub.id) ?? msiTeams[0];
      const opp2 = msiTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
      const isDirectSwiss =
        (region.category === 'MAJOR' &&
          (playerSeedRank === 1 || nextBonuses.msiExemptMajorRegions.includes(pClub.regionId))) ||
        (region.category === 'MINOR' && nextBonuses.msiExemptMinorRegions.includes(pClub.regionId));

      if (isDirectSwiss) {
        nextSchedule.push(
          makeMatch(30, 'MSI STEP2 メイン・スイス第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
          makeMatch(30, 'MSI STEP2 メイン・スイス突破戦 (Bo3)', pClub.id, opp2.id, 'Bo3', false)
        );
        logs.unshift({
          week: 29,
          year: state.year,
          message: `🏆 ${pClub.name} はプレイイン免除で『MSI』STEP2 メイン・スイスステージへ直行！`,
          type: 'AWARD',
        });
      } else {
        nextSchedule.push(
          makeMatch(29, 'MSI STEP1 プレイイン第1戦 (Bo1)', pClub.id, opp1.id, 'Bo1', false),
          makeMatch(29, 'MSI STEP1 プレイイン第2戦 (Bo1)', pClub.id, opp2.id, 'Bo1', false)
        );
        logs.unshift({
          week: 29,
          year: state.year,
          message: `🌍 ${pClub.name} が『MSI』STEP1 プレイインから出場します（上位6枠でスイス突破）！`,
          type: 'AWARD',
        });
      }
    } else {
      const rec = simulateBackgroundTournament('MSI', state.year, msiTeams, state, true);
      nextHistory.unshift(rec);
      const majors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MAJOR').slice(0, 2).map((c) => c.regionId);
      const minors = msiTeams.filter((c) => REGIONS[c.regionId].category === 'MINOR').slice(0, 2).map((c) => c.regionId);
      nextBonuses = { ...nextBonuses, worldsExtraMajorRegions: majors, worldsExtraMinorRegions: minors };
      logs.unshift({
        week: 29,
        year: state.year,
        message: `🌍 夏国際大会『MSI』開催！${rec.championName} が世界を制覇！`,
        type: 'INFO',
      });
    }
  }

  // W29終了 -> W30: MSI プレイイン結果確定 & STEP 2 メイン・スイス (16チーム: 3勝突破/3敗脱落)
  if (completedWeek === 29) {
    if (nextActiveIntl?.name === 'MSI') {
      const piClubs = nextActiveIntl.standings
        .filter((s) => s.group.includes('Play-In'))
        .map((s) => nextClubs[s.clubId])
        .filter(Boolean);
      const directClubs = nextActiveIntl.standings
        .filter((s) => s.group.includes('直行'))
        .map((s) => nextClubs[s.clubId])
        .filter(Boolean);
      const piRes = makeIntlStandings(piClubs, 'Play-In', 7, 6);
      const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const swiss16 = [...directClubs, ...piQualified];
      nextActiveIntl = {
        name: 'MSI',
        step: 2,
        stepLabel: 'STEP 2: メイン・スイスステージ (16チーム: 3勝突破 / 3敗脱落)',
        isHardFearless: false,
        standings: swiss16.map((c) => ({
          clubId: c.id,
          group: 'Main Swiss (16チーム→8突破)',
          wins: 0,
          losses: 0,
          status: 'PLAYING' as const,
        })),
      };
    }
    const pi = nextSchedule.filter((m) => m.week === 29 && m.competitionName.includes('MSI STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id));
    if (pi.length > 0) {
      if (pi.some((m) => m.winnerClubId === pClub.id)) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(
          makeMatch(30, 'MSI STEP2 メイン・スイス第1戦 (Bo1)', pClub.id, opp.id, 'Bo1', false),
          makeMatch(30, 'MSI STEP2 メイン・スイス突破戦 (Bo3)', pClub.id, opp.id, 'Bo3', false)
        );
      } else {
        logs.unshift({ week: 30, year: state.year, message: `😢 ${pClub.name} は MSI プレイインで敗退しました。`, type: 'INFO' });
      }
    }
  }

  // W30終了 -> W31: MSI スイス結果確定 & STEP 3 ノックアウト (8チームDE Bo5 ハードフィアレス)
  if (completedWeek === 30) {
    if (nextActiveIntl?.name === 'MSI') {
      const swissClubs = nextActiveIntl.standings.map((s) => nextClubs[s.clubId]).filter(Boolean);
      const swMatches = nextSchedule.filter((m) => m.week === 30 && m.competitionName.includes('MSI STEP2') && m.isCompleted);
      const pWins = swMatches.filter((m) => m.winnerClubId === pClub.id).length;
      const swissRes = makeIntlStandings(
        swissClubs,
        'Main Swiss (16チーム→8突破)',
        4,
        8,
        swMatches.length > 0 ? (pWins >= 1 ? 3 : 1) : undefined,
        swMatches.length > 0 ? (pWins >= 1 ? 1 : 3) : undefined
      );
      nextActiveIntl = {
        name: 'MSI',
        step: 3,
        stepLabel: 'STEP 3: ノックアウト (8チーム・ダブルエリミネーション Bo5 ハードフィアレス)',
        isHardFearless: true,
        standings: swissRes,
      };
    }
    const sw = nextSchedule.filter((m) => m.week === 30 && m.competitionName.includes('MSI STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id));
    if (sw.length > 0) {
      if (sw.some((m) => m.winnerClubId === pClub.id)) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(makeMatch(31, 'MSI STEP3 ノックアウト準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true));
      } else {
        logs.unshift({ week: 31, year: state.year, message: `😢 ${pClub.name} は MSI スイスステージで敗退しました（賞金なし）。`, type: 'INFO' });
      }
    }
  }

  // W31終了 -> W32: MSI 決勝 (Bo5) & Worlds追加枠確定
  if (completedWeek === 31) {
    const ko = nextSchedule.find((m) => m.week === 31 && m.competitionName.includes('MSI STEP3') && m.isCompleted);
    if (ko?.winnerClubId === pClub.id) {
      const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId && c.id !== ko.awayClubId) ?? pClub;
      nextSchedule.push(makeMatch(32, 'MSI グランドファイナル (Bo5)', pClub.id, opp.id, 'Bo5', true));
      if (region.category === 'MAJOR' && !nextBonuses.worldsExtraMajorRegions.includes(pClub.regionId)) {
        nextBonuses = { ...nextBonuses, worldsExtraMajorRegions: [...nextBonuses.worldsExtraMajorRegions, pClub.regionId] };
      } else if (region.category === 'MINOR' && !nextBonuses.worldsExtraMinorRegions.includes(pClub.regionId)) {
        nextBonuses = { ...nextBonuses, worldsExtraMinorRegions: [...nextBonuses.worldsExtraMinorRegions, pClub.regionId] };
      }
    }
  }

  // ========================================================================
  // W32終了 -> W33: Split 3 開幕 (MSI 賞金精算 & Split 2 順位別 CP 付与)
  // ========================================================================
  if (completedWeek === 32) {
    if (nextActiveIntl?.name === 'MSI') {
      nextActiveIntl = null;
    }
    const msiGf = nextSchedule.find((m) => m.week === 32 && m.competitionName.includes('MSI グランドファイナル') && m.isCompleted);
    const msiKo = nextSchedule.find((m) => m.week === 31 && m.competitionName.includes('MSI STEP3') && m.isCompleted);
    if (msiGf && (msiGf.homeClubId === pClub.id || msiGf.awayClubId === pClub.id)) {
      const prize = msiGf.winnerClubId === pClub.id ? 80000 : 50000;
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (msiGf.winnerClubId === pClub.id ? 80 : 50)),
      };
      logs.unshift({ week: 32, year: state.year, message: `💰 MSI 賞金 +${prize.toLocaleString()} Cr を獲得！`, type: 'FINANCE' });
    } else if (msiKo && (msiKo.homeClubId === pClub.id || msiKo.awayClubId === pClub.id)) {
      nextClubs[pClub.id] = { ...nextClubs[pClub.id], funds: nextClubs[pClub.id].funds + 30000 };
      logs.unshift({ week: 32, year: state.year, message: `💰 MSI ベスト8賞金 +30,000 Cr を獲得！`, type: 'FINANCE' });
    }
    const sp2Bonus = [130, 90, 65, 45, 30, 22, 15, 10];
    for (const rid of regionIds) {
      for (const t of [1, 2, 3] as const) {
        const list = getSortedClubs(
          Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === t)
        );
        list.forEach((c, idx) => {
          const rankPts = sp2Bonus[idx] ?? c.splitWins * 7;
          nextClubs[c.id] = {
            ...c,
            championshipPoints: c.championshipPoints + rankPts + c.splitWins * 4,
            splitWins: 0,
            splitLosses: 0,
            splitGameDiff: 0,
          };
        });
      }
    }
    const matches = generateSplitMatchesForLeague(
      sameTierClubs(),
      33,
      38,
      `${region.name} Tier ${pClub.tier} - Split 3`,
      region.isAlwaysHardFearless,
      region.splitFormats.split3
    );
    nextSchedule = [...nextSchedule, ...matches];
    logs.unshift({
      week: 33,
      year: state.year,
      message: `🔥 年間集大成 Split 3（Summer）が開幕！シーズンファイナル（SP3王者＋年間CP上位3枠）を懸けた戦いが始まります。`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // W40終了 -> W41: Tier 2/3 シーズンファイナル (4チーム ダブルエリミネーション Bo5)
  // ========================================================================
  if (completedWeek === 40 && pClub.tier >= 2) {
    // Split 3 CP 加算
    const sp3Bonus = [160, 110, 80, 55, 35, 25, 15, 10];
    const poolRaw = sameTierClubs().filter((c) => (pClub.tier === 2 ? !c.isAcademyTeam : true));
    const sortedSp3 = getSortedClubs(poolRaw);
    sortedSp3.forEach((c, idx) => {
      nextClubs[c.id] = {
        ...nextClubs[c.id],
        championshipPoints: nextClubs[c.id].championshipPoints + (sp3Bonus[idx] ?? 0),
      };
    });

    // 第1シード: Split 3 プレイオフ決勝勝者 (なければ Split 3 1位)
    const sp3FinalMatch = nextSchedule.find(
      (m) => m.week === 40 && m.competitionName.includes('Split 3 プレイオフ決勝') && m.isCompleted
    );
    const seed1 =
      (sp3FinalMatch?.winnerClubId ? nextClubs[sp3FinalMatch.winnerClubId] : undefined) ??
      sortedSp3[0];

    // 第2〜4シード: SP3王者を除いた年間CP上位3チーム
    const cpRanked = poolRaw
      .filter((c) => c.id !== seed1.id)
      .sort((a, b) => nextClubs[b.id].championshipPoints - nextClubs[a.id].championshipPoints);

    const seed2 = cpRanked[0] ?? sortedSp3[1];
    const seed3 = cpRanked[1] ?? sortedSp3[2];
    const seed4 = cpRanked[2] ?? sortedSp3[3];

    if (seed1 && seed2 && seed3 && seed4) {
      // M1 (Seed1 vs Seed4) / M2 (Seed2 vs Seed3) を W41 に生成
      nextSchedule.push(
        makeMatch(41, 'シーズンファイナル M1 [勝者側1回戦 Bo5]', seed1.id, seed4.id, 'Bo5', true),
        makeMatch(41, 'シーズンファイナル M2 [勝者側1回戦 Bo5]', seed2.id, seed3.id, 'Bo5', true)
      );
      const inFinals = [seed1.id, seed2.id, seed3.id, seed4.id].includes(pClub.id);
      logs.unshift({
        week: 41,
        year: state.year,
        message: inFinals
          ? `🏆 ${pClub.name} が『シーズンファイナル (4チームDE・Bo5)』へ進出！（出場: #1 ${seed1.shortName}, #2 ${seed2.shortName}, #3 ${seed3.shortName}, #4 ${seed4.shortName}）`
          : `📋 シーズンファイナル開幕（#1 ${seed1.shortName}, #2 ${seed2.shortName}, #3 ${seed3.shortName}, #4 ${seed4.shortName}）。${pClub.name} は敗退しました。`,
        type: inFinals ? 'AWARD' : 'INFO',
      });
    }
  }

  // ========================================================================
  // W41終了 -> W42: シーズンファイナル M3(勝者決勝) & M4(敗者1回戦)
  // ========================================================================
  if (completedWeek === 41 && pClub.tier >= 2) {
    const m1 = nextSchedule.find((m) => m.week === 41 && m.competitionName.includes('シーズンファイナル M1'));
    const m2 = nextSchedule.find((m) => m.week === 41 && m.competitionName.includes('シーズンファイナル M2'));
    if (m1?.winnerClubId && m2?.winnerClubId) {
      const m1Loser = m1.winnerClubId === m1.homeClubId ? m1.awayClubId : m1.homeClubId;
      const m2Loser = m2.winnerClubId === m2.homeClubId ? m2.awayClubId : m2.homeClubId;
      nextSchedule.push(
        makeMatch(42, 'シーズンファイナル M3 [勝者側決勝 Bo5]', m1.winnerClubId, m2.winnerClubId, 'Bo5', true),
        makeMatch(42, 'シーズンファイナル M4 [敗者側1回戦 Bo5]', m1Loser, m2Loser, 'Bo5', true)
      );
    }
  }

  // ========================================================================
  // W42終了 -> W43: シーズンファイナル M5(最終進出決定戦) & プロモ1枠目
  // ========================================================================
  if (completedWeek === 42 && pClub.tier >= 2) {
    const m3 = nextSchedule.find((m) => m.week === 42 && m.competitionName.includes('シーズンファイナル M3'));
    const m4 = nextSchedule.find((m) => m.week === 42 && m.competitionName.includes('シーズンファイナル M4'));
    if (m3?.winnerClubId && m4?.winnerClubId) {
      const m3Loser = m3.winnerClubId === m3.homeClubId ? m3.awayClubId : m3.homeClubId;
      nextSchedule.push(
        makeMatch(43, 'シーズンファイナル M5 [最終進出決定戦 Bo5]', m3Loser, m4.winnerClubId, 'Bo5', true)
      );
      if (m3.winnerClubId === pClub.id) {
        const upperBottom = getSortedClubs(
          Object.values(nextClubs).filter(
            (c) => c.regionId === pClub.regionId && c.tier === pClub.tier - 1 && (pClub.tier - 1 === 2 ? !c.isAcademyTeam : true)
          )
        ).slice(-2);
        const opp = upperBottom[0] ?? nextClubs[m3Loser];
        nextSchedule.push(
          makeMatch(44, `10月プロモーション (Tier ${pClub.tier - 1} 昇格入れ替え戦 Bo5)`, pClub.id, opp.id, 'Bo5', region.isAlwaysHardFearless)
        );
        logs.unshift({
          week: 43,
          year: state.year,
          message: `🎉 ${pClub.name} が勝者側決勝(M3)を制し、10月プロモーション進出1枠目を獲得！`,
          type: 'AWARD',
        });
      }
    }
  }

  // ========================================================================
  // W43終了 -> W44: M5勝者のプロモーション入れ替え戦生成
  // ========================================================================
  if (completedWeek === 43 && pClub.tier >= 2) {
    const m5 = nextSchedule.find((m) => m.week === 43 && m.competitionName.includes('シーズンファイナル M5'));
    if (m5?.winnerClubId === pClub.id) {
      const upperBottom = getSortedClubs(
        Object.values(nextClubs).filter(
          (c) => c.regionId === pClub.regionId && c.tier === pClub.tier - 1 && (pClub.tier - 1 === 2 ? !c.isAcademyTeam : true)
        )
      ).slice(-2);
      const opp = upperBottom[1] ?? upperBottom[0] ?? pClub;
      nextSchedule.push(
        makeMatch(44, `10月プロモーション (Tier ${pClub.tier - 1} 昇格入れ替え戦 Bo5)`, pClub.id, opp.id, 'Bo5', region.isAlwaysHardFearless)
      );
      logs.unshift({
        week: 44,
        year: state.year,
        message: `🔥 ${pClub.name} が最終進出決定戦(M5)を制し、10月プロモーション進出2枠目を獲得！`,
        type: 'AWARD',
      });
    }
  }

  // ========================================================================
  // W44終了 -> W45: 昇降格スワップ確定 & Nations Festival (24チーム・6国家連合)
  // ========================================================================
  if (completedWeek === 44) {
    // 10月プロモーション本番（W44）の結果で昇格＆相手クラブ降格の完全スワップ
    const promoMatch = nextSchedule.find(
      (m) =>
        m.week === 44 &&
        m.competitionName.includes('10月プロモーション') &&
        m.isCompleted &&
        (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (promoMatch && promoMatch.winnerClubId === pClub.id && pClub.tier > 1) {
      const oldTier = pClub.tier;
      const newTier = (pClub.tier - 1) as 1 | 2;
      const loserId =
        promoMatch.homeClubId === pClub.id ? promoMatch.awayClubId : promoMatch.homeClubId;

      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        tier: newTier,
        funds: nextClubs[pClub.id].funds + (newTier === 1 ? 15000 : 5000),
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + 40),
      };
      if (nextClubs[loserId] && nextClubs[loserId].tier === newTier) {
        nextClubs[loserId] = {
          ...nextClubs[loserId],
          tier: oldTier,
        };
      }
      logs.unshift({
        week: 44,
        year: state.year,
        message: `🎉 昇格達成！！${pClub.name} が入れ替え戦を制し Tier ${newTier} へ昇格（${nextClubs[loserId]?.shortName ?? '敗者'} は Tier ${oldTier} へ降格）！`,
        type: 'AWARD',
      });
    }

    const festivalTeams: Club[] = [];
    for (const rid of regionIds) {
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      if (t1[0]) festivalTeams.push(t1[0]);
    }
    // 5ポイント・クラッシュ形式シミュレーション（4v4団体戦: 先鋒1pt / 次鋒1pt / 副将1pt / 大将Bo3=2pt）
    const unions = ['UNION_1', 'UNION_2', 'UNION_3', 'UNION_4', 'UNION_5', 'UNION_6'];
    const unionScores = unions.map((uid) => {
      const teams = festivalTeams.filter((c) => REGIONS[c.regionId].nationsUnionId === uid);
      const power = teams.reduce((s, c) => s + c.clubPrestige, 0);
      return { uid, teams, score: power + Math.random() * 25 };
    });
    unionScores.sort((a, b) => b.score - a.score);
    const winUnion = unionScores[0];
    const runnerUnion = unionScores[1];
    const champTeam = winUnion?.teams[0] ?? festivalTeams[0];
    const rec: TournamentRecord = {
      id: `hist_${state.year}_Nations_Festival`,
      year: state.year,
      name: 'Nations Festival (5ポイント・クラッシュ)',
      championClubId: champTeam.id,
      championName: `${winUnion?.uid} (${winUnion?.teams.map((t) => t.shortName).join('+')})`,
      runnerUpName: `${runnerUnion?.uid} (${runnerUnion?.teams.map((t) => t.shortName).join('+')})`,
      top8ClubIds: festivalTeams.slice(0, 8).map((c) => c.id),
    };
    nextHistory.unshift(rec);
    logs.unshift({
      week: 45,
      year: state.year,
      message: `🏳️ 国家連合対抗戦『Nations Festival』5ポイント・クラッシュ決着！${rec.championName} が優勝！`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // W47終了 -> W48: World Championship (28チーム: 4STEP制・全試合ハードフィアレス)
  // ========================================================================
  if (completedWeek === 47) {
    const sp3Final = nextSchedule.find(
      (m) => m.week === 40 && m.competitionName.includes('Split 3 プレイオフ決勝') && m.isCompleted
    );
    const worldsTeams: Club[] = [];
    let playerSeedIndex = 99;

    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      const extraSlot =
        (reg.category === 'MAJOR' && nextBonuses.worldsExtraMajorRegions.includes(rid)) ||
        (reg.category === 'MINOR' && nextBonuses.worldsExtraMinorRegions.includes(rid))
          ? 1
          : 0;
      const slots = (reg.category === 'MAJOR' ? 3 : 1) + extraSlot;

      if (rid === pClub.regionId && pClub.tier === 1) {
        const pickedIds = new Set<string>();
        const regionSelected: Club[] = [];
        if (sp3Final?.winnerClubId && nextClubs[sp3Final.winnerClubId]?.tier === 1) {
          regionSelected.push(nextClubs[sp3Final.winnerClubId]);
          pickedIds.add(sp3Final.winnerClubId);
        }
        if (sp3Final?.isCompleted && regionSelected.length < slots) {
          const loserId = sp3Final.winnerClubId === sp3Final.homeClubId ? sp3Final.awayClubId : sp3Final.homeClubId;
          if (nextClubs[loserId]?.tier === 1 && !pickedIds.has(loserId)) {
            regionSelected.push(nextClubs[loserId]);
            pickedIds.add(loserId);
          }
        }
        const byCp = [...t1].sort((a, b) => b.championshipPoints - a.championshipPoints);
        for (const c of byCp) {
          if (regionSelected.length >= slots) break;
          if (!pickedIds.has(c.id)) {
            regionSelected.push(c);
            pickedIds.add(c.id);
          }
        }
        const idx = regionSelected.findIndex((c) => c.id === pClub.id);
        if (idx >= 0) playerSeedIndex = idx + 1;
        worldsTeams.push(...regionSelected);
      } else {
        for (let i = 0; i < slots && t1[i]; i++) {
          worldsTeams.push(t1[i]);
        }
      }
    }

    // 28チームをプレイイン12チーム・直行16チームに分類して activeInternational へ登録
    const direct16 = worldsTeams.slice(0, 16);
    const playIn12 = worldsTeams.slice(16, 28);
    nextActiveIntl = {
      name: 'World Championship',
      step: 1,
      stepLabel: 'STEP 1: オープニング・プレイイン (12チームGSL → 4チーム突破 / 直行16チーム待機)',
      isHardFearless: true,
      standings: [
        ...playIn12.map((c) => ({ clubId: c.id, group: 'STEP 1 Play-In (12チーム→4突破)', wins: 0, losses: 0, status: 'PLAYING' as const })),
        ...direct16.map((c) => ({ clubId: c.id, group: 'メイングループ直行 (16チーム)', wins: 0, losses: 0, status: 'QUALIFIED' as const })),
      ],
    };

    const playerInWorlds = worldsTeams.some((c) => c.id === pClub.id);
    if (playerInWorlds) {
      const opp1 = worldsTeams.find((c) => c.id !== pClub.id) ?? worldsTeams[0];
      const opp2 = worldsTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
      const myRegionSlots =
        (region.category === 'MAJOR' ? 3 : 1) +
        ((region.category === 'MAJOR' && nextBonuses.worldsExtraMajorRegions.includes(pClub.regionId)) ||
        (region.category === 'MINOR' && nextBonuses.worldsExtraMinorRegions.includes(pClub.regionId))
          ? 1
          : 0);

      // 全12リージョン最下位シードは STEP1 オープニング・プレイインへ
      if (playerSeedIndex === myRegionSlots) {
        nextSchedule.push(
          makeMatch(48, 'Worlds STEP1 プレイインGSL (Bo3)', pClub.id, opp1.id, 'Bo3', true)
        );
        logs.unshift({
          week: 48,
          year: state.year,
          message: `👑 ${pClub.name} (第${playerSeedIndex}シード) が『Worlds』STEP1 プレイインへ出陣！`,
          type: 'AWARD',
        });
      } else {
        nextSchedule.push(
          makeMatch(49, 'Worlds STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp1.id, 'Bo3', true),
          makeMatch(49, 'Worlds STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp2.id, 'Bo3', true)
        );
        logs.unshift({
          week: 48,
          year: state.year,
          message: `👑 ${pClub.name} (第${playerSeedIndex}シード) が『Worlds』STEP2 メイングループへ直行！`,
          type: 'AWARD',
        });
      }
    } else {
      const rec = simulateBackgroundTournament('World Championship', state.year, worldsTeams, state, true, true);
      nextHistory.unshift(rec);
      logs.unshift({
        week: 48,
        year: state.year,
        message: `👑 2027 World Championship 閉幕！世界王者は ${rec.championName}（準優勝: ${rec.runnerUpName}）！`,
        type: 'AWARD',
      });
    }
  }

  // W48終了 -> W49: Worlds メイングループ (5チーム×4組 = 20チーム)
  if (completedWeek === 48) {
    if (nextActiveIntl?.name === 'World Championship') {
      const piClubs = nextActiveIntl.standings.filter((s) => s.group.includes('Play-In')).map((s) => nextClubs[s.clubId]).filter(Boolean);
      const directClubs = nextActiveIntl.standings.filter((s) => s.group.includes('直行')).map((s) => nextClubs[s.clubId]).filter(Boolean);
      const piRes = makeIntlStandings(piClubs, 'Play-In', 3, 4);
      const piQualified = piRes.filter((e) => e.status === 'QUALIFIED').map((e) => nextClubs[e.clubId]).filter(Boolean);
      const main20 = [...directClubs, ...piQualified];
      const groupNames = ['Group A', 'Group B', 'Group C', 'Group D'];
      nextActiveIntl = {
        name: 'World Championship',
        step: 2,
        stepLabel: 'STEP 2: メイン・グループステージ (5チーム×4組 Bo3 → 1位ベスト8直行 / 2〜4位ステップラダー)',
        isHardFearless: true,
        standings: main20.map((c, idx) => ({
          clubId: c.id,
          group: `${groupNames[idx % 4]} (5チーム)`,
          wins: 0,
          losses: 0,
          status: 'PLAYING' as const,
        })),
      };
    }
    const pi = nextSchedule.find((m) => m.week === 48 && m.competitionName.includes('Worlds STEP1') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id));
    if (pi) {
      if (pi.winnerClubId === pClub.id) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(
          makeMatch(49, 'Worlds STEP2 メイングループ第1戦 (Bo3)', pClub.id, opp.id, 'Bo3', true),
          makeMatch(49, 'Worlds STEP2 メイングループ第2戦 (Bo3)', pClub.id, opp.id, 'Bo3', true)
        );
      } else {
        logs.unshift({ week: 49, year: state.year, message: `😢 ${pClub.name} は Worlds プレイインで敗退しました。`, type: 'INFO' });
      }
    }
  }

  // W49終了 -> W50/51: Worlds STEP2結果 (2勝ならステップラダー免除でベスト8直行 / 1勝1敗ならステップラダー)
  if (completedWeek === 49) {
    if (nextActiveIntl?.name === 'World Championship') {
      const updatedStandings: InternationalStandingEntry[] = [];
      for (const gName of ['Group A', 'Group B', 'Group C', 'Group D']) {
        const gClubs = nextActiveIntl.standings
          .filter((s) => s.group.startsWith(gName))
          .map((s) => nextClubs[s.clubId])
          .filter(Boolean);
        const res = makeIntlStandings(gClubs, `${gName} (5チーム)`, 4, 4);
        updatedStandings.push(...res);
      }
      nextActiveIntl = {
        name: 'World Championship',
        step: 3,
        stepLabel: 'STEP 3: ステップラダー・ノックアウト (各組2〜4位 Bo5 / 各組1位はベスト8直行)',
        isHardFearless: true,
        standings: updatedStandings,
      };
    }
    const grp = nextSchedule.filter((m) => m.week === 49 && m.competitionName.includes('Worlds STEP2') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id));
    if (grp.length > 0) {
      const wins = grp.filter((m) => m.winnerClubId === pClub.id).length;
      const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
      if (wins >= 2) {
        nextSchedule.push(
          makeMatch(51, 'Worlds STEP4 ファイナル8 準々決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true),
          makeMatch(51, 'Worlds STEP4 準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true),
          makeMatch(51, 'Worlds STEP4 グランドファイナル (Bo7 / Game7ブラインド)', pClub.id, opp.id, 'Bo7', true, true)
        );
        logs.unshift({
          week: 50,
          year: state.year,
          message: `🔥 ${pClub.name} がグループ1位通過！STEP3 ステップラダーを免除しベスト8直行！！`,
          type: 'AWARD',
        });
      } else if (wins === 1) {
        nextSchedule.push(
          makeMatch(50, 'Worlds STEP3 ステップラダー (Bo5)', pClub.id, opp.id, 'Bo5', true)
        );
        logs.unshift({
          week: 50,
          year: state.year,
          message: `⚔️ ${pClub.name} は STEP3 ステップラダー・ノックアウト（Bo5）へ回ります！`,
          type: 'INFO',
        });
      } else {
        logs.unshift({ week: 50, year: state.year, message: `😢 ${pClub.name} は Worlds グループステージで敗退しました。`, type: 'INFO' });
      }
    }
  }

  // W50終了 -> W51: ステップラダー勝者がファイナル8へ
  if (completedWeek === 50) {
    const sl = nextSchedule.find((m) => m.week === 50 && m.competitionName.includes('Worlds STEP3') && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id));
    if (sl) {
      if (sl.winnerClubId === pClub.id) {
        const opp = Object.values(nextClubs).find((c) => c.tier === 1 && c.regionId !== pClub.regionId) ?? pClub;
        nextSchedule.push(
          makeMatch(51, 'Worlds STEP4 ファイナル8 準々決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true),
          makeMatch(51, 'Worlds STEP4 準決勝 (Bo5)', pClub.id, opp.id, 'Bo5', true),
          makeMatch(51, 'Worlds STEP4 グランドファイナル (Bo7 / Game7ブラインド)', pClub.id, opp.id, 'Bo7', true, true)
        );
      } else {
        logs.unshift({ week: 51, year: state.year, message: `😢 ${pClub.name} は Worlds ステップラダーで敗退しました（賞金なし）。`, type: 'INFO' });
      }
    }
  }

  // W51終了時のプレイヤーWorlds賞金精算
  if (completedWeek === 51) {
    if (nextActiveIntl?.name === 'World Championship') {
      nextActiveIntl = null;
    }
    const qf = nextSchedule.find((m) => m.week === 51 && m.competitionName.includes('準々決勝') && m.isCompleted);
    const sf = nextSchedule.find((m) => m.week === 51 && m.competitionName.includes('準決勝') && m.isCompleted);
    const gf = nextSchedule.find((m) => m.week === 51 && m.competitionName.includes('グランドファイナル') && m.isCompleted);

    if (qf) {
      let prize = 50000;
      let label = 'ベスト8';
      if (gf?.winnerClubId === pClub.id) {
        prize = 300000;
        label = '🏆 世界王者（優勝）';
      } else if (sf?.winnerClubId === pClub.id) {
        prize = 180000;
        label = '🥈 準優勝';
      } else if (qf?.winnerClubId === pClub.id) {
        prize = 100000;
        label = 'ベスト4';
      }
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + 120),
      };
      logs.unshift({
        week: 51,
        year: state.year,
        message: `💰 Worlds 成績「${label}」により賞金 +${prize.toLocaleString()} Cr を獲得しました！`,
        type: 'FINANCE',
      });
    }
  }

  // パッチ更新（スプリット・国際大会の切り替わり）
  let nextPatch = state.currentPatch;
  const patchSchedule: Record<number, { ver: string; label: string }> = {
    12: { ver: `${String(state.year).slice(-2)}.2`, label: 'Spring Clash メタ' },
    16: { ver: `${String(state.year).slice(-2)}.3`, label: 'Split 2 開幕メタ' },
    28: { ver: `${String(state.year).slice(-2)}.4`, label: 'MSI 真夏メタ' },
    32: { ver: `${String(state.year).slice(-2)}.5`, label: 'Split 3 終盤メタ' },
    47: { ver: `${String(state.year).slice(-2)}.6`, label: 'Worlds 頂上決戦メタ' },
  };
  if (patchSchedule[completedWeek]) {
    const info = patchSchedule[completedWeek];
    nextPatch = generatePatchMeta(info.ver, info.label);
    logs.unshift({
      week: completedWeek + 1,
      year: state.year,
      message: `🔧 Patch ${nextPatch.version} (${nextPatch.label}) 配信！有利構成: ${nextPatch.favoredArchetype} / メタバフ ${nextPatch.buffedChampionIds.length}体。`,
      type: 'INFO',
    });
  }

  return {
    ...state,
    clubs: nextClubs,
    schedule: nextSchedule,
    tournamentHistory: nextHistory,
    currentPatch: nextPatch,
    internationalBonuses: nextBonuses,
    activeInternational: nextActiveIntl,
    newsLog: logs,
  };
}
