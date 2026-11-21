import { generatePatchMeta } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { generateSplitMatchesForLeague } from '@/engine/worldGenerator';
import {
  Club,
  GameState,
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
  // W12終了 -> W13: Spring Clash (12チーム: Split 1 プレイオフ王者が自動出場)
  // ========================================================================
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
    const playerInClash = champions.some((c) => c.id === pClub.id);
    if (playerInClash) {
      const opp = champions.find((c) => c.id !== pClub.id) ?? champions[0];
      nextSchedule.push(
        makeMatch(13, 'Spring Clash - グループ戦', pClub.id, opp.id, 'Bo3', false),
        makeMatch(15, 'Spring Clash - プレイオフ (Bo5)', pClub.id, champions[1]?.id ?? opp.id, 'Bo5', true)
      );
      logs.unshift({
        week: 13,
        year: state.year,
        message: `🌍 ${pClub.name} が春国際大会『Spring Clash』へ出場します！`,
        type: 'AWARD',
      });
    } else {
      const rec = simulateBackgroundTournament('Spring Clash', state.year, champions, state, true);
      nextHistory.unshift(rec);
      logs.unshift({
        week: 13,
        year: state.year,
        message: `🌍 Spring Clash 開幕！優勝候補は ${rec.championName}。`,
        type: 'INFO',
      });
    }
  }

  // ========================================================================
  // W16終了 -> W17: Split 2 開幕 (Spring Clash 賞金精算 & Split 1 CP 付与)
  // ========================================================================
  if (completedWeek === 16) {
    const clashPo = nextSchedule.find(
      (m) => m.week === 15 && m.competitionName.includes('Spring Clash') && m.isCompleted
    );
    if (clashPo && (clashPo.homeClubId === pClub.id || clashPo.awayClubId === pClub.id)) {
      const prize = clashPo.winnerClubId === pClub.id ? 40000 : 20000;
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (clashPo.winnerClubId === pClub.id ? 45 : 20)),
      };
      logs.unshift({
        week: 16,
        year: state.year,
        message: `💰 Spring Clash 賞金 +${prize.toLocaleString()} Cr を獲得しました！`,
        type: 'FINANCE',
      });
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
  // W28終了 -> W29: MSI (18チーム: Split 2 プレイオフ優勝・準優勝が出場)
  // ========================================================================
  if (completedWeek === 28) {
    const sp2Final = nextSchedule.find(
      (m) => m.week === 27 && m.competitionName.includes('Split 2 プレイオフ決勝') && m.isCompleted
    );
    const msiTeams: Club[] = [];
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
        if (reg.category === 'MAJOR' && seed2 && seed2.id !== seed1?.id) msiTeams.push(seed2);
      } else {
        if (t1[0]) msiTeams.push(t1[0]);
        if (reg.category === 'MAJOR' && t1[1]) msiTeams.push(t1[1]);
      }
    }
    const playerInMsi = msiTeams.some((c) => c.id === pClub.id);
    if (playerInMsi) {
      const opp1 = msiTeams.find((c) => c.id !== pClub.id) ?? msiTeams[0];
      const opp2 = msiTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
      nextSchedule.push(
        makeMatch(29, 'MSI - スイスステージ', pClub.id, opp1.id, 'Bo3', false),
        makeMatch(31, 'MSI - ノックアウト (Bo5)', pClub.id, opp2.id, 'Bo5', true)
      );
      logs.unshift({
        week: 29,
        year: state.year,
        message: `🏆 ${pClub.name} が夏国際大会『MSI』へ進出！ベスト8以上で賞金獲得！`,
        type: 'AWARD',
      });
    } else {
      const rec = simulateBackgroundTournament('MSI', state.year, msiTeams, state, true);
      nextHistory.unshift(rec);
      logs.unshift({
        week: 29,
        year: state.year,
        message: `🌍 夏国際大会『MSI』開催！${rec.championName} が世界を制覇！`,
        type: 'INFO',
      });
    }
  }

  // ========================================================================
  // W32終了 -> W33: Split 3 開幕 (MSI 賞金精算 & Split 2 順位別 CP 付与)
  // ========================================================================
  if (completedWeek === 32) {
    const msiKo = nextSchedule.find(
      (m) => m.week === 31 && m.competitionName.includes('MSI') && m.isCompleted
    );
    if (msiKo && (msiKo.homeClubId === pClub.id || msiKo.awayClubId === pClub.id)) {
      const prize = msiKo.winnerClubId === pClub.id ? 80000 : 30000;
      nextClubs[pClub.id] = {
        ...nextClubs[pClub.id],
        funds: nextClubs[pClub.id].funds + prize,
        fanPopularity: Math.min(999, nextClubs[pClub.id].fanPopularity + (msiKo.winnerClubId === pClub.id ? 70 : 30)),
      };
      logs.unshift({
        week: 32,
        year: state.year,
        message: `💰 MSI 賞金 +${prize.toLocaleString()} Cr を獲得しました！`,
        type: 'FINANCE',
      });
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
  // W47終了 -> W48: World Championship (28チーム・全試合ハードフィアレス)
  // ========================================================================
  if (completedWeek === 47) {
    const sp3Final = nextSchedule.find(
      (m) => m.week === 40 && m.competitionName.includes('Split 3 プレイオフ決勝') && m.isCompleted
    );
    const worldsTeams: Club[] = [];
    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      const slots = reg.category === 'MAJOR' ? 3 : 1;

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
        worldsTeams.push(...regionSelected);
      } else {
        for (let i = 0; i < slots && t1[i]; i++) {
          worldsTeams.push(t1[i]);
        }
      }
    }

    const playerInWorlds = worldsTeams.some((c) => c.id === pClub.id);
    if (playerInWorlds) {
      const opp1 = worldsTeams.find((c) => c.id !== pClub.id) ?? worldsTeams[0];
      const opp2 = worldsTeams.find((c) => c.id !== pClub.id && c.id !== opp1.id) ?? opp1;
      const boss = worldsTeams[0].id !== pClub.id ? worldsTeams[0] : opp2;
      nextSchedule.push(
        makeMatch(48, 'Worlds - メイングループ (Bo3)', pClub.id, opp1.id, 'Bo3', true),
        makeMatch(49, 'Worlds - 準々決勝 (Bo5)', pClub.id, opp2.id, 'Bo5', true),
        makeMatch(50, 'Worlds - 準決勝 (Bo5)', pClub.id, opp2.id, 'Bo5', true),
        makeMatch(51, 'Worlds - グランドファイナル (Bo7 / Game7ブラインド)', pClub.id, boss.id, 'Bo7', true, true)
      );
      logs.unshift({
        week: 48,
        year: state.year,
        message: `👑 ${pClub.name} が世界最高峰『World Championship』へ出陣！（ベスト8で50,000 Cr / 優勝300,000 Cr）`,
        type: 'AWARD',
      });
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

  // W51終了時のプレイヤーWorlds賞金精算
  if (completedWeek === 51) {
    const worldsMatches = nextSchedule.filter(
      (m) => m.week >= 48 && m.week <= 51 && m.isCompleted && (m.homeClubId === pClub.id || m.awayClubId === pClub.id)
    );
    if (worldsMatches.length > 0) {
      const wonFinal = worldsMatches.some((m) => m.week === 51 && m.winnerClubId === pClub.id);
      const wonSemi = worldsMatches.some((m) => m.week === 50 && m.winnerClubId === pClub.id);
      const wonQf = worldsMatches.some((m) => m.week === 49 && m.winnerClubId === pClub.id);

      let prize = 0;
      let label = 'グループステージ敗退';
      if (wonFinal) {
        prize = 300000;
        label = '🏆 世界王者（優勝）';
      } else if (wonSemi) {
        prize = 180000;
        label = '🥈 準優勝';
      } else if (wonQf) {
        prize = 100000;
        label = 'ベスト4';
      } else if (worldsMatches.some((m) => m.week === 48 && m.winnerClubId === pClub.id)) {
        prize = 50000;
        label = 'ベスト8';
      }

      if (prize > 0) {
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
    newsLog: logs,
  };
}
