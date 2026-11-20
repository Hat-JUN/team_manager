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
  // 国内プレイオフ Bo5 生成 (W10->W11 Split1 PO / W25->W26 Split2 PO / W38->W39 Split3 PO)
  // ========================================================================
  if (completedWeek === 10 || completedWeek === 25 || completedWeek === 38) {
    const splitNum = completedWeek === 10 ? 1 : completedWeek === 25 ? 2 : 3;
    const targetWeek = completedWeek + 1;
    const myLeague = getSortedClubs(sameTierClubs());
    const myRank = myLeague.findIndex((c) => c.id === pClub.id) + 1;
    if (myRank >= 1 && myRank <= 4 && myLeague.length >= 4) {
      const oppSemi = myLeague[myRank === 1 ? 3 : myRank === 2 ? 2 : myRank === 3 ? 1 : 0];
      const oppFinal = myLeague[myRank === 1 ? 1 : 0];
      nextSchedule.push(
        makeMatch(targetWeek, `${region.name} Split ${splitNum} プレイオフ準決勝 (Bo5)`, pClub.id, oppSemi.id, 'Bo5', region.isAlwaysHardFearless),
        makeMatch(targetWeek + 1, `${region.name} Split ${splitNum} プレイオフ決勝 (Bo5)`, pClub.id, oppFinal.id, 'Bo5', region.isAlwaysHardFearless)
      );
      logs.unshift({
        week: targetWeek,
        year: state.year,
        message: `🏆 ${pClub.name}（${myRank}位）が Split ${splitNum} プレイオフ（Bo5）へ進出しました！`,
        type: 'AWARD',
      });
    }
  }

  // ========================================================================
  // W12終了 -> W13: Spring Clash (12チーム)
  // ========================================================================
  if (completedWeek === 12) {
    const champions: Club[] = [];
    for (const rid of regionIds) {
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      if (t1[0]) champions.push(t1[0]);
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
  // W16終了 -> W17: Split 2 開幕
  // ========================================================================
  if (completedWeek === 16) {
    for (const c of Object.values(nextClubs)) {
      nextClubs[c.id] = {
        ...c,
        championshipPoints: c.championshipPoints + c.splitWins * 10,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
      };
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
      message: `⚔️ Split 2（Spring）が開幕しました！`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // W28終了 -> W29: MSI (18チーム)
  // ========================================================================
  if (completedWeek === 28) {
    const msiTeams: Club[] = [];
    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      if (t1[0]) msiTeams.push(t1[0]);
      if (reg.category === 'MAJOR' && t1[1]) msiTeams.push(t1[1]);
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
  // W32終了 -> W33: Split 3 開幕
  // ========================================================================
  if (completedWeek === 32) {
    for (const c of Object.values(nextClubs)) {
      nextClubs[c.id] = {
        ...c,
        championshipPoints: c.championshipPoints + c.splitWins * 15,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
      };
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
      message: `🔥 年間集大成 Split 3（Summer）が開幕！昇格戦・Worlds代表を懸けた戦いが始まります。`,
      type: 'INFO',
    });
  }

  // ========================================================================
  // W41終了 -> W42: 10月プロモーション（昇降格入れ替え戦 Bo5）
  // ========================================================================
  if (completedWeek === 41) {
    const myLeague = getSortedClubs(sameTierClubs());
    const myRank = myLeague.findIndex((c) => c.id === pClub.id) + 1;

    if (pClub.tier === 3 && myRank <= 2) {
      const tier2Bottom = getSortedClubs(
        Object.values(nextClubs).filter(
          (c) => c.regionId === pClub.regionId && c.tier === 2 && !c.isAcademyTeam
        )
      ).slice(-2);
      const opponent = tier2Bottom[0] ?? myLeague[1];
      nextSchedule.push(
        makeMatch(42, '10月プロモーション (Tier 2 昇格戦 Bo5)', pClub.id, opponent.id, 'Bo5', region.isAlwaysHardFearless),
        makeMatch(43, '10月プロモーション (Tier 2 昇格決定戦 Bo5)', pClub.id, tier2Bottom[1]?.id ?? opponent.id, 'Bo5', region.isAlwaysHardFearless)
      );
      logs.unshift({
        week: 42,
        year: state.year,
        message: `⚔️ ${pClub.name}（Tier 3 ${myRank}位）が Tier 2 昇格入れ替え戦（Bo5）へ進出！`,
        type: 'AWARD',
      });
    } else if (pClub.tier === 2 && myRank <= 2) {
      const tier1Bottom = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === pClub.regionId && c.tier === 1)
      ).slice(-2);
      const opponent = tier1Bottom[0] ?? myLeague[1];
      nextSchedule.push(
        makeMatch(42, '10月プロモーション (Tier 1 昇格戦 Bo5)', pClub.id, opponent.id, 'Bo5', region.isAlwaysHardFearless),
        makeMatch(43, '10月プロモーション (Tier 1 昇格決定戦 Bo5)', pClub.id, tier1Bottom[1]?.id ?? opponent.id, 'Bo5', region.isAlwaysHardFearless)
      );
      logs.unshift({
        week: 42,
        year: state.year,
        message: `⚔️ ${pClub.name}（Tier 2 ${myRank}位）が悲願の 1部（Tier 1）昇格入れ替え戦へ進出！`,
        type: 'AWARD',
      });
    } else {
      logs.unshift({
        week: 42,
        year: state.year,
        message: `📋 10月プロモーションシーズンが開幕しました（${pClub.name} は現在 ${myRank}位）。`,
        type: 'INFO',
      });
    }
  }

  // ========================================================================
  // W44終了 -> W45: Nations Festival (24チーム・6国家連合)
  // ========================================================================
  if (completedWeek === 44) {
    // 昇格戦の結果反映 (W42-43で勝利していれば即時昇格)
    const promoWins = nextSchedule.filter(
      (m) =>
        m.week >= 42 &&
        m.week <= 44 &&
        m.isCompleted &&
        m.winnerClubId === pClub.id
    ).length;
    if (promoWins >= 1 && pClub.tier > 1) {
      const newTier = (pClub.tier - 1) as 1 | 2;
      nextClubs[pClub.id] = {
        ...pClub,
        tier: newTier,
        funds: pClub.funds + (newTier === 1 ? 15000 : 5000),
        fanPopularity: Math.min(999, pClub.fanPopularity + 40),
      };
      logs.unshift({
        week: 44,
        year: state.year,
        message: `🎉 昇格達成！！${pClub.name} がプロモーションを勝ち抜き Tier ${newTier} へ昇格しました！`,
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
    const worldsTeams: Club[] = [];
    for (const rid of regionIds) {
      const reg = REGIONS[rid];
      const t1 = getSortedClubs(
        Object.values(nextClubs).filter((c) => c.regionId === rid && c.tier === 1)
      );
      const slots = reg.category === 'MAJOR' ? 3 : 1;
      for (let i = 0; i < slots && t1[i]; i++) {
        worldsTeams.push(t1[i]);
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
