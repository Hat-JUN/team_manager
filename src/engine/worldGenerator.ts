import { generatePatchMeta, getChampionsForRole } from '@/data/champions';
import {
  REGIONS,
  STAR_PLAYERS,
  StarPlayerTemplate,
  TIER1_PRESET_CLUBS,
} from '@/data/regions';
import {
  ChampionMasteryEntry,
  Club,
  ClubTier,
  FacilityLevels,
  GameState,
  LeagueFormatType,
  Player,
  PlayerBaseStats,
  PotentialRank,
  RegionId,
  Role,
  ScheduledMatch,
  SeriesFormat,
  StaffMember,
  StaffRole,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

import { BLUE_TRAIT_NAMES, RED_TRAIT_NAMES } from '@/data/traits';

const FIRST_NAMES = [
  'Kaito', 'Ren', 'Haruto', 'Sora', 'Yuto', 'Riku', 'Aoi', 'Takumi',
  'Leo', 'Lucas', 'Liam', 'Noah', 'Ethan', 'Mason', 'Felix', 'Julian',
  'Minjun', 'Seojun', 'Jiho', 'Hyun', 'Dohyun', 'Siwoo',
  'Wei', 'Chen', 'Xiao', 'Lin', 'Jie', 'Ming',
  'Soren', 'Viktor', 'Bjorn', 'Freja', 'Astrid', 'Magnus', 'Kael', 'Vane',
  'Sylph', 'Raze', 'Nox', 'Arc', 'Nova', 'Onyx', 'Pulse', 'Apex',
  'Cinder', 'Mirage', 'Phantom', 'Aether', 'Frost', 'Flare', 'Lotus', 'Gale',
  'Orion', 'Specter', 'Wraith', 'Lumen', 'Echo', 'Atlas', 'Zenith', 'Chrono',
  'Dusk', 'Dawn', 'Volt', 'Rex', 'Jin', 'Haneul', 'Haru', 'Renji',
  'Kuro', 'Shiro', 'Toma', 'Yuma', 'Sena', 'Ryo', 'Akira', 'Hayato',
  'Minseok', 'Jaehyun', 'Woojin', 'Jihoon', 'Tian', 'Elk', 'Creme', 'Zeph',
  'Valkyr', 'Draven', 'Blitz', 'Strife', 'Bane', 'Cypher', 'Vortex', 'Kestrel',
];

const TIER2_CLUB_POOL: { name: string; shortName: string }[] = [
  { name: 'Crimson Foxes', shortName: 'CFX' },
  { name: 'Cobalt Ravens', shortName: 'CBR' },
  { name: 'Iron Wolves', shortName: 'IRW' },
  { name: 'Azure Dragons', shortName: 'AZD' },
  { name: 'Obsidian Owls', shortName: 'OBO' },
  { name: 'Silver Knights', shortName: 'SLK' },
  { name: 'Neon Sharks', shortName: 'NSH' },
  { name: 'Amber Hawks', shortName: 'AMH' },
  { name: 'Emerald Vipers', shortName: 'EMV' },
  { name: 'Solar Bears', shortName: 'SLB' },
  { name: 'Midnight Lynx', shortName: 'MDL' },
  { name: 'Tempest Titans', shortName: 'TPT' },
  { name: 'Scarlet Phoenix', shortName: 'SCP' },
  { name: 'Frost Giants', shortName: 'FRG' },
  { name: 'Golden Griffin', shortName: 'GDG' },
  { name: 'Shadow Panthers', shortName: 'SHP' },
  { name: 'Thunder Eagles', shortName: 'THE' },
  { name: 'Velvet Tigers', shortName: 'VLT' },
  { name: 'Granite Bulls', shortName: 'GRB' },
  { name: 'Phantom Jackals', shortName: 'PHJ' },
];

const BLUE_TRAIT_POOL = BLUE_TRAIT_NAMES;
const RED_TRAIT_POOL = RED_TRAIT_NAMES;

let idCounter = 1;
function nextId(prefix: string): string {
  return `${prefix}_${idCounter++}_${Math.random().toString(36).slice(2, 6)}`;
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function calcOverall(stats: PlayerBaseStats): number {
  return Math.round(
    (stats.LAN + stats.MEC + stats.MOV + stats.TMF + stats.SUR + stats.MAC) / 6
  );
}

/**
 * Step 2 準拠の年俸相場計算 (52週分割で毎週引き落とし)
 */
export function estimateSalary(overall: number): number {
  if (overall >= 950) return randInt(75000, 130000);
  if (overall >= 900) return randInt(42000, 72000);
  if (overall >= 850) return randInt(22000, 38000);
  if (overall >= 800) return randInt(11000, 20000);
  if (overall >= 730) return randInt(4000, 8500);
  return randInt(1500, 3000);
}

export function createAcademyRosterForClub(
  clubId: string,
  regionId: RegionId,
  playersMap: Record<string, Player>
): Record<Role, string> {
  const roster = {} as Record<Role, string>;
  for (const role of ROLES) {
    const p = generatePlayer({
      role,
      regionId,
      clubId,
      minOvr: 600,
      maxOvr: 685,
      ageMin: 16,
      ageMax: 18,
      potential: Math.random() < 0.08 ? 'S' : Math.random() < 0.45 ? 'A' : 'B',
    });
    playersMap[p.id] = p;
    roster[role] = p.id;
  }
  return roster;
}

export function createInitialFacilities(level: number): FacilityLevels {
  return {
    PRACTICE_ROOM: level,
    TACTICAL_LAB: level,
    MEDICAL_CARE: level,
    MENTAL_TRAINING: level,
    ACADEMY_WING: level,
    SCOUT_NETWORK: level,
    MEDIA_STUDIO: level,
  };
}

function createRandomFacilities(minLevel: number, maxLevel: number): FacilityLevels {
  return {
    PRACTICE_ROOM: randInt(minLevel, maxLevel),
    TACTICAL_LAB: randInt(minLevel, maxLevel),
    MEDICAL_CARE: randInt(minLevel, maxLevel),
    MENTAL_TRAINING: randInt(minLevel, maxLevel),
    ACADEMY_WING: randInt(minLevel, maxLevel),
    SCOUT_NETWORK: randInt(minLevel, maxLevel),
    MEDIA_STUDIO: randInt(minLevel, maxLevel),
  };
}

function buildMasteriesForRole(
  role: Role,
  doubleOCount: number,
  singleOCount: number,
  crossCount: number
): Record<string, ChampionMasteryEntry> {
  const pool = [...getChampionsForRole(role)].sort(() => Math.random() - 0.5);
  const masteries: Record<string, ChampionMasteryEntry> = {};

  let idx = 0;
  for (let i = 0; i < doubleOCount && idx < pool.length; i++, idx++) {
    masteries[pool[idx].id] = { championId: pool[idx].id, rank: 'DOUBLE_O', progress: 40 };
  }
  for (let i = 0; i < singleOCount && idx < pool.length; i++, idx++) {
    masteries[pool[idx].id] = { championId: pool[idx].id, rank: 'SINGLE_O', progress: 25 };
  }
  for (let i = 0; i < crossCount && idx < pool.length; i++, idx++) {
    masteries[pool[idx].id] = { championId: pool[idx].id, rank: 'CROSS', progress: 0 };
  }
  return masteries;
}

function createStarPlayer(tpl: StarPlayerTemplate, clubId: string): Player {
  const overall = calcOverall(tpl.stats);
  const masteries: Record<string, ChampionMasteryEntry> = {};

  for (const cid of tpl.godChamps) {
    masteries[cid] = { championId: cid, rank: 'GOD', progress: 100 };
  }
  for (const cid of tpl.doubleOChamps) {
    if (!masteries[cid]) {
      masteries[cid] = { championId: cid, rank: 'DOUBLE_O', progress: 60 };
    }
  }
  for (const cid of tpl.singleOChamps) {
    if (!masteries[cid]) {
      masteries[cid] = { championId: cid, rank: 'SINGLE_O', progress: 30 };
    }
  }
  for (const cid of tpl.crossChamps) {
    if (!masteries[cid]) {
      masteries[cid] = { championId: cid, rank: 'CROSS', progress: 0 };
    }
  }

  return {
    id: nextId('ply'),
    name: tpl.name,
    age: tpl.age,
    nationalityRegionId: tpl.regionId,
    primaryRole: tpl.role,
    subRoles: [],
    potential: 'S',
    stats: { ...tpl.stats },
    overall,
    traits: {
      goldTraits: [...tpl.goldTraits],
      blueTraits: [...tpl.blueTraits],
      redTraits: [...tpl.redTraits],
    },
    masteries,
    clubId,
    salaryPerYear: estimateSalary(overall),
    contractYearsLeft: randInt(1, 3),
    joinedAge: Math.max(16, tpl.age - 3),
    yearsAtClub: 3,
    isFranchisePlayer: true,
    importPenaltyWeeks: 0,
    fatigue: 0,
    condition: 'NORMAL',
    isScouted: true,
    retiringThisYear: false,
    isStarPlayer: true,
  };
}

interface GeneratePlayerOptions {
  name?: string;
  role: Role;
  regionId: RegionId;
  clubId: string | null;
  minOvr: number;
  maxOvr: number;
  ageMin?: number;
  ageMax?: number;
  potential?: PotentialRank;
  isScouted?: boolean;
  isStarPlayer?: boolean;
}

export function generatePlayer(opts: GeneratePlayerOptions): Player {
  const targetOvr = randInt(opts.minOvr, opts.maxOvr);
  const spread = 35;
  const clampStat = (v: number) => Math.max(400, Math.min(999, v));

  const stats: PlayerBaseStats = {
    LAN: clampStat(targetOvr + randInt(-spread, spread)),
    MEC: clampStat(targetOvr + randInt(-spread, spread)),
    MOV: clampStat(targetOvr + randInt(-spread, spread)),
    TMF: clampStat(targetOvr + randInt(-spread, spread)),
    SUR: clampStat(targetOvr + randInt(-spread, spread)),
    MAC: clampStat(targetOvr + randInt(-spread, spread)),
  };
  const overall = calcOverall(stats);
  const age = randInt(opts.ageMin ?? 17, opts.ageMax ?? 25);

  const potential: PotentialRank =
    opts.potential ??
    (overall >= 880 ? 'S' : overall >= 800 ? 'A' : overall >= 720 ? 'B' : 'C');

  // 能力別の個別上限（一芸特化＋選手タイプによる凸凹でPot BでもS/SS級の一芸が出うる）
  const baseCap = potential === 'S' ? 950 : potential === 'A' ? 885 : potential === 'B' ? 820 : 755;
  const archetype = pickRandom(['MACRO', 'MICRO', 'TEAMFIGHT', 'ROAM', 'BALANCED'] as const);
  const allStatKeys: (keyof PlayerBaseStats)[] = ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'];
  const specialtyCount = Math.random() < 0.35 ? 2 : 1;
  const specialtyKeys = new Set(
    [...allStatKeys].sort(() => Math.random() - 0.5).slice(0, specialtyCount)
  );
  const biasFor = (key: keyof PlayerBaseStats): number => {
    let b = specialtyKeys.has(key) ? randInt(55, 95) : 0;
    if (archetype === 'MACRO') b += key === 'MAC' || key === 'SUR' ? 40 : key === 'MEC' ? -45 : 0;
    if (archetype === 'MICRO') b += key === 'MEC' || key === 'LAN' ? 40 : key === 'MAC' ? -45 : 0;
    if (archetype === 'TEAMFIGHT') b += key === 'TMF' || key === 'SUR' ? 35 : key === 'MOV' ? -35 : 0;
    if (archetype === 'ROAM') b += key === 'MOV' || key === 'MAC' ? 35 : key === 'LAN' ? -35 : 0;
    return b;
  };
  const makeCap = (key: keyof PlayerBaseStats) =>
    Math.max(stats[key], Math.min(999, baseCap + biasFor(key) + randInt(-40, 35)));
  const statCaps: PlayerBaseStats = {
    LAN: makeCap('LAN'),
    MEC: makeCap('MEC'),
    MOV: makeCap('MOV'),
    TMF: makeCap('TMF'),
    SUR: makeCap('SUR'),
    MAC: makeCap('MAC'),
  };

  const doubleOCount = overall >= 840 ? 2 : overall >= 750 ? 1 : 0;
  const singleOCount = overall >= 700 ? 2 : 1;
  const crossCount = overall >= 850 ? 1 : randInt(1, 2);

  const blueTraits: string[] = [];
  if (overall >= 800 || Math.random() < 0.45) {
    blueTraits.push(pickRandom(BLUE_TRAIT_POOL));
  }
  const redTraits: string[] = [];
  if (overall < 760 || Math.random() < 0.5) {
    redTraits.push(pickRandom(RED_TRAIT_POOL));
  }

  return {
    id: nextId('ply'),
    name: opts.name ?? pickRandom(FIRST_NAMES),
    age,
    nationalityRegionId: opts.regionId,
    primaryRole: opts.role,
    subRoles: [],
    potential,
    stats,
    statCaps,
    overall,
    traits: {
      goldTraits: [],
      blueTraits,
      redTraits,
    },
    masteries: buildMasteriesForRole(opts.role, doubleOCount, singleOCount, crossCount),
    clubId: opts.clubId,
    salaryPerYear: estimateSalary(overall),
    contractYearsLeft: opts.clubId ? randInt(1, 3) : 0,
    joinedAge: age,
    yearsAtClub: opts.clubId ? randInt(0, 2) : 0,
    isFranchisePlayer: false,
    importPenaltyWeeks: 0,
    fatigue: 0,
    condition: 'NORMAL',
    isScouted: opts.isScouted ?? true,
    retiringThisYear: false,
    isStarPlayer: opts.isStarPlayer,
  };
}

export function generateStaffCandidate(role: StaffRole, skillLevel: number): StaffMember {
  const roleLabelMap: Record<StaffRole, string> = {
    ASSISTANT_COACH: 'アシスタントコーチ',
    POSITION_COACH: 'ポジションコーチ',
    DATA_ANALYST: 'データアナリスト',
    TRAINER: 'メンタル＆フィジカルトレーナー',
    PR_INTERPRETER: '通訳・広報マネージャー',
  };
  const assignedLane = role === 'POSITION_COACH' ? pickRandom(ROLES) : undefined;
  return {
    id: nextId('stf'),
    name: `${pickRandom(FIRST_NAMES)} (${roleLabelMap[role]})`,
    role,
    assignedLane,
    skillLevel,
    salaryPerYear: skillLevel * 1200,
    specialtyDescription: assignedLane
      ? `${assignedLane}ロールの能力成長+25%・熟練度UP`
      : `${roleLabelMap[role]} Lv.${skillLevel}`,
  };
}

function getTierOvrRange(tier: ClubTier, prestige: number, isMajor: boolean): [number, number] {
  const regionBonus = isMajor ? 20 : 0;
  if (tier === 1) {
    const base = 760 + Math.round((prestige - 65) * 3.8) + regionBonus;
    return [Math.max(750, base - 25), Math.min(945, base + 25)];
  }
  if (tier === 2) {
    const base = 715 + Math.round((prestige - 60) * 1.6) + Math.round(regionBonus * 0.5);
    return [Math.max(700, base - 25), Math.min(815, base + 20)];
  }
  return [625, 715];
}

function createRoundRobinRounds(clubs: Club[], roundsCount: number): [Club, Club][][] {
  const list = [...clubs];
  const n = list.length;
  if (n < 2) return [];

  const hasBye = n % 2 === 1;
  const arr: (Club | null)[] = hasBye ? [...list, null] : [...list];
  const m = arr.length;
  const allRounds: [Club, Club][][] = [];

  for (let r = 0; r < roundsCount; r++) {
    const rotating = [...arr];
    for (let roundIdx = 0; roundIdx < m - 1; roundIdx++) {
      const roundMatches: [Club, Club][] = [];
      for (let i = 0; i < m / 2; i++) {
        const c1 = rotating[i];
        const c2 = rotating[m - 1 - i];
        if (c1 && c2) {
          if (r % 2 === 0) roundMatches.push([c1, c2]);
          else roundMatches.push([c2, c1]);
        }
      }
      if (roundMatches.length > 0) allRounds.push(roundMatches);
      const last = rotating.pop()!;
      rotating.splice(1, 0, last);
    }
  }
  return allRounds;
}

function mapRoundsToWeeks(
  rounds: [Club, Club][][],
  weekStart: number,
  _weekEnd: number,
  competitionName: string,
  isHardFearless: boolean,
  format: SeriesFormat
): ScheduledMatch[] {
  const matches: ScheduledMatch[] = [];
  rounds.forEach((roundMatches, rIdx) => {
    const week = weekStart + rIdx;
    for (const [home, away] of roundMatches) {
      matches.push({
        id: nextId('mat'),
        week,
        competitionName,
        homeClubId: home.id,
        awayClubId: away.id,
        format,
        isHardFearless,
        isCompleted: false,
      });
    }
  });
  return matches;
}

/**
 * リージョン固有フォーマットに応じたスプリット日程を生成する（節単位で均等配置）
 */
export function generateSplitMatchesForLeague(
  clubs: Club[],
  weekStart: number,
  weekEnd: number,
  competitionName: string,
  isHardFearless: boolean,
  formatOrType: 'Bo1' | 'Bo3' | LeagueFormatType = 'Bo3'
): ScheduledMatch[] {
  const n = clubs.length;
  if (n < 2) return [];

  if (formatOrType === 'Bo1' || formatOrType === 'Bo3') {
    const rounds = createRoundRobinRounds(clubs, 1);
    return mapRoundsToWeeks(rounds, weekStart, weekEnd, competitionName, isHardFearless, formatOrType);
  }

  const mid = Math.ceil(n / 2);
  const groupA = clubs.slice(0, mid);
  const groupB = clubs.slice(mid);

  switch (formatOrType) {
    case 'BO1_SINGLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 1), weekStart, weekEnd, competitionName, isHardFearless, 'Bo1');
    case 'BO1_DOUBLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 2), weekStart, weekEnd, competitionName, isHardFearless, 'Bo1');
    case 'BO1_TRIPLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 3), weekStart, weekEnd, competitionName, isHardFearless, 'Bo1');
    case 'BO3_SINGLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 1), weekStart, weekEnd, competitionName, isHardFearless, 'Bo3');
    case 'BO3_DOUBLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 2), weekStart, weekEnd, competitionName, isHardFearless, 'Bo3');
    case 'BO3_TRIPLE_RR':
      return mapRoundsToWeeks(createRoundRobinRounds(clubs, 3), weekStart, weekEnd, competitionName, isHardFearless, 'Bo3');

    case 'BO3_2GROUP_SINGLE_RR': {
      const rA = createRoundRobinRounds(groupA, 1);
      const rB = createRoundRobinRounds(groupB, 1);
      return [
        ...mapRoundsToWeeks(rA, weekStart, weekEnd, `${competitionName} [Group A]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(rB, weekStart, weekEnd, `${competitionName} [Group B]`, isHardFearless, 'Bo3'),
      ];
    }

    case 'BO3_2GROUP_DOUBLE_RR': {
      const rA = createRoundRobinRounds(groupA, 2);
      const rB = createRoundRobinRounds(groupB, 2);
      return [
        ...mapRoundsToWeeks(rA, weekStart, weekEnd, `${competitionName} [Group A]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(rB, weekStart, weekEnd, `${competitionName} [Group B]`, isHardFearless, 'Bo3'),
      ];
    }

    case 'BO3_2STAGE_UPPER_LOWER': {
      const stage1End = weekStart + Math.floor((weekEnd - weekStart) / 2);
      const rA = createRoundRobinRounds(groupA, 1);
      const rB = createRoundRobinRounds(groupB, 1);
      return [
        ...mapRoundsToWeeks(rA, weekStart, stage1End, `${competitionName} [Stage 1-A]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(rB, weekStart, stage1End, `${competitionName} [Stage 1-B]`, isHardFearless, 'Bo3'),
      ];
    }

    case 'BO3_2DIV_INTERLEAGUE': {
      // 前半週で地区内2回、後半週で地区間交流戦1回を配置して週負荷を均等化
      const midWeek = weekStart + Math.floor((weekEnd - weekStart) * 0.6);
      const rA = createRoundRobinRounds(groupA, 2);
      const rB = createRoundRobinRounds(groupB, 2);
      const interRounds: [Club, Club][][] = [];
      for (let shift = 0; shift < Math.max(groupA.length, groupB.length); shift++) {
        const round: [Club, Club][] = [];
        for (let i = 0; i < groupA.length; i++) {
          const b = groupB[(i + shift) % groupB.length];
          if (b) round.push([groupA[i], b]);
        }
        if (round.length > 0) interRounds.push(round);
      }
      return [
        ...mapRoundsToWeeks(rA, weekStart, midWeek, `${competitionName} [North]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(rB, weekStart, midWeek, `${competitionName} [South]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(interRounds, Math.min(weekEnd, midWeek + 1), weekEnd, `${competitionName} [交流戦]`, isHardFearless, 'Bo3'),
      ];
    }

    case 'BO3_GSL': {
      const rA = createRoundRobinRounds(groupA, 1);
      const rB = createRoundRobinRounds(groupB, 1);
      return [
        ...mapRoundsToWeeks(rA, weekStart, weekEnd, `${competitionName} [GSL Group A]`, isHardFearless, 'Bo3'),
        ...mapRoundsToWeeks(rB, weekStart, weekEnd, `${competitionName} [GSL Group B]`, isHardFearless, 'Bo3'),
      ];
    }

    case 'BO3_SWISS': {
      const round1: [Club, Club][] = [];
      for (let i = 0; i < Math.floor(n / 2); i++) {
        round1.push([clubs[i * 2], clubs[i * 2 + 1]]);
      }
      return mapRoundsToWeeks([round1], weekStart, weekStart, `${competitionName} [Swiss R1]`, isHardFearless, 'Bo3');
    }
  }
}

export interface NewGameConfig {
  playerClubName: string;
  playerShortName: string;
  playerRegionId: RegionId;
  startingTier?: ClubTier;
}

/**
 * 全12リージョン・Tier 1 (108クラブ)・Tier 2 (108クラブ)・Tier 3・FA・スタッフを初期生成する
 */
export function generateInitialWorld(config: NewGameConfig): GameState {
  idCounter = 1;
  const clubs: Record<string, Club> = {};
  const players: Record<string, Player> = {};
  const staff: Record<string, StaffMember> = {};

  const starByClubKey = new Map<string, StarPlayerTemplate>();
  for (const sp of STAR_PLAYERS) {
    starByClubKey.set(`${sp.regionId}:${sp.clubShortName}`, sp);
  }

  const regionIds = Object.keys(REGIONS) as RegionId[];

  for (const regionId of regionIds) {
    const region = REGIONS[regionId];
    const isMajor = region.category === 'MAJOR';
    const presets = TIER1_PRESET_CLUBS[regionId];

    // 1. Tier 1 クラブ生成
    const tier1ClubIds: string[] = [];
    for (const preset of presets) {
      const clubId = nextId('clb');
      tier1ClubIds.push(clubId);
      const [minOvr, maxOvr] = getTierOvrRange(1, preset.prestige, isMajor);
      const starterIds = {} as Record<Role, string>;

      const starTpl = starByClubKey.get(`${regionId}:${preset.shortName}`);

      for (const role of ROLES) {
        let p: Player;
        if (starTpl && starTpl.role === role) {
          p = createStarPlayer(starTpl, clubId);
        } else if (preset.featuredPlayer && preset.featuredPlayer.role === role) {
          p = generatePlayer({
            name: preset.featuredPlayer.name,
            role,
            regionId,
            clubId,
            minOvr: Math.min(935, minOvr + 25),
            maxOvr: Math.min(955, maxOvr + 30),
            potential: 'S',
            isStarPlayer: true,
          });
        } else {
          p = generatePlayer({
            role,
            regionId,
            clubId,
            minOvr,
            maxOvr,
          });
        }
        players[p.id] = p;
        starterIds[role] = p.id;
      }

      const facLv = Math.min(8, Math.max(4, Math.round((preset.prestige - 55) / 5)));
      const academyRosterIds = createAcademyRosterForClub(clubId, regionId, players);
      clubs[clubId] = {
        id: clubId,
        name: preset.name,
        shortName: preset.shortName,
        regionId,
        tier: 1,
        isPlayerControlled: false,
        isAcademyTeam: false,
        funds: preset.prestige * 1500,
        fanPopularity: Math.min(999, preset.prestige * 7),
        facilities: createInitialFacilities(facLv),
        starterIds,
        subIds: [],
        academyRosterIds,
        academyWins: 0,
        academyLosses: 0,
        staffIds: [],
        sponsors: [],
        championshipPoints: 0,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
        clubPrestige: preset.prestige,
      };
    }

    // 2. Tier 2 クラブ生成 (純粋な独立プロクラブのみ：アカデミーは別軸のU-20リーグへ分離)
    const t2NameOffset = Object.keys(REGIONS).indexOf(regionId) * 3;
    for (let i = 0; i < region.tier2Count; i++) {
      const clubId = nextId('clb');
      const t2Entry = TIER2_CLUB_POOL[(t2NameOffset + i) % TIER2_CLUB_POOL.length];
      const clubName = `${region.name} ${t2Entry.name}`;
      const shortName = t2Entry.shortName;
      const prestige = randInt(54, 67);
      const [minOvr, maxOvr] = getTierOvrRange(2, prestige, isMajor);

      const starterIds = {} as Record<Role, string>;
      for (const role of ROLES) {
        const p = generatePlayer({
          role,
          regionId,
          clubId,
          minOvr,
          maxOvr,
          ageMin: 16,
          ageMax: 22,
        });
        players[p.id] = p;
        starterIds[role] = p.id;
      }

      clubs[clubId] = {
        id: clubId,
        name: clubName,
        shortName,
        regionId,
        tier: 2,
        isPlayerControlled: false,
        isAcademyTeam: false,
        funds: 35000,
        fanPopularity: randInt(40, 100),
        facilities: createInitialFacilities(2),
        starterIds,
        subIds: [],
        staffIds: [],
        sponsors: [],
        championshipPoints: 0,
        splitWins: 0,
        splitLosses: 0,
        splitGameDiff: 0,
        clubPrestige: prestige,
      };
    }
  }

  // 3. プレイヤークラブ配置＆Tier 3 クラブ生成
  const startingTier: ClubTier = config.startingTier ?? 3;
  const playerRegion = REGIONS[config.playerRegionId];
  const playerClubId = nextId('clb');
  const playerStarterIds = {} as Record<Role, string>;

  const removeReplacedClub = (targetTier: 1 | 2) => {
    const candidates = Object.values(clubs).filter(
      (c) => c.regionId === config.playerRegionId && c.tier === targetTier
    );
    if (candidates.length === 0) return;
    candidates.sort((a, b) => a.clubPrestige - b.clubPrestige);
    const victim = candidates[0];
    for (const r of ROLES) {
      const pid = victim.starterIds[r];
      if (pid) delete players[pid];
      const aid = victim.academyRosterIds?.[r];
      if (aid) delete players[aid];
    }
    for (const sid of victim.subIds) {
      delete players[sid];
    }
    delete clubs[victim.id];
  };

  if (startingTier === 1) {
    removeReplacedClub(1);
    const aceRole = pickRandom([...ROLES]);
    for (const role of ROLES) {
      const isAce = role === aceRole;
      const p = generatePlayer({
        role,
        regionId: config.playerRegionId,
        clubId: playerClubId,
        minOvr: isAce ? 810 : 760,
        maxOvr: isAce ? 845 : 820,
        ageMin: isAce ? 17 : 18,
        ageMax: isAce ? 21 : 24,
        potential: isAce ? 'S' : Math.random() < 0.35 ? 'A' : 'B',
        isScouted: true,
      });
      players[p.id] = p;
      playerStarterIds[role] = p.id;
    }

    const initialCoach = generateStaffCandidate('POSITION_COACH', 2);
    staff[initialCoach.id] = initialCoach;

    clubs[playerClubId] = {
      id: playerClubId,
      name: config.playerClubName || 'Valoria Rising',
      shortName: (config.playerShortName || 'VLR').toUpperCase().slice(0, 5),
      regionId: config.playerRegionId,
      tier: 1,
      isPlayerControlled: true,
      isAcademyTeam: false,
      funds: 80000,
      fanPopularity: 350,
      facilities: createInitialFacilities(4),
      starterIds: playerStarterIds,
      subIds: [],
      academyRosterIds: createAcademyRosterForClub(playerClubId, config.playerRegionId, players),
      academyWins: 0,
      academyLosses: 0,
      staffIds: [initialCoach.id],
      sponsors: [],
      championshipPoints: 0,
      splitWins: 0,
      splitLosses: 0,
      splitGameDiff: 0,
      clubPrestige: 62,
    };
  } else if (startingTier === 2) {
    removeReplacedClub(2);
    for (const role of ROLES) {
      const p = generatePlayer({
        role,
        regionId: config.playerRegionId,
        clubId: playerClubId,
        minOvr: 715,
        maxOvr: 775,
        ageMin: 17,
        ageMax: 22,
        potential: Math.random() < 0.35 ? 'A' : 'B',
        isScouted: true,
      });
      players[p.id] = p;
      playerStarterIds[role] = p.id;
    }

    const initialCoach = generateStaffCandidate('POSITION_COACH', 1);
    staff[initialCoach.id] = initialCoach;

    clubs[playerClubId] = {
      id: playerClubId,
      name: config.playerClubName || 'Valoria Rising',
      shortName: (config.playerShortName || 'VLR').toUpperCase().slice(0, 5),
      regionId: config.playerRegionId,
      tier: 2,
      isPlayerControlled: true,
      isAcademyTeam: false,
      funds: 35000,
      fanPopularity: 70,
      facilities: createRandomFacilities(2, 3),
      starterIds: playerStarterIds,
      subIds: [],
      staffIds: [initialCoach.id],
      sponsors: [],
      championshipPoints: 0,
      splitWins: 0,
      splitLosses: 0,
      splitGameDiff: 0,
      clubPrestige: 56,
    };
  } else {
    for (const role of ROLES) {
      const p = generatePlayer({
        role,
        regionId: config.playerRegionId,
        clubId: playerClubId,
        minOvr: 625,
        maxOvr: 710,
        ageMin: 17,
        ageMax: 21,
        potential: Math.random() < 0.3 ? 'A' : 'B',
        isScouted: true,
      });
      players[p.id] = p;
      playerStarterIds[role] = p.id;
    }

    // 初期ポジションコーチ1枠のみ雇用状態
    const initialCoach = generateStaffCandidate('POSITION_COACH', 1);
    staff[initialCoach.id] = initialCoach;

    clubs[playerClubId] = {
      id: playerClubId,
      name: config.playerClubName || 'Valoria Rising',
      shortName: (config.playerShortName || 'VLR').toUpperCase().slice(0, 5),
      regionId: config.playerRegionId,
      tier: 3,
      isPlayerControlled: true,
      isAcademyTeam: false,
      funds: 15000, // Step 2 初期資金 15,000 Cr
      fanPopularity: 10, // Step 2 初期ファン人気度 10
      facilities: createInitialFacilities(1),
      starterIds: playerStarterIds,
      subIds: [],
      staffIds: [initialCoach.id],
      sponsors: [],
      championshipPoints: 0,
      splitWins: 0,
      splitLosses: 0,
      splitGameDiff: 0,
      clubPrestige: 20,
    };
  }

  const tier3ClubsForSchedule: Club[] = startingTier === 3 ? [clubs[playerClubId]] : [];
  const tier3AiCount = startingTier === 3 ? 7 : 8;
  for (let i = 1; i <= tier3AiCount; i++) {
    const rivalId = nextId('clb');
    const starterIds = {} as Record<Role, string>;
    for (const role of ROLES) {
      const p = generatePlayer({
        role,
        regionId: config.playerRegionId,
        clubId: rivalId,
        minOvr: 620,
        maxOvr: 715,
      });
      players[p.id] = p;
      starterIds[role] = p.id;
    }
    const rivalClub: Club = {
      id: rivalId,
      name: `${config.playerRegionId} Open Team #${i}`,
      shortName: `OP${i}`,
      regionId: config.playerRegionId,
      tier: 3,
      isPlayerControlled: false,
      isAcademyTeam: false,
      funds: 15000,
      fanPopularity: randInt(10, 35),
      facilities: createInitialFacilities(1),
      starterIds,
      subIds: [],
      staffIds: [],
      sponsors: [],
      championshipPoints: 0,
      splitWins: 0,
      splitLosses: 0,
      splitGameDiff: 0,
      clubPrestige: randInt(18, 30),
    };
    clubs[rivalId] = rivalClub;
    tier3ClubsForSchedule.push(rivalClub);
  }

  // 4. FA市場・アマチュアスカウトプール・スタッフ候補生成
  const freeAgentIds: string[] = [];
  for (let i = 0; i < 20; i++) {
    const role = ROLES[i % ROLES.length];
    const p = generatePlayer({
      role,
      regionId: config.playerRegionId,
      clubId: null,
      minOvr: 660,
      maxOvr: 785,
      isScouted: true,
    });
    players[p.id] = p;
    freeAgentIds.push(p.id);
  }

  const scoutPoolIds: string[] = [];
  for (let i = 0; i < 15; i++) {
    const role = ROLES[i % ROLES.length];
    const p = generatePlayer({
      role,
      regionId: config.playerRegionId,
      clubId: null,
      minOvr: 630,
      maxOvr: 760,
      ageMin: 16,
      ageMax: 19,
      potential: Math.random() < 0.06 ? 'S' : Math.random() < 0.45 ? 'A' : 'B',
      isScouted: false, // 調査完了で能力・ポテンシャル・隠れ赤特が判明
    });
    players[p.id] = p;
    scoutPoolIds.push(p.id);
  }

  const availableStaffIds: string[] = [];
  const staffRoles: StaffRole[] = [
    'ASSISTANT_COACH',
    'POSITION_COACH',
    'DATA_ANALYST',
    'TRAINER',
    'PR_INTERPRETER',
  ];
  for (const sr of staffRoles) {
    const s = generateStaffCandidate(sr, randInt(1, 3));
    staff[s.id] = s;
    availableStaffIds.push(s.id);
  }

  // 5. Split 1 スケジュール生成 (フェーズ内マッチデー 1〜N として事前生成)
  const playerLeagueClubs =
    startingTier === 3
      ? tier3ClubsForSchedule
      : Object.values(clubs).filter(
          (c) => c.regionId === config.playerRegionId && c.tier === startingTier
        );
  const leagueLabel =
    startingTier === 1
      ? `${playerRegion.name} League - Split 1`
      : startingTier === 2
      ? `${playerRegion.name} Challengers - Split 1`
      : `${playerRegion.name} Open League - Split 1`;
  const schedule = generateSplitMatchesForLeague(
    playerLeagueClubs,
    1,
    10,
    leagueLabel,
    playerRegion.isAlwaysHardFearless,
    playerRegion.splitFormats.split1
  );

  const initialFundsLabel =
    startingTier === 1 ? '80,000' : startingTier === 2 ? '35,000' : '15,000';

  return {
    version: '2.0.0',
    year: 2027,
    currentWeek: 1,
    phaseMaxTurns: clubs[playerClubId]?.tier === 1 ? 3 : 5,
    totalTurns: 1,
    currentPhase: 'OFFSEASON',
    commandsRemainingThisWeek: 2,
    traitCoachingsUsedThisYear: 0,
    inventory: {
      PRECISION_REPORT: 1,
      RECOVERY_KIT: 1,
    },
    shopPurchasesThisYear: {},
    playerClubId,
    playerRegionId: config.playerRegionId,
    clubs,
    players,
    staff,
    freeAgentIds,
    scoutPoolIds,
    availableStaffIds,
    currentPatch: generatePatchMeta('27.1', 'Split 1 開幕メタ'),
    schedule,
    newsLog: [
      {
        week: 1,
        year: 2027,
        message: `${config.playerClubName} が ${playerRegion.fullName} (Tier ${startingTier}) に新規参戦しました！初期資金 ${initialFundsLabel} Cr。`,
        type: 'INFO',
      },
    ],
    isGameOver: false,
  };
}
