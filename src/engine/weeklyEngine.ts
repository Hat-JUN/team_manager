import { getChampionsForRole } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import {
  calcOverall,
  generatePlayer,
  generateSplitMatchesForLeague,
  generateStaffCandidate,
} from '@/engine/worldGenerator';
import {
  ChampionMasteryRank,
  Club,
  FacilityLevels,
  FacilityType,
  GameState,
  Player,
  PotentialRank,
  Role,
  SeasonPhase,
  SponsorContract,
  StaffRole,
  WeekdayCommandType,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export const FACILITY_LABELS: Record<FacilityType, string> = {
  PRACTICE_ROOM: '練習ルーム',
  TACTICAL_LAB: '戦術分析ラボ',
  MEDICAL_CARE: 'メディカル＆ケア室',
  MENTAL_TRAINING: 'メンタルトレーニング室',
  ACADEMY_WING: 'アカデミー棟',
  SCOUT_NETWORK: 'スカウトネットワーク',
  MEDIA_STUDIO: '配信・広報スタジオ',
};

export const FACILITY_DESCRIPTIONS: Record<FacilityType, string> = {
  PRACTICE_ROOM: '基礎能力成長効率 1.0倍→2.2倍、ポジションコーチ枠解放',
  TACTICAL_LAB: '相手ドラフト予測 15%→98%、チャンプ習得速度 +120%、戦術スタッフ枠解放',
  MEDICAL_CARE: '週末連戦の疲労 -60%、体調不良防止、トレーナー枠解放',
  MENTAL_TRAINING: '赤特消去率アップ、大舞台・最終戦バフ',
  ACADEMY_WING: '19歳以下の成長 1.0倍→2.5倍、ポテンシャルS発見率アップ',
  SCOUT_NETWORK: '発掘枠 2名→12名、海外リージョン調査解禁(Lv.4〜)、通訳枠解放',
  MEDIA_STUDIO: '週次ファン収益 1.0倍→2.0倍、広報コマンド効率 +80%',
};

export function getPhaseForWeek(week: number): SeasonPhase {
  if (week <= 5) return 'OFFSEASON';
  if (week <= 12) return 'SPLIT_1';
  if (week <= 16) return 'SPRING_CLASH';
  if (week <= 28) return 'SPLIT_2';
  if (week <= 32) return 'MSI';
  if (week <= 41) return 'SPLIT_3';
  if (week <= 44) return 'PROMOTION';
  if (week <= 47) return 'NATIONS_FESTIVAL';
  if (week <= 51) return 'WORLDS';
  return 'AWARDS_SETTLEMENT';
}

export function getPhaseLabel(phase: SeasonPhase): string {
  const map: Record<SeasonPhase, string> = {
    OFFSEASON: 'オフシーズン・ストーブリーグ',
    SPLIT_1: 'Split 1（Winter）',
    SPRING_CLASH: '春国際大会『Spring Clash』',
    SPLIT_2: 'Split 2（Spring）',
    MSI: '夏国際大会『MSI』',
    SPLIT_3: 'Split 3（Summer）',
    PROMOTION: '全地域プロモーション（昇降格戦）',
    NATIONS_FESTIVAL: 'Nations Festival（国家連合対抗戦）',
    WORLDS: 'World Championship',
    AWARDS_SETTLEMENT: '年間表彰・財務決算',
  };
  return map[phase];
}

export function getPotentialCap(potential: PotentialRank): number {
  switch (potential) {
    case 'S':
      return 999;
    case 'A':
      return 929;
    case 'B':
      return 849;
    case 'C':
      return 779;
  }
}

export function getAgeGrowthFactor(age: number): number {
  if (age <= 19) return 1.5;
  if (age <= 23) return 1.0;
  if (age <= 26) return 0.5;
  return 0.2;
}

export function getStaffSlotLimit(facilities: FacilityLevels, role: StaffRole): number {
  switch (role) {
    case 'ASSISTANT_COACH': {
      const lv = facilities.TACTICAL_LAB;
      return lv >= 8 ? 3 : lv >= 5 ? 2 : lv >= 2 ? 1 : 0;
    }
    case 'POSITION_COACH': {
      const lv = facilities.PRACTICE_ROOM;
      return lv >= 8 ? 5 : lv >= 6 ? 4 : lv >= 4 ? 3 : lv >= 2 ? 2 : 1;
    }
    case 'DATA_ANALYST': {
      const lv = facilities.TACTICAL_LAB;
      return lv >= 8 ? 3 : lv >= 6 ? 2 : lv >= 3 ? 1 : 0;
    }
    case 'TRAINER': {
      const lv = facilities.MEDICAL_CARE;
      return lv >= 6 ? 2 : lv >= 2 ? 1 : 0;
    }
    case 'PR_INTERPRETER': {
      return facilities.SCOUT_NETWORK >= 2 ? 1 : 0;
    }
  }
}

export function getFacilityUpgradeCost(currentLevel: number): number {
  return currentLevel * 3500;
}

/**
 * 施設アップグレード
 */
export function upgradeFacility(
  state: GameState,
  facilityType: FacilityType
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const currentLv = club.facilities[facilityType];
  if (currentLv >= 8) {
    return { nextState: state, message: 'すでに最大レベル(Lv.8)です。', success: false };
  }
  const cost = getFacilityUpgradeCost(currentLv);
  if (club.funds < cost) {
    return {
      nextState: state,
      message: `資金が不足しています（必要: ${cost.toLocaleString()} Cr）。`,
      success: false,
    };
  }

  const nextClub: Club = {
    ...club,
    funds: club.funds - cost,
    facilities: {
      ...club.facilities,
      [facilityType]: currentLv + 1,
    },
  };

  const msg = `${FACILITY_LABELS[facilityType]} を Lv.${currentLv + 1} にアップグレードしました（-${cost.toLocaleString()} Cr）。`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}

function advanceMasteryRank(rank: ChampionMasteryRank): ChampionMasteryRank {
  if (rank === 'CROSS') return 'NONE';
  if (rank === 'NONE') return 'SINGLE_O';
  if (rank === 'SINGLE_O') return 'DOUBLE_O';
  if (rank === 'DOUBLE_O') return 'GOD';
  return 'GOD';
}

/**
 * 平日コマンド実行（週最大2回）
 */
export function executeWeekdayCommand(
  state: GameState,
  command: WeekdayCommandType,
  targetPlayerId?: string
): { nextState: GameState; message: string; success: boolean } {
  if (state.commandsRemainingThisWeek <= 0) {
    return {
      nextState: state,
      message: '今週の平日コマンドはすべて実行済みです。週末へ進んでください。',
      success: false,
    };
  }

  const club = state.clubs[state.playerClubId];
  const rosterIds = [...ROLES.map((r) => club.starterIds[r]), ...club.subIds];
  const nextPlayers = { ...state.players };
  let nextClub = { ...club };
  let summary = '';

  const practiceMult = 1 + (club.facilities.PRACTICE_ROOM - 1) * (1.2 / 7);
  const academyMult = 1 + (club.facilities.ACADEMY_WING - 1) * (1.5 / 7);
  const labSpeedMult = 1 + (club.facilities.TACTICAL_LAB - 1) * (1.2 / 7);
  const mediaMult = 1 + (club.facilities.MEDIA_STUDIO - 1) * (0.8 / 7);

  const coachLanes = new Set(
    club.staffIds
      .map((id) => state.staff[id])
      .filter((s) => s && s.role === 'POSITION_COACH' && s.assignedLane)
      .map((s) => s.assignedLane!)
  );
  const hasTrainer = club.staffIds.some((id) => state.staff[id]?.role === 'TRAINER');

  const applyStatGain = (
    p: Player,
    keys: (keyof Player['stats'])[],
    baseAmount: number
  ): Player => {
    const cap = getPotentialCap(p.potential);
    const ageFactor = getAgeGrowthFactor(p.age);
    const youngBonus = p.age <= 19 ? academyMult : 1.0;
    const coachBonus = coachLanes.has(p.primaryRole) ? 1.25 : 1.0;
    const traitBonus = p.traits.blueTraits.includes('努力の天才')
      ? 1.2
      : p.traits.redTraits.includes('練習嫌い')
      ? 0.75
      : 1.0;

    const totalMult = practiceMult * ageFactor * youngBonus * coachBonus * traitBonus;
    const nextStats = { ...p.stats };
    for (const k of keys) {
      const gain = Math.max(1, Math.round(baseAmount * totalMult));
      nextStats[k] = Math.min(cap, nextStats[k] + gain);
    }
    return {
      ...p,
      stats: nextStats,
      overall: calcOverall(nextStats),
    };
  };

  if (command === 'TEAM_SCRIM') {
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['TMF', 'MAC'], 4);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 12) };
      nextPlayers[pid] = p;
    }
    summary = 'チームスクリムを実施し、全選手の TMF / MAC が成長しました。';
  } else if (command === 'INDIVIDUAL_DRILL') {
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['LAN', 'MEC', 'MOV'], 4);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 14) };
      nextPlayers[pid] = p;
    }
    summary = '個人メカニクス特訓を実施し、LAN / MEC / MOV が向上しました。';
  } else if (command === 'TACTICAL_MEETING') {
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['SUR', 'MAC'], 3);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 6) };
      nextPlayers[pid] = p;
    }
    summary = '戦術ミーティングを実施し、SUR / MAC とドラフト対応力が向上しました。';
  } else if (command === 'CHAMPION_GRIND') {
    const pid = targetPlayerId && nextPlayers[targetPlayerId] ? targetPlayerId : club.starterIds.MID;
    const p = { ...nextPlayers[pid] };
    const roleChamps = getChampionsForRole(p.primaryRole);
    const targetChamp =
      roleChamps.find((c) => p.masteries[c.id]?.rank !== 'GOD') ?? roleChamps[0];
    const current = p.masteries[targetChamp.id] ?? {
      championId: targetChamp.id,
      rank: 'NONE' as ChampionMasteryRank,
      progress: 0,
    };
    const gain = Math.round(35 * labSpeedMult);
    let nextProg = current.progress + gain;
    let nextRank = current.rank;
    let evolvedMsg = '';
    if (nextProg >= 100 && current.rank !== 'GOD') {
      nextProg -= 100;
      nextRank = advanceMasteryRank(current.rank);
      evolvedMsg = `（${targetChamp.name} が【${nextRank}】へ進化！）`;
    }
    p.masteries = {
      ...p.masteries,
      [targetChamp.id]: {
        championId: targetChamp.id,
        rank: nextRank,
        progress: Math.min(100, nextProg),
      },
    };
    p.fatigue = Math.min(100, p.fatigue + 8);
    nextPlayers[pid] = p;
    summary = `${p.name} が ${targetChamp.name} の特訓を行いました。${evolvedMsg}`;
  } else if (command === 'MENTAL_CARE') {
    const mentalLv = club.facilities.MENTAL_TRAINING;
    const clearChance = (0.1 + (mentalLv - 1) * 0.06) * (hasTrainer ? 2 : 1);
    const clearedLogs: string[] = [];

    for (const pid of rosterIds) {
      const p = { ...nextPlayers[pid] };
      p.fatigue = Math.max(0, p.fatigue - 35);
      p.condition = p.condition === 'SLUMP' || p.condition === 'BAD' ? 'NORMAL' : 'GOOD';
      if (p.traits.redTraits.length > 0 && Math.random() < clearChance) {
        const removed = p.traits.redTraits[0];
        p.traits = {
          ...p.traits,
          redTraits: p.traits.redTraits.slice(1),
        };
        clearedLogs.push(`${p.name} が赤特【${removed}】を克服！`);
      }
      nextPlayers[pid] = p;
    }
    summary =
      `メンタル＆フィジカルケアで全選手の疲労を回復しました。` +
      (clearedLogs.length > 0 ? ` ${clearedLogs.join(' ')}` : '');
  } else if (command === 'STREAM_PR') {
    const hasStreamStar = rosterIds.some((id) =>
      nextPlayers[id].traits.blueTraits.includes('配信スター')
    );
    const popGain = Math.round((8 + (hasStreamStar ? 4 : 0)) * mediaMult);
    nextClub.fanPopularity = Math.min(999, nextClub.fanPopularity + popGain);
    nextClub.sponsors = nextClub.sponsors.map((sp) => {
      if (sp.type === 'PR_COOP' && !sp.isResolved) {
        return { ...sp, completedPrCommands: (sp.completedPrCommands ?? 0) + 1 };
      }
      return sp;
    });
    summary = `配信・ファン交流イベントを実施！ファン人気度が +${popGain} 上昇し、PRノルマを消化しました。`;
  }

  return {
    success: true,
    message: summary,
    nextState: {
      ...state,
      commandsRemainingThisWeek: state.commandsRemainingThisWeek - 1,
      clubs: { ...state.clubs, [nextClub.id]: nextClub },
      players: nextPlayers,
      newsLog: [
        { week: state.currentWeek, year: state.year, message: summary, type: 'INFO' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * スカウト調査実行（能力・ポテンシャル・隠れ赤特を開示）
 */
export function scoutPlayer(
  state: GameState,
  playerId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const cost = 500;
  if (club.funds < cost) {
    return { nextState: state, message: '調査費用 (500 Cr) が不足しています。', success: false };
  }
  const p = state.players[playerId];
  if (!p) return { nextState: state, message: '対象選手が見つかりません。', success: false };

  const nextPlayer: Player = { ...p, isScouted: true };
  const nextClub: Club = { ...club, funds: club.funds - cost };
  const msg = `スカウト調査完了: ${p.name} (${p.primaryRole}) の能力 ${p.overall} / ポテンシャル ${p.potential} が判明しました。`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: { ...state.players, [p.id]: nextPlayer },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'INFO' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * FA選手・調査済みアマチュア選手の獲得（スタメン入れ替えまたはサブ追加）
 */
export function signPlayerToClub(
  state: GameState,
  playerId: string,
  contractYears: number = 2,
  replaceStarterRole?: Role
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const p = state.players[playerId];
  if (!p) return { nextState: state, message: '選手が存在しません。', success: false };

  const signingCost = Math.round(p.salaryPerYear * 0.25);
  if (club.funds < signingCost) {
    return {
      nextState: state,
      message: `契約金 (${signingCost.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }

  // 外国人枠チェック (スタメン5名中最大2名)
  const isImport = p.nationalityRegionId !== club.regionId;
  if (replaceStarterRole && isImport) {
    const otherImports = ROLES.filter((r) => r !== replaceStarterRole).filter(
      (r) => state.players[club.starterIds[r]].nationalityRegionId !== club.regionId
    ).length;
    if (otherImports >= 2) {
      return {
        nextState: state,
        message: '外国人枠上限（スタメン最大2名まで）を超過します。',
        success: false,
      };
    }
  }

  const nextPlayers = { ...state.players };
  const nextClub: Club = {
    ...club,
    funds: club.funds - signingCost,
    starterIds: { ...club.starterIds },
    subIds: [...club.subIds],
  };

  if (replaceStarterRole) {
    const oldStarterId = nextClub.starterIds[replaceStarterRole];
    if (oldStarterId && nextPlayers[oldStarterId]) {
      nextClub.subIds.push(oldStarterId);
    }
    nextClub.starterIds[replaceStarterRole] = p.id;
  } else {
    nextClub.subIds.push(p.id);
  }

  nextPlayers[p.id] = {
    ...p,
    clubId: club.id,
    contractYearsLeft: contractYears,
    joinedAge: p.age,
    yearsAtClub: 0,
    importPenaltyWeeks: isImport ? 10 : 0,
    isScouted: true,
  };

  const msg = `${p.name} (${p.primaryRole} / OVR ${p.overall}) と ${contractYears}年契約を締結しました。`;
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: nextPlayers,
      freeAgentIds: state.freeAgentIds.filter((id) => id !== p.id),
      scoutPoolIds: state.scoutPoolIds.filter((id) => id !== p.id),
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * スタッフ雇用
 */
export function hireStaffMember(
  state: GameState,
  staffId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const s = state.staff[staffId];
  if (!s) return { nextState: state, message: 'スタッフが見つかりません。', success: false };

  const currentSameRole = club.staffIds
    .map((id) => state.staff[id])
    .filter((m) => m && m.role === s.role).length;
  const limit = getStaffSlotLimit(club.facilities, s.role);

  if (currentSameRole >= limit) {
    return {
      nextState: state,
      message: `雇用枠上限に達しています（現在 ${currentSameRole}/${limit} 枠）。関連施設を強化してください。`,
      success: false,
    };
  }

  const hireCost = Math.round(s.salaryPerYear * 0.3);
  if (club.funds < hireCost) {
    return {
      nextState: state,
      message: `契約金 (${hireCost.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }

  const nextClub: Club = {
    ...club,
    funds: club.funds - hireCost,
    staffIds: [...club.staffIds, s.id],
  };

  return {
    success: true,
    message: `${s.name} を雇用しました。`,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      availableStaffIds: state.availableStaffIds.filter((id) => id !== s.id),
    },
  };
}

/**
 * スポンサー契約オファー生成（3タイプ）
 */
export function generateSponsorOffers(club: Club, currentWeek: number): SponsorContract[] {
  const tierMult = club.tier === 1 ? 4 : club.tier === 2 ? 2 : 1;
  const popBonus = Math.round(club.fanPopularity * 15);
  const expires = Math.min(52, currentWeek + 12);

  const offers: SponsorContract[] = [
    {
      id: `sp_pr_${Date.now()}_1`,
      name: 'ヴァロリア・エナジー社（広報協力型）',
      type: 'PR_COOP',
      signingBonus: 3000 * tierMult + popBonus,
      successReward: 1500 * tierMult,
      requiredPrCommands: 3,
      completedPrCommands: 0,
      targetLabel: '期間中に配信・広報コマンドを3回実行（未達時は契約金1.5倍違約金）',
      expiresWeek: expires,
      isResolved: false,
    },
    {
      id: `sp_perf_${Date.now()}_2`,
      name: 'ネクサス・ギア株式会社（成績連動型）',
      type: 'PERFORMANCE',
      signingBonus: 1000 * tierMult,
      successReward: 8500 * tierMult,
      targetCondition: club.tier === 3 ? 'PROMOTION' : 'PLAYOFF',
      targetLabel: club.tier === 3 ? '昇格戦進出または上位フィニッシュで特大報酬' : 'プレイオフ進出で特大報酬',
      expiresWeek: expires,
      isResolved: false,
    },
  ];

  if (club.fanPopularity >= 40 || Math.random() < 0.35) {
    offers.push({
      id: `sp_pat_${Date.now()}_3`,
      name: '匿名富豪パトロン（純粋応援型）',
      type: 'PATRON',
      signingBonus: 2500 * tierMult + popBonus,
      successReward: 0,
      targetLabel: 'ノルマ・コマンド消費なし（純粋支援枠）',
      expiresWeek: expires,
      isResolved: true,
    });
  }

  return offers;
}

export function acceptSponsorOffer(
  state: GameState,
  offer: SponsorContract
): GameState {
  const club = state.clubs[state.playerClubId];
  const nextClub: Club = {
    ...club,
    funds: club.funds + offer.signingBonus,
    sponsors: [...club.sponsors, offer],
  };
  return {
    ...state,
    clubs: { ...state.clubs, [club.id]: nextClub },
    newsLog: [
      {
        week: state.currentWeek,
        year: state.year,
        message: `${offer.name} とスポンサー契約を締結！契約金 +${offer.signingBonus.toLocaleString()} Cr。`,
        type: 'FINANCE',
      },
      ...state.newsLog,
    ],
  };
}

/**
 * 週次進行（週末試合の消化・財務処理・疲労＆体調・第52週決算）
 */
export function advanceWeek(state: GameState): GameState {
  let nextState = { ...state };
  const nextClubs = { ...state.clubs };
  const nextPlayers = { ...state.players };
  const nextSchedule = [...state.schedule];
  const logs = [...state.newsLog];

  // 1. 今週の未消化マッチをシミュレート
  for (let i = 0; i < nextSchedule.length; i++) {
    const m = nextSchedule[i];
    if (m.week === state.currentWeek && !m.isCompleted) {
      const home = nextClubs[m.homeClubId];
      const away = nextClubs[m.awayClubId];
      if (!home || !away) continue;

      const res = simulateSeries({
        homeClub: home,
        awayClub: away,
        players: nextPlayers,
        format: m.format,
        isHardFearless: m.isHardFearless,
        isBlindPickGame7: m.isBlindPickGame7,
      });

      nextSchedule[i] = {
        ...m,
        isCompleted: true,
        winnerClubId: res.winnerClubId,
        homeScore: res.homeScore,
        awayScore: res.awayScore,
      };

      const loserId = res.winnerClubId === home.id ? away.id : home.id;
      const winnerClub = { ...nextClubs[res.winnerClubId] };
      const loserClub = { ...nextClubs[loserId] };

      winnerClub.splitWins += 1;
      winnerClub.splitGameDiff += Math.abs(res.homeScore - res.awayScore);
      winnerClub.fanPopularity = Math.min(999, winnerClub.fanPopularity + 4);

      loserClub.splitLosses += 1;
      loserClub.splitGameDiff -= Math.abs(res.homeScore - res.awayScore);

      nextClubs[winnerClub.id] = winnerClub;
      nextClubs[loserClub.id] = loserClub;

      if (home.isPlayerControlled || away.isPlayerControlled) {
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `試合結果: ${home.shortName} ${res.homeScore} - ${res.awayScore} ${away.shortName}`,
          type: 'MATCH',
        });
      }
    }
  }

  // 2. プレイヤークラブの週次財務・コンディション・スポンサー精算
  const pClub = { ...nextClubs[state.playerClubId] };
  const rosterIds = [...ROLES.map((r) => pClub.starterIds[r]), ...pClub.subIds];

  // 週次分配金 + ファン収益
  const leagueDist = pClub.tier === 1 ? 1350 : pClub.tier === 2 ? 300 : 0;
  const goldTraitCount = rosterIds.reduce(
    (sum, id) => sum + (nextPlayers[id]?.traits.goldTraits.length ?? 0),
    0
  );
  const mediaMult = 1 + (pClub.facilities.MEDIA_STUDIO - 1) * (1.0 / 7);
  const fanIncome = Math.round((pClub.fanPopularity * 1.5 + goldTraitCount * 50) * mediaMult);

  // 週次年俸引き落とし (52週分割)
  const playerSalaryWeek = rosterIds.reduce(
    (sum, id) => sum + Math.round((nextPlayers[id]?.salaryPerYear ?? 0) / 52),
    0
  );
  const staffSalaryWeek = pClub.staffIds.reduce(
    (sum, id) => sum + Math.round((state.staff[id]?.salaryPerYear ?? 0) / 52),
    0
  );

  const netIncome = leagueDist + fanIncome - playerSalaryWeek - staffSalaryWeek;
  pClub.funds += netIncome;

  // 医療ケア室による疲労軽減 & 体調更新
  const medFactor = 1 - (pClub.facilities.MEDICAL_CARE - 1) * (0.6 / 7);
  for (const pid of rosterIds) {
    const p = { ...nextPlayers[pid] };
    p.fatigue = Math.max(0, p.fatigue - Math.round(10 * (2 - medFactor)));
    if (p.importPenaltyWeeks > 0) p.importPenaltyWeeks -= 1;
    if (p.fatigue > 80 || (p.fatigue > 50 && p.traits.redTraits.includes('スランプ体質'))) {
      p.condition = 'SLUMP';
    } else if (p.fatigue > 60) {
      p.condition = 'BAD';
    }
    nextPlayers[pid] = p;
  }

  // スポンサー期限判定
  pClub.sponsors = pClub.sponsors.map((sp) => {
    if (!sp.isResolved && state.currentWeek >= sp.expiresWeek) {
      if (sp.type === 'PR_COOP') {
        const done = sp.completedPrCommands ?? 0;
        const req = sp.requiredPrCommands ?? 1;
        if (done >= req) {
          pClub.funds += sp.successReward;
          logs.unshift({
            week: state.currentWeek,
            year: state.year,
            message: `${sp.name} のPRノルマ達成！報酬 +${sp.successReward.toLocaleString()} Cr を獲得。`,
            type: 'FINANCE',
          });
        } else {
          const penalty = Math.round(sp.signingBonus * 1.5);
          pClub.funds -= penalty;
          pClub.fanPopularity = Math.max(0, pClub.fanPopularity - 50);
          logs.unshift({
            week: state.currentWeek,
            year: state.year,
            message: `⚠️ ${sp.name} のPRノルマ未達！違約金 -${penalty.toLocaleString()} Cr ＆ 人気 -50。`,
            type: 'FINANCE',
          });
        }
      }
      return { ...sp, isResolved: true };
    }
    return sp;
  });

  nextClubs[pClub.id] = pClub;

  // 3. 週進行または第52週年間決算
  let nextWeek = state.currentWeek + 1;
  let nextYear = state.year;
  let isGameOver = state.isGameOver;
  let finalSchedule = nextSchedule;

  if (state.currentWeek >= 52) {
    // 財務決算：資金0未満で破産ゲームオーバー
    if (pClub.funds < 0) {
      isGameOver = true;
      logs.unshift({
        week: 52,
        year: state.year,
        message: `💀 年間財務決算: 資金がマイナス（${pClub.funds.toLocaleString()} Cr）となりクラブは破産しました…`,
        type: 'FINANCE',
      });
    } else {
      // 年齢加算・生え抜きチェック・次年度へ
      for (const pid of Object.keys(nextPlayers)) {
        const p = { ...nextPlayers[pid] };
        p.age += 1;
        if (p.clubId) {
          p.yearsAtClub += 1;
          if (p.joinedAge <= 18 && p.yearsAtClub >= 2) {
            p.isFranchisePlayer = true;
          }
          if (p.contractYearsLeft > 0) p.contractYearsLeft -= 1;
        }
        nextPlayers[pid] = p;
      }

      // 成績に応じた簡易昇格判定（Tier 3 -> Tier 2 -> Tier 1）
      if (pClub.tier === 3 && pClub.splitWins >= 5) {
        pClub.tier = 2;
        logs.unshift({
          week: 52,
          year: state.year,
          message: `🎉 昇格決定！${pClub.name} は来季 Tier 2（チャレンジャーズ）へ昇格します！`,
          type: 'AWARD',
        });
      } else if (pClub.tier === 2 && pClub.splitWins >= 7) {
        pClub.tier = 1;
        logs.unshift({
          week: 52,
          year: state.year,
          message: `🏆 1部昇格！！${pClub.name} はついに Tier 1（1部リーグ）へ昇格します！`,
          type: 'AWARD',
        });
      }

      pClub.splitWins = 0;
      pClub.splitLosses = 0;
      pClub.splitGameDiff = 0;
      nextClubs[pClub.id] = pClub;

      nextYear += 1;
      nextWeek = 1;

      const sameTierClubs = Object.values(nextClubs).filter(
        (c) => c.regionId === pClub.regionId && c.tier === pClub.tier
      );
      const region = REGIONS[pClub.regionId];
      finalSchedule = generateSplitMatchesForLeague(
        sameTierClubs,
        6,
        12,
        `${region.name} Tier ${pClub.tier} - Split 1`,
        region.isAlwaysHardFearless,
        'Bo3'
      );

      logs.unshift({
        week: 1,
        year: nextYear,
        message: `🌅 ${nextYear}年シーズン開幕！ストーブリーグ（第1〜5週）が始まりました。`,
        type: 'INFO',
      });
    }
  }

  // スカウトプール補充
  const nextScoutPool = [...state.scoutPoolIds];
  while (nextScoutPool.length < 12) {
    const p = generatePlayer({
      role: ROLES[Math.floor(Math.random() * ROLES.length)],
      regionId: pClub.regionId,
      clubId: null,
      minOvr: 630,
      maxOvr: 770,
      ageMin: 16,
      ageMax: 19,
      isScouted: false,
    });
    nextPlayers[p.id] = p;
    nextScoutPool.push(p.id);
  }

  const nextStaff = { ...state.staff };
  const nextAvailStaff = [...state.availableStaffIds];
  while (nextAvailStaff.length < 5) {
    const roles: StaffRole[] = ['ASSISTANT_COACH', 'POSITION_COACH', 'DATA_ANALYST', 'TRAINER', 'PR_INTERPRETER'];
    const s = generateStaffCandidate(roles[nextAvailStaff.length % roles.length], Math.floor(Math.random() * 3) + 1);
    nextStaff[s.id] = s;
    nextAvailStaff.push(s.id);
  }

  return {
    ...nextState,
    year: nextYear,
    currentWeek: nextWeek,
    currentPhase: getPhaseForWeek(nextWeek),
    commandsRemainingThisWeek: 2,
    clubs: nextClubs,
    players: nextPlayers,
    staff: nextStaff,
    scoutPoolIds: nextScoutPool,
    availableStaffIds: nextAvailStaff,
    schedule: finalSchedule,
    newsLog: logs.slice(0, 60),
    isGameOver,
  };
}
