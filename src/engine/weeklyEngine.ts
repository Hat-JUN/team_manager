import { getChampionsForRole } from '@/data/champions';
import { ITEM_BY_ID } from '@/data/items';
import { REGIONS } from '@/data/regions';
import {
  MAX_BLUE_TRAITS,
  MAX_GOLD_TRAITS,
  TRAIT_BY_NAME,
  TRAIT_EVOLUTION_MAP,
} from '@/data/traits';
import { rollTurnEvent } from '@/engine/eventEngine';
import { clampFanPopularity, getFanRankInfo } from '@/engine/fanSystem';
import { simulateSeries } from '@/engine/matchEngine';
import { advancePhaseOrSubstep, isMatchInPhase } from '@/engine/tournamentEngine';
import {
  calcOverall,
  createAcademyRosterForClub,
  estimateSalary,
  generatePlayer,
  generateStaffCandidate,
} from '@/engine/worldGenerator';
import {
  Archetype,
  ChampionMasteryRank,
  Club,
  ExpeditionBootcampTier,
  ExpeditionHotelTier,
  ExpeditionState,
  FacilityLevels,
  FacilityType,
  GameState,
  ItemId,
  Player,
  PotentialRank,
  Role,
  SeasonPhase,
  SeriesFormat,
  SponsorContract,
  SponsorRank,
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
    KICKOFF: '国内キックオフ (DE)',
    BLOCK_CUP: '4地域ブロック国際大会',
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

export function getStatCap(player: Player, key: keyof Player['stats']): number {
  return player.statCaps?.[key] ?? getPotentialCap(player.potential);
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
  return Math.round(2500 * Math.pow(1.42, currentLevel - 1));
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
 * リージョン間の試合数差による抑えめのコマンド成長補正（1.0〜1.35倍）
 */
function getRegionCommandScale(regionId: GameState['playerRegionId']): number {
  switch (regionId) {
    case 'SBL':
    case 'MBL':
      return 1.35;
    case 'ECL':
      return 1.25;
    case 'KCL':
    case 'HGL':
    case 'UPG':
    case 'NEC':
      return 1.15;
    default:
      return 1.0;
  }
}

export const ARCHETYPE_LABELS: Record<Archetype, { name: string; focusLabel: string; stats: (keyof Player['stats'])[] }> = {
  DIVE: { name: 'DIVE（突撃）', focusLabel: 'MOV / TMF', stats: ['MOV', 'TMF'] },
  POKE: { name: 'POKE（遠距離）', focusLabel: 'LAN / SUR', stats: ['LAN', 'SUR'] },
  PROTECT: { name: 'PROTECT（守護）', focusLabel: 'SUR / TMF', stats: ['SUR', 'TMF'] },
  CONTROL: { name: 'CONTROL（視界）', focusLabel: 'MAC / TMF', stats: ['MAC', 'TMF'] },
  SPLIT: { name: 'SPLIT（分断）', focusLabel: 'LAN / MAC', stats: ['LAN', 'MAC'] },
};

export function getClubStarterAvgOvr(state: GameState, club: Club): number {
  const sum = ROLES.reduce((acc, r) => acc + (state.players[club.starterIds[r]]?.overall ?? 0), 0);
  return sum / ROLES.length;
}

export function hasUpperScrimOpponent(state: GameState): boolean {
  const playerClub = state.clubs[state.playerClubId];
  if (!playerClub) return false;
  const playerAvg = getClubStarterAvgOvr(state, playerClub);
  const isInternational =
    state.currentPhase === 'SPRING_CLASH' ||
    state.currentPhase === 'MSI' ||
    state.currentPhase === 'WORLDS';

  return Object.values(state.clubs).some((c) => {
    if (c.id === playerClub.id || c.isAcademyTeam) return false;
    if (!isInternational && c.regionId !== playerClub.regionId) return false;
    return getClubStarterAvgOvr(state, c) > playerAvg + 1;
  });
}

/**
 * 平日コマンド実行（ターン最大1〜2回）
 */
export function executeWeekdayCommand(
  state: GameState,
  command: WeekdayCommandType,
  targetPlayerId?: string,
  targetChampId?: string,
  targetArchetype?: Archetype
): { nextState: GameState; message: string; success: boolean } {
  if (state.commandsRemainingThisWeek <= 0) {
    return {
      nextState: state,
      message: '今週の平日コマンドはすべて実行済みです。週末へ進んでください。',
      success: false,
    };
  }

  const club = state.clubs[state.playerClubId];
  const nextPlayers = { ...state.players };
  const rosterIds = [...ROLES.map((r) => club.starterIds[r]), ...club.subIds].filter((id) =>
    Boolean(id && nextPlayers[id]?.stats)
  );
  const nextClub = { ...club };
  let summary = '';

  const practiceMult = 1 + (club.facilities.PRACTICE_ROOM - 1) * (1.2 / 7);
  const academyMult = 1 + (club.facilities.ACADEMY_WING - 1) * (1.5 / 7);
  const labSpeedMult = 1 + (club.facilities.TACTICAL_LAB - 1) * (1.2 / 7);
  const mediaMult = 1 + (club.facilities.MEDIA_STUDIO - 1) * (0.8 / 7);
  const regionScale = getRegionCommandScale(state.playerRegionId);

  const coachLevelByLane = new Map<Role, number>();
  for (const id of club.staffIds) {
    const s = state.staff[id];
    if (s && s.role === 'POSITION_COACH' && s.assignedLane) {
      const prev = coachLevelByLane.get(s.assignedLane) ?? 0;
      if (s.skillLevel > prev) coachLevelByLane.set(s.assignedLane, s.skillLevel);
    }
  }
  const maxTrainerLevel = club.staffIds
    .map((id) => state.staff[id])
    .filter((s) => s?.role === 'TRAINER')
    .reduce((max, s) => Math.max(max, s?.skillLevel ?? 1), 0);

  const applyStatGain = (
    p: Player,
    keys: (keyof Player['stats'])[],
    baseAmount: number
  ): Player => {
    if (!p) return p;
    const ageFactor = getAgeGrowthFactor(p.age);
    const youngBonus = p.age <= 19 ? academyMult : 1.0;
    const laneCoachLv = coachLevelByLane.get(p.primaryRole) ?? 0;
    const coachBonus = laneCoachLv > 0 ? 1 + laneCoachLv * 0.08 : 1.0;
    const traitBonus = p.traits?.blueTraits?.includes('努力の天才')
      ? 1.2
      : p.traits?.redTraits?.includes('練習嫌い')
      ? 0.75
      : 1.0;

    const bootcampMult =
      state.expedition?.isConfigured &&
      (state.currentPhase === 'BLOCK_CUP' ||
        state.currentPhase === 'SPRING_CLASH' ||
        state.currentPhase === 'MSI' ||
        state.currentPhase === 'WORLDS')
        ? state.expedition.bootcampTier === 'PRO_BOOTCAMP'
          ? 1.4
          : state.expedition.bootcampTier === 'CAFE'
          ? 0.8
          : 1.0
        : 1.0;

    const rawMult = practiceMult * ageFactor * youngBonus * coachBonus * traitBonus * regionScale * bootcampMult;
    const totalMult = Math.min(1.85, rawMult);
    const nextStats = { ...p.stats };
    const nextProgress = { ...(p.statProgress ?? {}) };
    for (const k of keys) {
      const cap = getStatCap(p, k);
      if (nextStats[k] >= cap) {
        nextProgress[k] = 0;
        continue;
      }
      const rawGain = baseAmount * totalMult * 0.65;
      const accumulated = (nextProgress[k] ?? 0) + rawGain;
      const gain = Math.floor(accumulated);
      if (gain > 0) {
        nextStats[k] = Math.min(cap, nextStats[k] + gain);
      }
      nextProgress[k] = nextStats[k] >= cap ? 0 : Number((accumulated - gain).toFixed(4));
    }
    return {
      ...p,
      stats: nextStats,
      statProgress: nextProgress,
      overall: calcOverall(nextStats),
    };
  };

  if (command === 'TEAM_SCRIM') {
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['TMF', 'MAC'], 1.5);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 12) };
      nextPlayers[pid] = p;
    }
    const nextBuff = Math.min(8, (nextClub.nextMatchScrimBuff ?? 0) + 3);
    nextClub.nextMatchScrimBuff = nextBuff;
    summary = `チームスクリムを実施！TMF / MAC が成長し、次戦チーム連携バフ +${nextBuff} を獲得。`;
  } else if (command === 'UPPER_SCRIM') {
    if (club.facilities.PRACTICE_ROOM < 4) {
      return {
        nextState: state,
        message: '格上スクリムは練習ルーム Lv.4 以上で解禁されます。',
        success: false,
      };
    }
    if ((club.upperScrimCooldown ?? 0) > 0) {
      return {
        nextState: state,
        message: `格上スクリムはクールダウン中です（あと ${club.upperScrimCooldown} 週）。`,
        success: false,
      };
    }
    if (!hasUpperScrimOpponent(state)) {
      return {
        nextState: state,
        message: '現在、格上（自チームより平均OVRが高い）のスクリム相手がいません。',
        success: false,
      };
    }
    const scrimCost = 1000;
    if (club.funds < scrimCost) {
      return {
        nextState: state,
        message: `格上スクリムの遠征・謝礼費用 (${scrimCost.toLocaleString()} Cr) が不足しています。`,
        success: false,
      };
    }
    nextClub.funds -= scrimCost;
    nextClub.upperScrimCooldown = 2;
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], ['LAN', 'MEC', 'TMF', 'MAC'], 2);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 28) };
      nextPlayers[pid] = p;
    }
    summary = '🔥 格上クラブとの特訓スクリムを実施！全4能力が成長しました（-1,000 Cr / 疲労+28）。';
  } else if (command === 'INDIVIDUAL_DRILL') {
    const pid =
      (targetPlayerId && nextPlayers[targetPlayerId] ? targetPlayerId : undefined) ??
      (club.starterIds.MID && nextPlayers[club.starterIds.MID] ? club.starterIds.MID : undefined) ??
      rosterIds[0];
    if (!pid || !nextPlayers[pid]) {
      return { nextState: state, message: '特訓対象の選手が見つかりません。', success: false };
    }
    let p = applyStatGain(nextPlayers[pid], ['LAN', 'MEC', 'MOV'], 4);
    p = { ...p, fatigue: Math.min(100, p.fatigue + 18) };
    nextPlayers[pid] = p;
    if (p.age <= 20) {
      let youthUpdated = false;
      nextClub.sponsors = nextClub.sponsors.map((sp) => {
        if (!youthUpdated && sp.type === 'YOUTH_SUPPORT' && !sp.isResolved) {
          youthUpdated = true;
          return { ...sp, completedYouthDrills: (sp.completedYouthDrills ?? 0) + 1 };
        }
        return sp;
      });
    }
    summary = `🎯 ${p.name} の個人集中特訓を実施！LAN / MEC / MOV が大きく成長しました（${p.name} 疲労+18）。`;
  } else if (command === 'TACTICAL_STYLE') {
    const arch: Archetype = targetArchetype ?? state.currentPatch?.favoredArchetype ?? 'DIVE';
    const info = ARCHETYPE_LABELS[arch];
    const currentMastery = nextClub.tacticalMastery?.[arch] ?? 0;
    const masteryGain = Math.max(8, Math.round(15 * labSpeedMult * regionScale));
    const nextMastery = Math.min(100, currentMastery + masteryGain);
    nextClub.tacticalMastery = {
      ...(nextClub.tacticalMastery ?? {}),
      [arch]: nextMastery,
    };
    for (const pid of rosterIds) {
      let p = applyStatGain(nextPlayers[pid], info.stats, 1);
      p = { ...p, fatigue: Math.min(100, p.fatigue + 10) };
      nextPlayers[pid] = p;
    }
    summary = `📐 戦術スタイル特訓【${info.name}】を実施！戦術練度が ${currentMastery}% → ${nextMastery}% に上昇し、全選手の ${info.focusLabel} が成長しました。`;
  } else if (command === 'CHAMPION_GRIND') {
    const pid =
      (targetPlayerId && nextPlayers[targetPlayerId] ? targetPlayerId : undefined) ??
      (club.starterIds.MID && nextPlayers[club.starterIds.MID] ? club.starterIds.MID : undefined) ??
      rosterIds[0];
    if (!pid || !nextPlayers[pid]) {
      return { nextState: state, message: '特訓対象の選手が見つかりません。', success: false };
    }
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
    const gain = Math.round(20 * labSpeedMult * regionScale);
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
    const trainerMult = maxTrainerLevel > 0 ? 1.4 + maxTrainerLevel * 0.25 : 1.0;
    const clearChance = (0.1 + (mentalLv - 1) * 0.06) * trainerMult;
    const clearedLogs: string[] = [];

    for (const pid of rosterIds) {
      const p = { ...nextPlayers[pid] };
      p.fatigue = Math.max(0, p.fatigue - 38);
      p.condition = p.condition === 'SLUMP' || p.condition === 'BAD' ? 'NORMAL' : 'GOOD';
      if ((p.traits?.redTraits?.length ?? 0) > 0 && Math.random() < clearChance) {
        const removed = p.traits!.redTraits[0];
        p.traits = {
          goldTraits: p.traits?.goldTraits ?? [],
          blueTraits: p.traits?.blueTraits ?? [],
          redTraits: p.traits!.redTraits.slice(1),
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
      nextPlayers[id]?.traits?.blueTraits?.includes('配信スター')
    );
    const popGain = Math.round((8 + (hasStreamStar ? 4 : 0)) * mediaMult * regionScale);
    nextClub.fanPopularity = clampFanPopularity(nextClub, nextClub.fanPopularity + popGain);
    let prUpdated = false;
    nextClub.sponsors = nextClub.sponsors.map((sp) => {
      if (!prUpdated && sp.type === 'PR_COOP' && !sp.isResolved) {
        prUpdated = true;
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
export function getMaxSponsorSlots(club: Club): number {
  const mediaLv = club.facilities.MEDIA_STUDIO;
  if (mediaLv >= 6) return 4;
  if (mediaLv >= 3) return 3;
  return 2;
}

const SPONSOR_RANK_MULT: Record<SponsorRank, number> = {
  BRONZE: 1.0,
  SILVER: 1.45,
  GOLD: 2.0,
  PLATINUM: 2.8,
};

function pickSponsorRank(club: Club): SponsorRank {
  const score = club.fanPopularity + (club.tier === 1 ? 220 : club.tier === 2 ? 90 : 0);
  const roll = Math.random() * 100 + score * 0.12;
  if (roll >= 155 && club.tier === 1) return 'PLATINUM';
  if (roll >= 115) return 'GOLD';
  if (roll >= 70) return 'SILVER';
  return 'BRONZE';
}

/**
 * スポンサー契約オファー生成（複数業種・ランク・継続支援金制）
 */
export function generateSponsorOffers(club: Club, currentTurn: number): SponsorContract[] {
  const tierMult = club.tier === 1 ? 3.2 : club.tier === 2 ? 1.8 : 1.0;
  const popBonus = Math.round(club.fanPopularity * 8);
  const expires = currentTurn + 12;
  const uid = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const prNames = ['ヴァロリア・エナジー', 'ハイパーX・カフェ', 'ルミナス飲料', 'アーク・モバイル'];
  const perfNames = ['ネクサス・ギア', 'タイタンPC工房', 'クロノス金融', 'アペックス半導体'];
  const youthNames = ['未来育成財団', 'ネクストジェン証券', 'オリオン学園グループ', 'スターライト出版'];
  const popNames = ['ストリーム・ライブ', 'パルス・アパレル', 'ノヴァ・オーディオ', 'エコー・メディア'];

  const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

  const prRank = pickSponsorRank(club);
  const prReq = prRank === 'PLATINUM' ? 4 : prRank === 'GOLD' ? 3 : 2;
  const prMult = SPONSOR_RANK_MULT[prRank] * tierMult;

  const perfRank = pickSponsorRank(club);
  const perfMult = SPONSOR_RANK_MULT[perfRank] * tierMult;

  const youthRank = pickSponsorRank(club);
  const youthReq = youthRank === 'PLATINUM' || youthRank === 'GOLD' ? 3 : 2;
  const youthMult = SPONSOR_RANK_MULT[youthRank] * tierMult;

  const popRank = pickSponsorRank(club);
  const minPop = Math.max(40, Math.min(750, Math.round(club.fanPopularity * 0.9 + (popRank === 'PLATINUM' ? 120 : popRank === 'GOLD' ? 60 : 20))));
  const popMult = SPONSOR_RANK_MULT[popRank] * tierMult;

  const offers: SponsorContract[] = [
    {
      id: `sp_pr_${uid}_1`,
      name: `${pick(prNames)}（広報協力）`,
      type: 'PR_COOP',
      rank: prRank,
      signingBonus: Math.round(1400 * prMult + popBonus * 0.5),
      weeklyIncome: Math.round(350 * prMult),
      successReward: Math.round(2800 * prMult),
      requiredPrCommands: prReq,
      completedPrCommands: 0,
      targetLabel: `期間中に配信・PRを${prReq}回実行（未達時は契約金1.2倍違約金）`,
      expiresWeek: expires,
      isResolved: false,
    },
    {
      id: `sp_perf_${uid}_2`,
      name: `${pick(perfNames)}（成績連動）`,
      type: 'PERFORMANCE',
      rank: perfRank,
      signingBonus: Math.round(800 * perfMult),
      weeklyIncome: Math.round(300 * perfMult),
      successReward: Math.round(6500 * perfMult),
      targetCondition: club.tier === 3 ? 'PROMOTION' : 'PLAYOFF',
      targetLabel: club.tier === 3 ? '昇格戦または上位進出で達成ボーナス' : 'プレイオフ／国際大会進出で達成ボーナス',
      expiresWeek: expires,
      isResolved: false,
    },
    {
      id: `sp_youth_${uid}_3`,
      name: `${pick(youthNames)}（若手育成支援）`,
      type: 'YOUTH_SUPPORT',
      rank: youthRank,
      signingBonus: Math.round(1000 * youthMult),
      weeklyIncome: Math.round(320 * youthMult),
      successReward: Math.round(3200 * youthMult),
      requiredYouthDrills: youthReq,
      completedYouthDrills: 0,
      targetLabel: `20歳以下の個人特訓を${youthReq}回実施で達成ボーナス`,
      expiresWeek: expires,
      isResolved: false,
    },
    {
      id: `sp_pop_${uid}_4`,
      name: `${pick(popNames)}（人気連動）`,
      type: 'POPULARITY',
      rank: popRank,
      signingBonus: Math.round(900 * popMult),
      weeklyIncome: Math.round(480 * popMult),
      successReward: Math.round(2400 * popMult),
      minPopularity: minPop,
      targetLabel: `ファン人気度 ${minPop} 以上維持で毎週支援金＆満了ボーナス`,
      expiresWeek: expires,
      isResolved: false,
    },
  ];

  if (club.fanPopularity >= 120 && Math.random() < 0.25) {
    const patRank = pickSponsorRank(club);
    const patMult = SPONSOR_RANK_MULT[patRank] * tierMult;
    offers.push({
      id: `sp_pat_${uid}_5`,
      name: '匿名パトロン（純粋支援）',
      type: 'PATRON',
      rank: patRank,
      signingBonus: Math.round(1800 * patMult + popBonus * 0.4),
      weeklyIncome: Math.round(400 * patMult),
      successReward: 0,
      targetLabel: 'ノルマなし・毎ターン支援金（期間満了まで継続）',
      expiresWeek: expires,
      isResolved: false,
    });
  }

  return offers;
}

export function acceptSponsorOffer(
  state: GameState,
  offer: SponsorContract
): GameState {
  const club = state.clubs[state.playerClubId];
  const activeCount = club.sponsors.filter((s) => !s.isResolved).length;
  if (activeCount >= getMaxSponsorSlots(club)) {
    return state;
  }
  if (club.sponsors.some((s) => s.id === offer.id)) {
    return state;
  }
  const currentOffers =
    state.availableSponsorOffers ?? generateSponsorOffers(club, state.totalTurns ?? state.currentWeek);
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

export function cancelSponsorContract(
  state: GameState,
  sponsorId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const target = club.sponsors.find((s) => s.id === sponsorId);
  if (!target) {
    return { nextState: state, message: '対象のスポンサーが見つかりません。', success: false };
  }
  const fee = target.isResolved ? 0 : Math.round(target.signingBonus * 0.5);
  if (club.funds < fee) {
    return {
      nextState: state,
      message: `中途解約の違約金 (${fee.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }
  const nextClub: Club = {
    ...club,
    funds: club.funds - fee,
    sponsors: club.sponsors.filter((s) => s.id !== sponsorId),
  };
  const msg =
    fee > 0
      ? `${target.name} との契約を中途解約しました（違約金 -${fee.toLocaleString()} Cr）。`
      : `${target.name} をリストから整理しました。`;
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

/**
 * 週次進行（週末試合の消化・財務処理・疲労＆体調・第52週決算）
 */
export function advanceWeek(state: GameState): GameState {
  const nextState = { ...state };
  const nextClubs = { ...state.clubs };
  const nextPlayers = { ...state.players };
  const nextSchedule = [...state.schedule];
  const logs = [...state.newsLog];

  // 1. 現在フェーズ・今ターンの未消化マッチをシミュレート（オフシーズンや観戦・休暇期間では消化しない）
  const isActiveMatchTurn =
    state.phaseMaxTurns === undefined &&
    state.currentPhase !== 'OFFSEASON' &&
    state.currentPhase !== 'AWARDS_SETTLEMENT';

  if (isActiveMatchTurn) {
    for (let i = 0; i < nextSchedule.length; i++) {
      const m = nextSchedule[i];
      if (m.week === state.currentWeek && !m.isCompleted && isMatchInPhase(m, state.currentPhase)) {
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
      winnerClub.fanPopularity = clampFanPopularity(winnerClub, winnerClub.fanPopularity + 4);
      loserClub.fanPopularity = clampFanPopularity(loserClub, loserClub.fanPopularity - 3);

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
  }

  // 1.5 U-20 アカデミーリーグ自動進行（Split 1/2/3中、全Tier 1クラブが参加）
  if (
    state.currentPhase === 'SPLIT_1' ||
    state.currentPhase === 'SPLIT_2' ||
    state.currentPhase === 'SPLIT_3'
  ) {
    const t1RegionClubs = Object.values(nextClubs).filter(
      (c) => c.regionId === state.playerRegionId && c.tier === 1
    );
    for (const c of t1RegionClubs) {
      if (!c.academyRosterIds) {
        nextClubs[c.id] = {
          ...nextClubs[c.id],
          academyRosterIds: createAcademyRosterForClub(c.id, c.regionId, nextPlayers),
          academyWins: nextClubs[c.id].academyWins ?? 0,
          academyLosses: nextClubs[c.id].academyLosses ?? 0,
        };
      }
    }
    const shuffled = [...t1RegionClubs].sort(() => Math.random() - 0.5);
    for (let i = 0; i + 1 < shuffled.length; i += 2) {
      const cA = nextClubs[shuffled[i].id];
      const cB = nextClubs[shuffled[i + 1].id];
      const avgOvr = (clubObj: Club) => {
        const ids = ROLES.map((r) => clubObj.academyRosterIds?.[r]).filter((id): id is string => Boolean(id));
        if (ids.length === 0) return 660;
        return ids.reduce((s, id) => s + (nextPlayers[id]?.overall ?? 660), 0) / ids.length;
      };
      const scoreA = avgOvr(cA) + (Math.random() - 0.5) * 40;
      const scoreB = avgOvr(cB) + (Math.random() - 0.5) * 40;
      const winClub = scoreA >= scoreB ? cA : cB;
      const loseClub = scoreA >= scoreB ? cB : cA;
      nextClubs[winClub.id] = { ...winClub, academyWins: (winClub.academyWins ?? 0) + 1 };
      nextClubs[loseClub.id] = { ...loseClub, academyLosses: (loseClub.academyLosses ?? 0) + 1 };

      for (const [targetC, gainAmt] of [
        [winClub, 2],
        [loseClub, 1],
      ] as const) {
        for (const r of ROLES) {
          const aid = targetC.academyRosterIds?.[r];
          const ap = aid ? nextPlayers[aid] : undefined;
          if (!ap) continue;
          const nextStats = { ...ap.stats };
          const statKeys = ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const;
          const k1 = statKeys[Math.floor(Math.random() * statKeys.length)];
          const k2 = statKeys[Math.floor(Math.random() * statKeys.length)];
          nextStats[k1] = Math.min(getStatCap(ap, k1), nextStats[k1] + gainAmt);
          nextStats[k2] = Math.min(getStatCap(ap, k2), nextStats[k2] + 1);
          nextPlayers[ap.id] = {
            ...ap,
            stats: nextStats,
            overall: calcOverall(nextStats),
          };
        }
      }
    }
  }

  // 2. プレイヤークラブのコンディション・広報・スポンサー精算（給与/分配金はSplit終了時に案B一括精算）
  const pClub = { ...nextClubs[state.playerClubId] };
  const rosterIds = [...ROLES.map((r) => pClub.starterIds[r]), ...pClub.subIds].filter((id) =>
    Boolean(id && nextPlayers[id]?.stats)
  );

  // 通訳・広報マネージャーによる人気UP & 炎上体質イベント
  const hasPrInterpreter = pClub.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER');
  if (hasPrInterpreter) {
    pClub.fanPopularity = Math.min(999, pClub.fanPopularity + 2);
  }
  const hasMoodMaker = rosterIds.some((id) => nextPlayers[id]?.traits?.blueTraits?.includes('ムードメーカー'));
  for (const pid of rosterIds) {
    const pl = nextPlayers[pid];
    if (pl?.traits?.redTraits?.includes('炎上体質') && Math.random() < 0.05) {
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

  // 医療ケア室による疲労軽減 & 体調更新
  if ((pClub.upperScrimCooldown ?? 0) > 0) {
    pClub.upperScrimCooldown = Math.max(0, (pClub.upperScrimCooldown ?? 0) - 1);
  }
  const medFactor = 1 - (pClub.facilities.MEDICAL_CARE - 1) * (0.6 / 7);
  const expHotelRec =
    state.expedition?.isConfigured &&
    (state.currentPhase === 'BLOCK_CUP' ||
      state.currentPhase === 'SPRING_CLASH' ||
      state.currentPhase === 'MSI' ||
      state.currentPhase === 'WORLDS')
      ? state.expedition.hotelTier === 'CHARTER'
        ? 10
        : state.expedition.hotelTier === 'BUSINESS'
        ? 5
        : 0
      : 0;
  for (const pid of rosterIds) {
    const p = { ...nextPlayers[pid] };
    p.fatigue = Math.max(0, p.fatigue - (Math.round(10 * (2 - medFactor)) + expHotelRec));
    if (p.importPenaltyWeeks > 0) p.importPenaltyWeeks -= 1;
    if (p.fatigue > 80 || (p.fatigue > 50 && p.traits?.redTraits?.includes('スランプ体質') && !hasMoodMaker)) {
      p.condition = 'SLUMP';
    } else if (p.fatigue > 60 && !hasMoodMaker) {
      p.condition = 'BAD';
    }
    nextPlayers[pid] = p;
  }

  // スポンサー継続支援金・期限・成績連動判定（満了/達成時は自動整理して枠を空ける）
  const turnNow = state.totalTurns ?? state.currentWeek;
  const hasPlayoffOrPromo = nextSchedule.some(
    (m) =>
      (m.homeClubId === pClub.id || m.awayClubId === pClub.id) &&
      (m.competitionName.includes('プレイオフ') || m.competitionName.includes('プロモーション') || m.competitionName.includes('Worlds') || m.competitionName.includes('MSI'))
  );
  let weeklySponsorTotal = 0;
  pClub.sponsors = pClub.sponsors
    .map((sp) => {
      if (!sp.isResolved && (sp.weeklyIncome ?? 0) > 0) {
        if (sp.type !== 'POPULARITY' || pClub.fanPopularity >= (sp.minPopularity ?? 0)) {
          weeklySponsorTotal += sp.weeklyIncome ?? 0;
        }
      }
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
      if (!sp.isResolved && turnNow >= sp.expiresWeek) {
        if (sp.type === 'PR_COOP') {
          const done = sp.completedPrCommands ?? 0;
          const req = sp.requiredPrCommands ?? 1;
          if (done >= req) {
            pClub.funds += sp.successReward;
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `💰 ${sp.name} のPRノルマ達成！報酬 +${sp.successReward.toLocaleString()} Cr を獲得。`,
              type: 'FINANCE',
            });
          } else {
            const penalty = Math.round(sp.signingBonus * 1.2);
            pClub.funds -= penalty;
            pClub.fanPopularity = Math.max(0, pClub.fanPopularity - 40);
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `⚠️ ${sp.name} のPRノルマ未達！違約金 -${penalty.toLocaleString()} Cr ＆ 人気 -40。`,
              type: 'FINANCE',
            });
          }
        } else if (sp.type === 'YOUTH_SUPPORT') {
          const done = sp.completedYouthDrills ?? 0;
          const req = sp.requiredYouthDrills ?? 2;
          if (done >= req) {
            pClub.funds += sp.successReward;
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `💰 ${sp.name} の若手育成目標達成！報酬 +${sp.successReward.toLocaleString()} Cr を獲得。`,
              type: 'FINANCE',
            });
          } else {
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `${sp.name} の契約期間が終了しました（育成目標未達）。`,
              type: 'FINANCE',
            });
          }
        } else if (sp.type === 'POPULARITY') {
          if (pClub.fanPopularity >= (sp.minPopularity ?? 0)) {
            pClub.funds += sp.successReward;
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `💰 ${sp.name} の人気度目標を維持！満了ボーナス +${sp.successReward.toLocaleString()} Cr を獲得。`,
              type: 'FINANCE',
            });
          } else {
            logs.unshift({
              week: state.currentWeek,
              year: state.year,
              message: `${sp.name} の契約期間が終了しました（人気度基準未達）。`,
              type: 'FINANCE',
            });
          }
        } else {
          logs.unshift({
            week: state.currentWeek,
            year: state.year,
            message: `${sp.name} とのスポンサー契約が期間満了しました。`,
            type: 'FINANCE',
          });
        }
        return { ...sp, isResolved: true };
      }
      return sp;
    })
    .filter((sp) => !sp.isResolved && turnNow < sp.expiresWeek);

  if (weeklySponsorTotal > 0) {
    pClub.funds += weeklySponsorTotal;
  }

  nextClubs[pClub.id] = pClub;

  // 3. フェーズ＆ターン進行（Split・国際大会・シーズンファイナル・期末決算）
  const transitioned = advancePhaseOrSubstep({
    ...nextState,
    clubs: nextClubs,
    players: nextPlayers,
    schedule: nextSchedule,
    newsLog: logs,
  });

  // スカウトプール補充（4ターンごとに古い候補を最大4名入れ替え）
  const nextTurnNum = transitioned.totalTurns ?? transitioned.currentWeek;
  let nextScoutPool = [...state.scoutPoolIds];
  if (nextTurnNum % 4 === 0 && nextScoutPool.length > 8) {
    const rotateCount = Math.min(4, nextScoutPool.length - 8);
    nextScoutPool = nextScoutPool.slice(rotateCount);
  }
  const updatedPlayers = { ...transitioned.players };
  const scoutSChance = 0.05 + (pClub.facilities.SCOUT_NETWORK - 1) * 0.012;
  while (nextScoutPool.length < 12) {
    const p = generatePlayer({
      role: ROLES[Math.floor(Math.random() * ROLES.length)],
      regionId: pClub.regionId,
      clubId: null,
      minOvr: 630,
      maxOvr: 770,
      ageMin: 16,
      ageMax: 19,
      potential: Math.random() < scoutSChance ? 'S' : Math.random() < 0.45 ? 'A' : 'B',
      isScouted: false,
    });
    updatedPlayers[p.id] = p;
    nextScoutPool.push(p.id);
  }

  const nextStaff = { ...state.staff };
  const roles: StaffRole[] = ['ASSISTANT_COACH', 'POSITION_COACH', 'DATA_ANALYST', 'TRAINER', 'PR_INTERPRETER'];
  let nextAvailStaff = [...state.availableStaffIds];
  if (nextTurnNum % 4 === 0) {
    // 4ターンごとに雇用候補を全員入れ替え（不要な未雇用データを掃除）
    const hiredSet = new Set(Object.values(transitioned.clubs).flatMap((c) => c.staffIds));
    for (const oldId of nextAvailStaff) {
      if (!hiredSet.has(oldId)) delete nextStaff[oldId];
    }
    nextAvailStaff = [];
  }
  while (nextAvailStaff.length < 5) {
    const existingRoles = new Set(nextAvailStaff.map((id) => nextStaff[id]?.role));
    const missingRole = roles.find((r) => !existingRoles.has(r));
    const role = missingRole ?? roles[Math.floor(Math.random() * roles.length)];
    const s = generateStaffCandidate(role, Math.floor(Math.random() * 3) + 1);
    nextStaff[s.id] = s;
    nextAvailStaff.push(s.id);
  }

  const nextSponsorOffers =
    !state.availableSponsorOffers || nextTurnNum % 10 === 0
      ? generateSponsorOffers(transitioned.clubs[transitioned.playerClubId], nextTurnNum)
      : state.availableSponsorOffers;

  const resultState: GameState = {
    ...transitioned,
    players: updatedPlayers,
    staff: nextStaff,
    scoutPoolIds: nextScoutPool,
    availableStaffIds: nextAvailStaff,
    availableSponsorOffers: nextSponsorOffers,
    newsLog: transitioned.newsLog.slice(0, 60),
  };

  return {
    ...resultState,
    pendingEvent: rollTurnEvent(resultState),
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

  const isOffseason = state.currentPhase === 'OFFSEASON';
  const baseMult = myClub.clubPrestige >= sellerClub.clubPrestige ? 1.5 : 2.0;
  // シーズン中の引き抜きは違約金2倍（3.0〜4.0倍）の重ペナルティ
  const penaltyMult = isOffseason ? baseMult : baseMult * 2.0;
  const remainingContract = Math.max(1, target.contractYearsLeft) * target.salaryPerYear;
  const buyoutCost = Math.round(remainingContract * penaltyMult);

  if (myClub.funds < buyoutCost) {
    return {
      nextState: state,
      message: `${isOffseason ? '' : '【シーズン中違約金2倍】'}違約金 (${buyoutCost.toLocaleString()} Cr) が不足しています。`,
      success: false,
    };
  }

  // 移籍意欲判定: シーズン中は年俸1.30倍以上、オフは1.15倍以上が必要（ファン人気が高いほど緩和）
  const fanRank = getFanRankInfo(myClub.fanPopularity);
  const minSalaryMult = Number(((isOffseason ? 1.15 : 1.3) * fanRank.poachMultFactor).toFixed(2));
  const salaryAttractive = offerSalary >= target.salaryPerYear * minSalaryMult;
  const tierAttractive = myClub.tier < sellerClub.tier;
  if (!salaryAttractive && !tierAttractive && myClub.clubPrestige < sellerClub.clubPrestige - 10) {
    return {
      nextState: state,
      message: `${target.name} は条件面を理由に移籍オファーを断りました（年俸${minSalaryMult.toFixed(2)}倍以上が必要）。`,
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

  // 獲得側クラブ（シーズン中の強行引き抜きはファン人気-25 & チーム疲労+10）
  const nextMyClub: Club = {
    ...myClub,
    funds: myClub.funds - buyoutCost,
    fanPopularity: isOffseason ? myClub.fanPopularity : Math.max(0, myClub.fanPopularity - 25),
    starterIds: { ...myClub.starterIds },
    subIds: [...myClub.subIds],
  };
  if (!isOffseason) {
    for (const r of ROLES) {
      const sid = nextMyClub.starterIds[r];
      if (sid && nextPlayers[sid]) {
        nextPlayers[sid] = {
          ...nextPlayers[sid],
          fatigue: Math.min(100, nextPlayers[sid].fatigue + 10),
        };
      }
    }
  }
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
    fatigue: isOffseason ? 0 : Math.min(100, target.fatigue + 15),
    condition: isOffseason ? 'NORMAL' : 'BAD',
    importPenaltyWeeks: isImport ? (myClub.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER') ? 5 : 10) : 0,
    isScouted: true,
  };

  const msg = isOffseason
    ? `⚡ 電撃移籍成立！${sellerClub.shortName} から ${target.name} (OVR ${target.overall}) を違約金 ${buyoutCost.toLocaleString()} Cr で獲得しました！`
    : `⚠️ シーズン中強行引き抜き！${sellerClub.shortName} から ${target.name} を違約金 ${buyoutCost.toLocaleString()} Cr で獲得（ペナルティ: 人気-25 / 疲労+10）`;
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
  const traitDef = TRAIT_BY_NAME[trait];
  const isGoldTrait = traitDef?.category === 'GOLD';
  const isGold = target.traits.goldTraits.includes(trait);
  const isBlue = target.traits.blueTraits.includes(trait);
  if (isGold || isBlue) {
    return { nextState: state, message: `${target.name} はすでに【${trait}】を習得済みです。`, success: false };
  }

  if (isGoldTrait && target.traits.goldTraits.length >= MAX_GOLD_TRAITS) {
    return { nextState: state, message: `${target.name} の金特所持上限（最大${MAX_GOLD_TRAITS}個）に達しています。`, success: false };
  }
  if (!isGoldTrait && target.traits.blueTraits.length >= MAX_BLUE_TRAITS) {
    return { nextState: state, message: `${target.name} の青特所持上限（最大${MAX_BLUE_TRAITS}個）に達しています。`, success: false };
  }

  const nextTarget: Player = {
    ...target,
    traits: {
      ...target.traits,
      goldTraits: isGoldTrait ? [...target.traits.goldTraits, trait] : target.traits.goldTraits,
      blueTraits: isGoldTrait ? target.traits.blueTraits : [...target.traits.blueTraits, trait],
    },
  };

  const msg = `✨ 特殊能力伝授！${coach.name} から ${target.name} へ${isGoldTrait ? '金特' : '青特'}【${trait}】が継承されました！`;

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

export const MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR = 2;
export const GOLD_AWAKEN_MIN_OVR = 780;

export function getBlueTraitCoachingCost(state: GameState): number {
  const club = state.clubs[state.playerClubId];
  const maxCoachLv = club.staffIds
    .map((id) => state.staff[id])
    .filter((s) => s?.role === 'POSITION_COACH')
    .reduce((max, s) => Math.max(max, s?.skillLevel ?? 1), 0);
  const practiceDiscount = Math.max(0, club.facilities.PRACTICE_ROOM - 1) * 500;
  return Math.max(6000, 15000 - maxCoachLv * 1500 - practiceDiscount);
}

export function getGoldAwakeningCost(state: GameState): number {
  const club = state.clubs[state.playerClubId];
  const maxCoachLv = club.staffIds
    .map((id) => state.staff[id])
    .filter((s) => s?.role === 'POSITION_COACH' || s?.role === 'ASSISTANT_COACH')
    .reduce((max, s) => Math.max(max, s?.skillLevel ?? 1), 0);
  return Math.max(18000, 35000 - maxCoachLv * 2500);
}

/**
 * オフシーズン特別指導で青特を1つ習得する（平日コマンド消費なし・年2回まで）
 */
export function teachBlueTraitSpecial(
  state: GameState,
  playerId: string,
  traitName: string
): { nextState: GameState; message: string; success: boolean } {
  if (state.currentPhase !== 'OFFSEASON') {
    return { nextState: state, message: '特別指導による青特習得はオフシーズン（ストーブリーグ）限定です。', success: false };
  }
  const used = state.traitCoachingsUsedThisYear ?? 0;
  if (used >= MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR) {
    return { nextState: state, message: `今年の特別指導枠（年${MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR}回）は使い切りました。`, success: false };
  }

  const club = state.clubs[state.playerClubId];
  const target = state.players[playerId];
  const def = TRAIT_BY_NAME[traitName];
  if (!target || target.clubId !== club.id || !def || def.category !== 'BLUE') {
    return { nextState: state, message: '対象の選手または青特が見つかりません。', success: false };
  }
  if (def.targetRoles && !def.targetRoles.includes(target.primaryRole)) {
    return { nextState: state, message: `${target.name}（${target.primaryRole}）はこの青特の対象外です。`, success: false };
  }
  if (target.traits.blueTraits.includes(traitName)) {
    return { nextState: state, message: `${target.name} はすでに【${traitName}】を所持しています。`, success: false };
  }
  if (target.traits.blueTraits.length >= MAX_BLUE_TRAITS) {
    return { nextState: state, message: `${target.name} の青特所持上限（最大${MAX_BLUE_TRAITS}個）に達しています。`, success: false };
  }

  const cost = getBlueTraitCoachingCost(state);
  if (club.funds < cost) {
    return { nextState: state, message: `特別指導の費用（${cost.toLocaleString()} Cr）が不足しています。`, success: false };
  }

  const nextClub: Club = { ...club, funds: club.funds - cost };
  const nextPlayer: Player = {
    ...target,
    traits: {
      ...target.traits,
      blueTraits: [...target.traits.blueTraits, traitName],
    },
  };
  const msg = `📘 特別指導！${target.name} が青特【${traitName}】を習得しました（-${cost.toLocaleString()} Cr）。`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      traitCoachingsUsedThisYear: used + 1,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: { ...state.players, [target.id]: nextPlayer },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'INFO' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 青特を上位の金特へ覚醒（進化）させる（平日コマンド消費なし・OVR 780以上）
 */
export function awakenGoldTrait(
  state: GameState,
  playerId: string,
  sourceBlueTrait: string,
  targetGoldTrait: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  const target = state.players[playerId];
  const goldDef = TRAIT_BY_NAME[targetGoldTrait];
  if (!target || target.clubId !== club.id || !goldDef || goldDef.category !== 'GOLD') {
    return { nextState: state, message: '対象の選手または金特が見つかりません。', success: false };
  }
  if (target.overall < GOLD_AWAKEN_MIN_OVR) {
    return { nextState: state, message: `金特覚醒には OVR ${GOLD_AWAKEN_MIN_OVR} 以上が必要です（現在 ${target.overall}）。`, success: false };
  }
  if (!target.traits.blueTraits.includes(sourceBlueTrait)) {
    return { nextState: state, message: `${target.name} は前提青特【${sourceBlueTrait}】を所持していません。`, success: false };
  }
  if (!TRAIT_EVOLUTION_MAP[sourceBlueTrait]?.includes(targetGoldTrait)) {
    return { nextState: state, message: `【${sourceBlueTrait}】から【${targetGoldTrait}】への覚醒ルートはありません。`, success: false };
  }
  if (goldDef.targetRoles && !goldDef.targetRoles.includes(target.primaryRole)) {
    return { nextState: state, message: `${target.name}（${target.primaryRole}）は【${targetGoldTrait}】の対象外ロールです。`, success: false };
  }
  if (target.traits.goldTraits.includes(targetGoldTrait)) {
    return { nextState: state, message: `${target.name} はすでに金特【${targetGoldTrait}】を所持しています。`, success: false };
  }
  if (target.traits.goldTraits.length >= MAX_GOLD_TRAITS) {
    return { nextState: state, message: `${target.name} の金特所持上限（最大${MAX_GOLD_TRAITS}個）に達しています。`, success: false };
  }

  const cost = getGoldAwakeningCost(state);
  if (club.funds < cost) {
    return { nextState: state, message: `金特覚醒の費用（${cost.toLocaleString()} Cr）が不足しています。`, success: false };
  }

  const nextClub: Club = { ...club, funds: club.funds - cost };
  const nextPlayer: Player = {
    ...target,
    traits: {
      ...target.traits,
      blueTraits: target.traits.blueTraits.filter((t) => t !== sourceBlueTrait),
      goldTraits: [...target.traits.goldTraits, targetGoldTrait],
    },
  };
  const msg = `👑 金特覚醒！${target.name} の【${sourceBlueTrait}】が金特【${targetGoldTrait}】へ進化しました！（-${cost.toLocaleString()} Cr）`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: { ...state.players, [target.id]: nextPlayer },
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

  const marketSalary = Math.round(
    estimateSalary(p.overall) * (p.isFranchisePlayer ? 0.85 : 1.0)
  );
  const nextSalary = Math.max(p.salaryPerYear, marketSalary);
  const bonus = Math.round(nextSalary * 0.15 * years);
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
    salaryPerYear: nextSalary,
    contractYearsLeft: years,
  };

  const msg = `${p.name} と ${years}年契約を更新しました（年俸 ${nextSalary.toLocaleString()} Cr / ボーナス -${bonus.toLocaleString()} Cr）。`;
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
 * 公式戦後の疲労加算（全試合）＋ 勝利時の熟練度進化 & 大舞台での赤特克服
 */
export function applyPostMatchProgression(
  state: GameState,
  usedChampByRole: Partial<Record<Role, string>>,
  didWin: boolean,
  isBigStage: boolean,
  format: SeriesFormat = 'Bo3'
): GameState {
  const club = state.clubs[state.playerClubId];
  const nextPlayers = { ...state.players };
  const logs = [...state.newsLog];

  const baseMatchFatigue = format === 'Bo1' ? 6 : format === 'Bo3' ? 10 : 16;
  const medFactor = 1 - (club.facilities.MEDICAL_CARE - 1) * (0.6 / 7);
  const matchFatigue = Math.max(2, Math.round(baseMatchFatigue * medFactor));

  for (const role of ROLES) {
    const pid = club.starterIds[role];
    const p = { ...nextPlayers[pid] };
    p.fatigue = Math.min(100, p.fatigue + matchFatigue);

    if (didWin) {
      const cid = usedChampByRole[role];
      if (cid) {
        const cur = p.masteries[cid] ?? { championId: cid, rank: 'NONE' as ChampionMasteryRank, progress: 0 };
        let nextProg = cur.progress + 10;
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
    }

    nextPlayers[pid] = p;
  }

  return {
    ...state,
    clubs: {
      ...state.clubs,
      [club.id]: {
        ...club,
        nextMatchScrimBuff: 0,
      },
    },
    players: nextPlayers,
    newsLog: logs,
  };
}

/**
 * U-20アカデミー選手を1軍サブへ昇格（空いた枠には新ルーキーを補充）
 */
export function promoteFromAcademy(
  state: GameState,
  role: Role
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  if (club.tier !== 1 || !club.academyRosterIds?.[role]) {
    return { nextState: state, message: '対象のアカデミー選手が見つかりません。', success: false };
  }
  if (club.subIds.length >= 5) {
    return { nextState: state, message: '1軍サブ枠（最大5名）がいっぱいです。', success: false };
  }
  const pid = club.academyRosterIds[role]!;
  const p = state.players[pid];
  if (!p) return { nextState: state, message: '選手データが存在しません。', success: false };

  const nextPlayers = { ...state.players };
  const replacement = generatePlayer({
    role,
    regionId: club.regionId,
    clubId: club.id,
    minOvr: 625,
    maxOvr: 705,
    ageMin: 16,
    ageMax: 18,
    potential: Math.random() < 0.06 ? 'S' : Math.random() < 0.4 ? 'A' : 'B',
  });
  nextPlayers[replacement.id] = replacement;
  nextPlayers[pid] = { ...p, contractYearsLeft: Math.max(2, p.contractYearsLeft), isScouted: true };

  const nextClub: Club = {
    ...club,
    subIds: [...club.subIds, pid],
    academyRosterIds: {
      ...club.academyRosterIds,
      [role]: replacement.id,
    },
  };
  const msg = `⬆️ アカデミーの ${p.name} (${role} / OVR ${p.overall}) を1軍サブへ昇格させました（2軍補充: ${replacement.name}）。`;
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: nextPlayers,
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'INFO' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 20歳以下の1軍サブ選手をU-20アカデミーへ降格（同ロールのアカデミー選手と入替）
 */
export function demoteSubToAcademy(
  state: GameState,
  subId: string
): { nextState: GameState; message: string; success: boolean } {
  const club = state.clubs[state.playerClubId];
  if (club.tier !== 1 || !club.academyRosterIds) {
    return { nextState: state, message: 'U-20アカデミーはTier 1所属時のみ利用できます。', success: false };
  }
  const sub = state.players[subId];
  if (!sub || !club.subIds.includes(subId)) {
    return { nextState: state, message: '対象の控え選手が見つかりません。', success: false };
  }
  if (sub.age > 20) {
    return { nextState: state, message: 'U-20アカデミーへ送れるのは20歳以下の選手のみです。', success: false };
  }
  const role = sub.primaryRole;
  const oldAcadId = club.academyRosterIds[role];
  const nextSubIds = club.subIds.filter((id) => id !== subId);
  if (oldAcadId) nextSubIds.push(oldAcadId);

  const nextClub: Club = {
    ...club,
    subIds: nextSubIds,
    academyRosterIds: {
      ...club.academyRosterIds,
      [role]: subId,
    },
  };
  const msg = `⬇️ ${sub.name} (${role}, ${sub.age}歳) をU-20アカデミーへ降格させました。`;
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'INFO' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * クラブショップでアイテムを購入する
 */
export function buyClubItem(
  state: GameState,
  itemId: ItemId
): { nextState: GameState; message: string; success: boolean } {
  const def = ITEM_BY_ID[itemId];
  if (!def || def.shopPrice === undefined) {
    return { nextState: state, message: 'このアイテムはショップで購入できません（大会・イベント限定）。', success: false };
  }
  const club = state.clubs[state.playerClubId];
  const bought = state.shopPurchasesThisYear?.[itemId] ?? 0;
  if (def.annualLimit !== undefined && bought >= def.annualLimit) {
    return { nextState: state, message: `${def.name} の年間購入上限（${def.annualLimit}回）に達しています。`, success: false };
  }
  if (club.funds < def.shopPrice) {
    return { nextState: state, message: `資金が不足しています（必要: ${def.shopPrice.toLocaleString()} Cr）。`, success: false };
  }

  const nextClub: Club = { ...club, funds: club.funds - def.shopPrice };
  const nextInv = { ...(state.inventory ?? {}), [itemId]: (state.inventory?.[itemId] ?? 0) + 1 };
  const nextBought = { ...(state.shopPurchasesThisYear ?? {}), [itemId]: bought + 1 };
  const msg = `🛒 ${def.icon} ${def.name} を購入しました（-${def.shopPrice.toLocaleString()} Cr）。`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      inventory: nextInv,
      shopPurchasesThisYear: nextBought,
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}

/**
 * 所持アイテムを選手に使用する（平日コマンド消費なし）
 */
export function applyClubItem(
  state: GameState,
  itemId: ItemId,
  playerId: string,
  options?: { traitName?: string; sourceBlueTrait?: string; targetGoldTrait?: string; champId?: string }
): { nextState: GameState; message: string; success: boolean } {
  const def = ITEM_BY_ID[itemId];
  const count = state.inventory?.[itemId] ?? 0;
  if (!def || count <= 0) {
    return { nextState: state, message: `${def?.name ?? 'アイテム'} を所持していません。`, success: false };
  }
  const club = state.clubs[state.playerClubId];
  const target = state.players[playerId];
  if (!target || target.clubId !== club.id) {
    return { nextState: state, message: '対象の所属選手が見つかりません。', success: false };
  }

  let nextPlayer: Player = { ...target };
  let msg = '';

  if (itemId === 'PRECISION_REPORT') {
    if (target.isCapRevealed) {
      return { nextState: state, message: `${target.name} はすでに上限・ポテンシャルが開示済みです。`, success: false };
    }
    nextPlayer = { ...target, isCapRevealed: true, isScouted: true };
    msg = `🔍 ${target.name} に精密査定レポートを使用！ポテンシャル【${target.potential}】と全能力の上限値が開示されました。`;
  } else if (itemId === 'RECOVERY_KIT') {
    nextPlayer = { ...target, fatigue: 0, condition: 'GOOD' };
    msg = `⚡ ${target.name} にリカバリーキットを使用！疲労が全回復（0%）し、コンディションが「好調」になりました。`;
  } else if (itemId === 'MENTAL_MANUAL') {
    if (target.traits.redTraits.length === 0) {
      return { nextState: state, message: `${target.name} には消去できる赤特がありません。`, success: false };
    }
    const targetRed =
      options?.traitName && target.traits.redTraits.includes(options.traitName)
        ? options.traitName
        : target.traits.redTraits[0];
    nextPlayer = {
      ...target,
      traits: {
        ...target.traits,
        redTraits: target.traits.redTraits.filter((t) => t !== targetRed),
      },
    };
    msg = `🧠 ${target.name} にメンタル克服マニュアルを使用！赤特【${targetRed}】を克服しました！`;
  } else if (itemId === 'BLUE_TRAIT_BOOK') {
    if (target.traits.blueTraits.length >= MAX_BLUE_TRAITS) {
      return { nextState: state, message: `${target.name} の青特所持上限（最大${MAX_BLUE_TRAITS}個）に達しています。`, success: false };
    }
    const tName = options?.traitName;
    const tDef = tName ? TRAIT_BY_NAME[tName] : undefined;
    if (!tName || !tDef || tDef.category !== 'BLUE') {
      return { nextState: state, message: '習得する青特を選択してください。', success: false };
    }
    if (tDef.targetRoles && !tDef.targetRoles.includes(target.primaryRole)) {
      return { nextState: state, message: `${target.name}（${target.primaryRole}）は【${tName}】の対象外ロールです。`, success: false };
    }
    if (target.traits.blueTraits.includes(tName)) {
      return { nextState: state, message: `${target.name} はすでに【${tName}】を所持しています。`, success: false };
    }
    nextPlayer = {
      ...target,
      traits: { ...target.traits, blueTraits: [...target.traits.blueTraits, tName] },
    };
    msg = `📘 ${target.name} に青特教本を使用！青特【${tName}】を習得しました！`;
  } else if (itemId === 'GOLD_AWAKEN_SCROLL') {
    if (target.traits.goldTraits.length >= MAX_GOLD_TRAITS) {
      return { nextState: state, message: `${target.name} の金特所持上限（最大${MAX_GOLD_TRAITS}個）に達しています。`, success: false };
    }
    if (target.overall < 700) {
      return { nextState: state, message: `覚醒の秘伝書は OVR 700 以上の選手に使用できます（現在 ${target.overall}）。`, success: false };
    }
    const src = options?.sourceBlueTrait;
    const tgt = options?.targetGoldTrait;
    const gDef = tgt ? TRAIT_BY_NAME[tgt] : undefined;
    if (!src || !tgt || !gDef || gDef.category !== 'GOLD' || !target.traits.blueTraits.includes(src) || !TRAIT_EVOLUTION_MAP[src]?.includes(tgt)) {
      return { nextState: state, message: '覚醒させる青特と金特の組み合わせを選択してください。', success: false };
    }
    if (gDef.targetRoles && !gDef.targetRoles.includes(target.primaryRole)) {
      return { nextState: state, message: `${target.name}（${target.primaryRole}）は【${tgt}】の対象外ロールです。`, success: false };
    }
    if (target.traits.goldTraits.includes(tgt)) {
      return { nextState: state, message: `${target.name} はすでに【${tgt}】を所持しています。`, success: false };
    }
    nextPlayer = {
      ...target,
      traits: {
        ...target.traits,
        blueTraits: target.traits.blueTraits.filter((t) => t !== src),
        goldTraits: [...target.traits.goldTraits, tgt],
      },
    };
    msg = `👑 覚醒の秘伝書！${target.name} の【${src}】が金特【${tgt}】へ覚醒しました！`;
  } else if (itemId === 'MASTERY_BOOST_BOOK') {
    const roleChamps = getChampionsForRole(target.primaryRole);
    const champ =
      (options?.champId ? roleChamps.find((c) => c.id === options.champId) : undefined) ??
      roleChamps.find((c) => (target.masteries[c.id]?.rank ?? 'NONE') !== 'GOD') ??
      roleChamps[0];
    if (!champ) {
      return { nextState: state, message: '対象チャンピオンが見つかりません。', success: false };
    }
    const cur = target.masteries[champ.id] ?? { championId: champ.id, rank: 'NONE' as ChampionMasteryRank, progress: 0 };
    if (cur.rank === 'GOD') {
      return { nextState: state, message: `${champ.name} の熟練度はすでに最高ランク[神]です。`, success: false };
    }
    const nextRank: ChampionMasteryRank =
      cur.rank === 'NONE' ? 'SINGLE_O' : cur.rank === 'SINGLE_O' ? 'DOUBLE_O' : 'GOD';
    const rankLabel = nextRank === 'SINGLE_O' ? '○' : nextRank === 'DOUBLE_O' ? '◎' : '神';
    nextPlayer = {
      ...target,
      masteries: {
        ...target.masteries,
        [champ.id]: { championId: champ.id, rank: nextRank, progress: 0 },
      },
    };
    msg = `🎮 熟練度ブースト書！${target.name} の ${champ.name} 熟練度が [${rankLabel}] にアップしました！`;
  } else if (itemId === 'LIMIT_BREAK_BOOK') {
    const used = target.limitBreaksUsed ?? 0;
    if (used >= 2) {
      return { nextState: state, message: `${target.name} の限界突破は最大（2回）に達しています。`, success: false };
    }
    const keys = ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const;
    const baseCaps = target.statCaps ?? {
      LAN: getStatCap(target, 'LAN'),
      MEC: getStatCap(target, 'MEC'),
      MOV: getStatCap(target, 'MOV'),
      TMF: getStatCap(target, 'TMF'),
      SUR: getStatCap(target, 'SUR'),
      MAC: getStatCap(target, 'MAC'),
    };
    const nextCaps = { ...baseCaps };
    for (const k of keys) {
      nextCaps[k] = Math.min(999, nextCaps[k] + 15);
    }
    nextPlayer = {
      ...target,
      statCaps: nextCaps,
      limitBreaksUsed: used + 1,
    };
    msg = `🚀 限界突破の極意！${target.name} の全能力上限が +15 解放されました（${used + 1}/2回目）！`;
  }

  const nextInv = { ...(state.inventory ?? {}), [itemId]: count - 1 };
  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      inventory: nextInv,
      players: { ...state.players, [target.id]: nextPlayer },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'AWARD' },
        ...state.newsLog,
      ],
    },
  };
}

export function getExpeditionCosts(expedition: ExpeditionState): {
  hotel: Record<ExpeditionHotelTier, number>;
  bootcamp: Record<ExpeditionBootcampTier, number>;
} {
  if (expedition.distanceTier === 'HOME') {
    return {
      hotel: { ECONOMY: 0, BUSINESS: 0, CHARTER: 0 },
      bootcamp: { CAFE: 0, GAMING_HOUSE: 0, PRO_BOOTCAMP: 0 },
    };
  }
  const distMult = expedition.distanceTier === 'LONG_HAUL' ? 1.5 : 1.0;
  const tierMult = expedition.isTier2Scale ? 0.5 : 1.0;
  const scale = (base: number) => Math.round(base * distMult * tierMult);
  return {
    hotel: {
      ECONOMY: 0,
      BUSINESS: scale(15000),
      CHARTER: scale(40000),
    },
    bootcamp: {
      CAFE: 0,
      GAMING_HOUSE: scale(18000),
      PRO_BOOTCAMP: scale(45000),
    },
  };
}

/**
 * 国際大会遠征プラン（宿泊＆現地環境）を確定する
 */
export function confirmExpeditionPlan(
  state: GameState,
  hotelTier: ExpeditionHotelTier,
  bootcampTier: ExpeditionBootcampTier
): { nextState: GameState; message: string; success: boolean } {
  const exp = state.expedition;
  if (!exp) {
    return { nextState: state, message: '遠征設定の対象大会がありません。', success: false };
  }
  const club = state.clubs[state.playerClubId];
  const costs = getExpeditionCosts(exp);
  const totalCost = costs.hotel[hotelTier] + costs.bootcamp[bootcampTier];
  if (club.funds < totalCost) {
    return {
      nextState: state,
      message: `遠征費用（${totalCost.toLocaleString()} Cr）が不足しています。グレードを下げて選択してください。`,
      success: false,
    };
  }

  const baseJetlag = exp.distanceTier === 'HOME' ? 0 : exp.distanceTier === 'LONG_HAUL' ? 20 : 8;
  const jetlagGain =
    hotelTier === 'CHARTER' ? 0 : hotelTier === 'BUSINESS' ? Math.round(baseJetlag * 0.5) : baseJetlag;

  const nextPlayers = { ...state.players };
  const rosterIds = [...ROLES.map((r) => club.starterIds[r]), ...club.subIds].filter((id) =>
    Boolean(id && nextPlayers[id]?.stats)
  );
  for (const pid of rosterIds) {
    const p = nextPlayers[pid];
    nextPlayers[pid] = {
      ...p,
      fatigue: Math.min(100, p.fatigue + jetlagGain),
      condition: hotelTier === 'CHARTER' ? 'GOOD' : p.condition,
    };
  }

  const nextClub: Club = { ...club, funds: club.funds - totalCost };
  const hotelLabel =
    hotelTier === 'CHARTER' ? 'チャーター機＆スイート' : hotelTier === 'BUSINESS' ? 'ビジネス＆4つ星' : 'エコノミー＆格安宿';
  const campLabel =
    bootcampTier === 'PRO_BOOTCAMP' ? '最高級ブートキャンプ' : bootcampTier === 'GAMING_HOUSE' ? 'ゲーミングハウス' : '簡易ネットカフェ';
  const msg = `✈️ ${exp.tournamentName} 遠征プラン確定！[${hotelLabel} / ${campLabel}]（-${totalCost.toLocaleString()} Cr${jetlagGain > 0 ? ` / 時差疲労+${jetlagGain}` : ' / 移動疲労ゼロ'}）`;

  return {
    success: true,
    message: msg,
    nextState: {
      ...state,
      clubs: { ...state.clubs, [club.id]: nextClub },
      players: nextPlayers,
      expedition: {
        ...exp,
        hotelTier,
        bootcampTier,
        isConfigured: true,
      },
      newsLog: [
        { week: state.currentWeek, year: state.year, message: msg, type: 'FINANCE' },
        ...state.newsLog,
      ],
    },
  };
}
