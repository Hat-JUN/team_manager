import { getChampionsForRole } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { simulateSeries } from '@/engine/matchEngine';
import { processSeasonTransitions } from '@/engine/tournamentEngine';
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
  targetPlayerId?: string,
  targetChampId?: string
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
  } else if (command === 'UPPER_SCRIM') {
    if (club.facilities.PRACTICE_ROOM < 3) {
      return {
        nextState: state,
        message: '格上スクリムは練習ルーム Lv.3 以上で解禁されます。',
        success: false,
      };
    }
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['LAN', 'MEC', 'TMF', 'MAC'], 6);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 18) };
      nextPlayers[pid] = p;
    }
    summary = '🔥 格上クラブとの特訓スクリムを実施！全能力が大きく成長しました（疲労+18）。';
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
      (targetChampId ? roleChamps.find((c) => c.id === targetChampId) : undefined) ??
      roleChamps.find((c) => p.masteries[c.id]?.rank !== 'GOD') ??
      roleChamps[0];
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

  const hasPr = club.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER');
  nextPlayers[p.id] = {
    ...p,
    clubId: club.id,
    contractYearsLeft: contractYears,
    joinedAge: p.age,
    yearsAtClub: 0,
    importPenaltyWeeks: isImport ? (hasPr ? 5 : 10) : 0,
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
  // 同じIDのオファーが重複契約されないようにチェックし、オファー一覧から削除
  if (club.sponsors.some((s) => s.id === offer.id)) {
    return state;
  }
  const currentOffers =
    state.availableSponsorOffers ?? generateSponsorOffers(club, state.currentWeek);
  const nextOffers = currentOffers.filter((o) => o.id !== offer.id);

  const nextClub: Club = {
    ...club,
    funds: club.funds + offer.signingBonus,
    sponsors: [...club.sponsors, offer],
  };
  return {
    ...state,
    clubs: { ...state.clubs, [club.id]: nextClub },
    availableSponsorOffers: nextOffers,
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

      const isRegularSeason =
        !m.competitionName.includes('プレイオフ') &&
        !m.competitionName.includes('プロモーション') &&
        !m.competitionName.includes('シーズンファイナル') &&
        !m.competitionName.includes('Spring Clash') &&
        !m.competitionName.includes('MSI') &&
        !m.competitionName.includes('Worlds');

      if (isRegularSeason) {
        winnerClub.splitWins += 1;
        winnerClub.splitGameDiff += Math.abs(res.homeScore - res.awayScore);
        loserClub.splitLosses += 1;
        loserClub.splitGameDiff -= Math.abs(res.homeScore - res.awayScore);
      }
      winnerClub.fanPopularity = Math.min(999, winnerClub.fanPopularity + 4);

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

  // 週次年俸引き落とし (52週分割 / 生え抜きは20%割引)
  const playerSalaryWeek = rosterIds.reduce((sum, id) => {
    const p = nextPlayers[id];
    if (!p) return sum;
    const mult = p.isFranchisePlayer ? 0.8 : 1.0;
    return sum + Math.round((p.salaryPerYear * mult) / 52);
  }, 0);
  const staffSalaryWeek = pClub.staffIds.reduce(
    (sum, id) => sum + Math.round((state.staff[id]?.salaryPerYear ?? 0) / 52),
    0
  );

  // 通訳・広報マネージャーによる週次人気UP & 炎上体質イベント
  const hasPrInterpreter = pClub.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER');
  if (hasPrInterpreter) {
    pClub.fanPopularity = Math.min(999, pClub.fanPopularity + 2);
  }
  const hasMoodMaker = rosterIds.some((id) => nextPlayers[id]?.traits.blueTraits.includes('ムードメーカー'));
  for (const pid of rosterIds) {
    const pl = nextPlayers[pid];
    if (pl?.traits.redTraits.includes('炎上体質') && Math.random() < 0.05) {
      const drop = 20;
      pClub.fanPopularity = Math.max(0, pClub.fanPopularity - drop);
      logs.unshift({
        week: state.currentWeek,
        year: state.year,
        message: `🔥 ${pl.name} の【炎上体質】が発動しSNS炎上…ファン人気度が -${drop} 急落しました。`,
        type: 'INFO',
      });
    }
  }

  const netIncome = leagueDist + fanIncome - playerSalaryWeek - staffSalaryWeek;
  pClub.funds += netIncome;

  // 医療ケア室による疲労軽減 & 体調更新
  const medFactor = 1 - (pClub.facilities.MEDICAL_CARE - 1) * (0.6 / 7);
  for (const pid of rosterIds) {
    const p = { ...nextPlayers[pid] };
    p.fatigue = Math.max(0, p.fatigue - Math.round(10 * (2 - medFactor)));
    if (p.importPenaltyWeeks > 0) p.importPenaltyWeeks -= 1;
    if (p.fatigue > 80 || (p.fatigue > 50 && p.traits.redTraits.includes('スランプ体質') && !hasMoodMaker)) {
      p.condition = 'SLUMP';
    } else if (p.fatigue > 60 && !hasMoodMaker) {
      p.condition = 'BAD';
    }
    nextPlayers[pid] = p;
  }

  // スポンサー期限・成績連動判定
  const hasPlayoffOrPromo = nextSchedule.some(
    (m) =>
      (m.homeClubId === pClub.id || m.awayClubId === pClub.id) &&
      (m.competitionName.includes('プレイオフ') || m.competitionName.includes('プロモーション') || m.competitionName.includes('Worlds') || m.competitionName.includes('MSI'))
  );
  pClub.sponsors = pClub.sponsors.map((sp) => {
    if (!sp.isResolved && sp.type === 'PERFORMANCE' && hasPlayoffOrPromo) {
      pClub.funds += sp.successReward;
      logs.unshift({
        week: state.currentWeek,
        year: state.year,
        message: `💰 成績連動スポンサー ${sp.name} のノルマ達成！成功報酬 +${sp.successReward.toLocaleString()} Cr を獲得！`,
        type: 'FINANCE',
      });
      return { ...sp, isResolved: true };
    }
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
  let nextTournamentHistory = state.tournamentHistory;
  let nextPatch = state.currentPatch;
  let nextBonuses = state.internationalBonuses;
  let nextActiveIntl = state.activeInternational;

  if (state.currentWeek < 52) {
    const intermediate: GameState = {
      ...nextState,
      clubs: nextClubs,
      players: nextPlayers,
      schedule: finalSchedule,
      newsLog: logs,
    };
    const transitioned = processSeasonTransitions(intermediate, state.currentWeek);
    Object.assign(nextClubs, transitioned.clubs);
    finalSchedule = transitioned.schedule;
    nextTournamentHistory = transitioned.tournamentHistory;
    nextPatch = transitioned.currentPatch;
    nextBonuses = transitioned.internationalBonuses;
    nextActiveIntl = transitioned.activeInternational;
    logs.splice(0, logs.length, ...transitioned.newsLog);
  } else {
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
      // 年齢加算・生え抜きチェック・26歳以上引退判定・次年度へ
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
              week: 52,
              year: state.year,
              message: `📣 ${p.name} (${p.age}歳) が現役引退の意向を表明しました。ロスター画面からコーチ転身が可能です。`,
              type: 'INFO',
            });
          }
        }
        if (p.clubId) {
          p.yearsAtClub += 1;
          if (p.joinedAge <= 18 && p.yearsAtClub >= 2) {
            p.isFranchisePlayer = true;
          }
          if (p.contractYearsLeft > 0) p.contractYearsLeft -= 1;
        }
        nextPlayers[pid] = p;
      }

      // 全クラブのシーズン成績・年間サーキットポイント(CP)を新年度用にリセット
      for (const cid of Object.keys(nextClubs)) {
        nextClubs[cid] = {
          ...nextClubs[cid],
          championshipPoints: 0,
          splitWins: 0,
          splitLosses: 0,
          splitGameDiff: 0,
        };
      }
      nextBonuses = {
        msiExemptMajorRegions: [],
        msiExemptMinorRegions: [],
        worldsExtraMajorRegions: [],
        worldsExtraMinorRegions: [],
      };
      nextActiveIntl = null;

      nextYear += 1;
      nextWeek = 1;

      const sameTierClubs = Object.values(nextClubs).filter(
        (c) => c.regionId === pClub.regionId && c.tier === pClub.tier
      );
      const region = REGIONS[pClub.regionId];
      finalSchedule = generateSplitMatchesForLeague(
        sameTierClubs,
        6,
        10,
        `${region.name} Tier ${pClub.tier} - Split 1`,
        region.isAlwaysHardFearless,
        region.splitFormats.split1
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

  // スポンサーオファーは4週ごと、または未設定時に補充（無限契約防止）
  const nextSponsorOffers =
    !state.availableSponsorOffers || state.currentWeek % 4 === 0
      ? generateSponsorOffers(pClub, nextWeek)
      : state.availableSponsorOffers;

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
    availableSponsorOffers: nextSponsorOffers,
    currentPatch: nextPatch,
    internationalBonuses: nextBonuses,
    activeInternational: nextActiveIntl,
    schedule: finalSchedule,
    tournamentHistory: nextTournamentHistory,
    newsLog: logs.slice(0, 60),
    isGameOver,
  };
}

/**
 * 他クラブ所属選手の引き抜きオファー（違約金: 残年俸×1.5〜2.0倍）
 */
export function poachPlayerFromClub(
  state: GameState,
  playerId: string,
  offerSalary: number,
  replaceStarterRole?: Role,
  contractYears: number = 2
): { nextState: GameState; message: string; success: boolean } {
  const myClub = state.clubs[state.playerClubId];
  const target = state.players[playerId];
  if (!target || !target.clubId) {
    return { nextState: state, message: '対象選手が見つかりません。', success: false };
  }
  const sellerClub = state.clubs[target.clubId];
  if (!sellerClub) return { nextState: state, message: '所属クラブが見つかりません。', success: false };

  const isForeignRegion = target.nationalityRegionId !== myClub.regionId;
  if (isForeignRegion && myClub.facilities.SCOUT_NETWORK < 4) {
    return {
      nextState: state,
      message: '海外リージョンからの引き抜きにはスカウトネットワーク Lv.4 以上が必要です。',
      success: false,
    };
  }

  const penaltyMult = myClub.clubPrestige >= sellerClub.clubPrestige ? 1.5 : 2.0;
  const remainingContract = Math.max(1, target.contractYearsLeft) * target.salaryPerYear;
  const buyoutCost = Math.round(remainingContract * penaltyMult);

  if (myClub.funds < buyoutCost) {
    return {
      nextState: state,
      message: `違約金 (${buyoutCost.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }

  // 移籍意欲判定: 提示年俸が現在の1.15倍以上、またはクラブTierが上
  const salaryAttractive = offerSalary >= target.salaryPerYear * 1.15;
  const tierAttractive = myClub.tier < sellerClub.tier;
  if (!salaryAttractive && !tierAttractive && myClub.clubPrestige < sellerClub.clubPrestige - 10) {
    return {
      nextState: state,
      message: `${target.name} はクラブ格・条件面を理由に移籍オファーを断りました（年俸1.15倍以上を提示してください）。`,
      success: false,
    };
  }

  // 外国人枠チェック
  const isImport = target.nationalityRegionId !== myClub.regionId;
  if (replaceStarterRole && isImport) {
    const otherImports = ROLES.filter((r) => r !== replaceStarterRole).filter(
      (r) => state.players[myClub.starterIds[r]].nationalityRegionId !== myClub.regionId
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
  const nextClubs = { ...state.clubs };

  // 売却側クラブはFAまたは生成選手で穴埋め
  const replacement = generatePlayer({
    role: target.primaryRole,
    regionId: sellerClub.regionId,
    clubId: sellerClub.id,
    minOvr: 680,
    maxOvr: 760,
  });
  nextPlayers[replacement.id] = replacement;
  const nextSeller: Club = {
    ...sellerClub,
    funds: sellerClub.funds + buyoutCost,
    starterIds: { ...sellerClub.starterIds },
    subIds: sellerClub.subIds.filter((id) => id !== target.id),
  };
  for (const r of ROLES) {
    if (nextSeller.starterIds[r] === target.id) {
      nextSeller.starterIds[r] = replacement.id;
    }
  }
  nextClubs[sellerClub.id] = nextSeller;

  // 獲得側クラブ
  const nextMyClub: Club = {
    ...myClub,
    funds: myClub.funds - buyoutCost,
    starterIds: { ...myClub.starterIds },
    subIds: [...myClub.subIds],
  };
  if (replaceStarterRole) {
    const oldStarterId = nextMyClub.starterIds[replaceStarterRole];
    if (oldStarterId && nextPlayers[oldStarterId]) {
      nextMyClub.subIds.push(oldStarterId);
    }
    nextMyClub.starterIds[replaceStarterRole] = target.id;
  } else {
    nextMyClub.subIds.push(target.id);
  }
  nextClubs[myClub.id] = nextMyClub;

  nextPlayers[target.id] = {
    ...target,
    clubId: myClub.id,
    salaryPerYear: offerSalary,
    contractYearsLeft: contractYears,
    joinedAge: target.age,
    yearsAtClub: 0,
    importPenaltyWeeks: isImport ? (myClub.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER') ? 5 : 10) : 0,
    isScouted: true,
  };

  const msg = `⚡ 電撃移籍成立！${sellerClub.shortName} から ${target.name} (OVR ${target.overall}) を違約金 ${buyoutCost.toLocaleString()} Cr で引き抜きました！`;
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: nextClubs,
      players: nextPlayers,
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 引退表明選手をコーチ・アナリストへ転身させ、特殊能力伝授を可能にする
 */
export function convertPlayerToCoach(
  state: GameState,
  playerId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const p = state.players[playerId];
  if (!p) return { nextState: state, message: '選手が見つかりません。', success: false };

  const teachable = p.traits.goldTraits[0] ?? p.traits.blueTraits[0];
  const coachId = `coach_${p.id}`;
  const newCoach = {
    id: coachId,
    name: `${p.name} (元プロ・コーチ)`,
    role: 'POSITION_COACH' as StaffRole,
    assignedLane: p.primaryRole,
    skillLevel: 4,
    salaryPerYear: 4500,
    specialtyDescription: teachable
      ? `${p.primaryRole}専門指導 / 伝授可能特能: 【${teachable}】`
      : `${p.primaryRole}専門指導`,
    teachableTrait: teachable,
  };

  const nextPlayers = { ...state.players };
  // ロスターから外し、補充選手を入れる（スタメンだった場合）
  const nextClub: Club = {
    ...club,
    starterIds: { ...club.starterIds },
    subIds: club.subIds.filter((id) => id !== p.id),
    staffIds: [...club.staffIds, coachId],
  };

  for (const r of ROLES) {
    if (nextClub.starterIds[r] === p.id) {
      const subForRole = nextClub.subIds.find((sid) => nextPlayers[sid]?.primaryRole === r);
      if (subForRole) {
        nextClub.starterIds[r] = subForRole;
        nextClub.subIds = nextClub.subIds.filter((sid) => sid !== subForRole);
      } else {
        const rookie = generatePlayer({
          role: r,
          regionId: club.regionId,
          clubId: club.id,
          minOvr: 650,
          maxOvr: 720,
          ageMin: 17,
          ageMax: 19,
        });
        nextPlayers[rookie.id] = rookie;
        nextClub.starterIds[r] = rookie.id;
      }
    }
  }
  delete nextPlayers[p.id];

  const msg = `🎓 ${p.name} が現役を引退し、ポジションコーチに転身しました！${
    teachable ? `（伝授可能特能: 【${teachable}】）` : ''
  }`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: nextPlayers,
      staff: { ...state.staff, [coachId]: newCoach },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'AWARD' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 転身コーチから現役選手へ特殊能力を伝授する（平日コマンド1消費）
 */
export function teachTraitFromCoach(
  state: GameState,
  coachId: string,
  targetPlayerId: string
): { nextState: GameState; message: string; success: boolean } {
  if (state.commandsRemainingThisWeek <= 0) {
    return { nextState: state, message: '今週の平日コマンドが残っていません。', success: false };
  }
  const coach = state.staff[coachId];
  const target = state.players[targetPlayerId];
  if (!coach || !coach.teachableTrait || !target) {
    return { nextState: state, message: '伝授可能な特能を持つコーチまたは対象選手がいません。', success: false };
  }

  const trait = coach.teachableTrait;
  const isGold = target.traits.goldTraits.includes(trait);
  const isBlue = target.traits.blueTraits.includes(trait);
  if (isGold || isBlue) {
    return { nextState: state, message: `${target.name} はすでに【${trait}】を習得済みです。`, success: false };
  }

  const nextTarget: Player = {
    ...target,
    traits: {
      ...target.traits,
      blueTraits: [...target.traits.blueTraits, trait],
    },
  };

  const msg = `✨ 特殊能力伝授！${coach.name} から ${target.name} へ【${trait}】が継承されました！`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      commandsRemainingThisWeek: state.commandsRemainingThisWeek - 1,
      players: { ...state.players, [target.id]: nextTarget },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'AWARD' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * スタッフ解雇
 */
export function fireStaffMember(
  state: GameState,
  staffId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const s = state.staff[staffId];
  if (!s) return { nextState: state, message: 'スタッフが見つかりません。', success: false };

  const nextClub: Club = {
    ...club,
    staffIds: club.staffIds.filter((id) => id !== staffId),
  };

  return {
    success: true,
    message: `${s.name} を解雇しました。`,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
    },
  };
}

/**
 * 契約更新（残年数0または延長希望選手と1〜3年契約を再締結）
 */
export function renewPlayerContract(
  state: GameState,
  playerId: string,
  years: number
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const p = state.players[playerId];
  if (!p) return { nextState: state, message: '選手が見つかりません。', success: false };

  const bonus = Math.round(p.salaryPerYear * 0.15 * years);
  if (club.funds < bonus) {
    return {
      nextState: state,
      message: `契約更新ボーナス (${bonus.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }

  const nextClub: Club = { ...club, funds: club.funds - bonus };
  const nextPlayer: Player = {
    ...p,
    contractYearsLeft: years,
  };

  const msg = `${p.name} と ${years}年契約を更新しました（契約ボーナス -${bonus.toLocaleString()} Cr）。`;
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: { ...state.players, [p.id]: nextPlayer },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 引退表明選手を現役続行へ引き留める
 */
export function retainRetiringPlayer(
  state: GameState,
  playerId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const p = state.players[playerId];
  if (!p) return { nextState: state, message: '選手が見つかりません。', success: false };

  const bonus = 1500;
  if (club.funds < bonus) {
    return { nextState: state, message: `引き留め費用 (${bonus} Cr) が不足しています。`, success: false };
  }

  const nextClub: Club = { ...club, funds: club.funds - bonus };
  const nextPlayer: Player = { ...p, retiringThisYear: false, contractYearsLeft: Math.max(1, p.contractYearsLeft) };
  const msg = `🔥 ${p.name} の現役引き留めに成功しました！来季もプレイを続行します！`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: { ...state.players, [p.id]: nextPlayer },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'AWARD' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 公式戦勝利後のチャンピオン熟練度進化 & 大舞台勝利時の赤特克服
 */
export function applyPostMatchProgression(
  state: GameState,
  usedChampByRole: Partial<Record<Role, string>>,
  didWin: boolean,
  isBigStage: boolean
): GameState {
  if (!didWin) return state;

  const club = state.clubs[state.playerClubId];
  const nextPlayers = { ...state.players };
  const logs = [...state.newsLog];

  for (const role of ROLES) {
    const pid = club.starterIds[role];
    const p = { ...nextPlayers[pid] };
    const cid = usedChampByRole[role];
    if (cid) {
      const cur = p.masteries[cid] ?? { championId: cid, rank: 'NONE' as ChampionMasteryRank, progress: 0 };
      let nextProg = cur.progress + 25;
      let nextRank = cur.rank;
      if (nextProg >= 100 && cur.rank !== 'GOD') {
        nextProg -= 100;
        nextRank = advanceMasteryRank(cur.rank);
        logs.unshift({
          week: state.currentWeek,
          year: state.year,
          message: `✨ 公式戦での活躍により ${p.name} の熟練度が【${nextRank}】へ進化！`,
          type: 'AWARD',
        });
      }
      p.masteries = {
        ...p.masteries,
        [cid]: { championId: cid, rank: nextRank, progress: Math.min(100, nextProg) },
      };
    }

    if (isBigStage && p.traits.redTraits.length > 0 && Math.random() < 0.35) {
      const removed = p.traits.redTraits[0];
      p.traits = { ...p.traits, redTraits: p.traits.redTraits.slice(1) };
      logs.unshift({
        week: state.currentWeek,
        year: state.year,
        message: `🔥 大舞台での勝利により、${p.name} が赤特【${removed}】を克服しました！`,
        type: 'AWARD',
      });
    }

    nextPlayers[pid] = p;
  }

  return {
    ...state,
    players: nextPlayers,
    newsLog: logs,
  };
}
