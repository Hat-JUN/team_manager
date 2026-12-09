import { PlayerBaseStats, RegionConfig, RegionId, Role } from '@/types/game';

/**
 * 全12リージョン公式規定 (6大メジャー + 6マイナー)
 */
export const REGIONS: Record<RegionId, RegionConfig> = {
  VCL: {
    id: 'VCL',
    name: 'VCL',
    fullName: 'ヴァロリア・チャンピオンズリーグ',
    category: 'MAJOR',
    tier1Count: 10,
    tier2Count: 10,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_1',
    description: '2026年世界王者 IMP を擁する、王道マクロと鉄壁の運営を誇る最強格リージョン。',
    splitFormats: {
      split1: 'BO3_2GROUP_DOUBLE_RR',
      split2: 'BO3_DOUBLE_RR',
      split3: 'BO3_DOUBLE_RR',
    },
  },
  ASL: {
    id: 'ASL',
    name: 'ASL',
    fullName: 'オーレリア・スーパーリーグ',
    category: 'MAJOR',
    tier1Count: 14,
    tier2Count: 14,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_2',
    description: '超大規模14チーム制。シーズン途中で上位・下位に再編される激戦区。',
    splitFormats: {
      split1: 'BO3_2GROUP_SINGLE_RR',
      split2: 'BO3_2STAGE_UPPER_LOWER',
      split3: 'BO3_2STAGE_UPPER_LOWER',
    },
  },
  FPL: {
    id: 'FPL',
    name: 'FPL',
    fullName: 'フロンティア・プレミアリーグ',
    category: 'MAJOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_3',
    description: 'スター軍団が集うショーマンシップ溢れるメジャーリージョン。',
    splitFormats: {
      split1: 'BO1_DOUBLE_RR',
      split2: 'BO1_TRIPLE_RR',
      split3: 'BO3_SINGLE_RR',
    },
  },
  ECL: {
    id: 'ECL',
    name: 'ECL',
    fullName: 'エリシアン・チャンピオンシップリーグ',
    category: 'MAJOR',
    tier1Count: 12,
    tier2Count: 12,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_4',
    description: '35分以降の逆転集団戦と独創的ドラフトで知られる欧州型リージョン。',
    splitFormats: {
      split1: 'BO1_SINGLE_RR',
      split2: 'BO1_SINGLE_RR',
      split3: 'BO1_SINGLE_RR',
    },
  },
  UPG: {
    id: 'UPG',
    name: 'UPG',
    fullName: 'ユーフォリア・パシフィック・ゲームズ',
    category: 'MAJOR',
    tier1Count: 12,
    tier2Count: 12,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_5',
    description: '超速攻・超攻撃的メタを特徴とする太平洋型2ディビジョン制リージョン。',
    splitFormats: {
      split1: 'BO3_2GROUP_SINGLE_RR',
      split2: 'BO3_2DIV_INTERLEAGUE',
      split3: 'BO3_2DIV_INTERLEAGUE',
    },
  },
  NEC: {
    id: 'NEC',
    name: 'NEC',
    fullName: 'ノルドハイム・エリート・サーキット',
    category: 'MAJOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: true,
    nationsUnionId: 'UNION_6',
    description: '全スプリット・全試合で「ハードフィアレスドラフト」を常時適用する実験的リーグ。',
    splitFormats: {
      split1: 'BO3_SINGLE_RR',
      split2: 'BO3_DOUBLE_RR',
      split3: 'BO3_DOUBLE_RR',
    },
  },
  HGL: {
    id: 'HGL',
    name: 'HGL',
    fullName: 'ハイペリオン・ゲームズリーグ',
    category: 'MINOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_1',
    description: '若手育成の名門リージョン。王道2回総当たり＋ステップラダーPOを採用。',
    splitFormats: {
      split1: 'BO3_DOUBLE_RR',
      split2: 'BO3_DOUBLE_RR',
      split3: 'BO3_DOUBLE_RR',
    },
  },
  KCL: {
    id: 'KCL',
    name: 'KCL',
    fullName: 'カラズム・チャンピオンシップリーグ',
    category: 'MINOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_2',
    description: 'かつての世界王者 KZL を擁する老獪マクロのリージョン。',
    splitFormats: {
      split1: 'BO3_GSL',
      split2: 'BO3_GSL',
      split3: 'BO3_GSL',
    },
  },
  SBL: {
    id: 'SBL',
    name: 'SBL',
    fullName: 'ソリス・バトルリーグ',
    category: 'MINOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_3',
    description: 'レベル1インベードと奇襲を武器とする短期決戦・スイス方式リージョン。',
    splitFormats: {
      split1: 'BO3_SWISS',
      split2: 'BO3_SWISS',
      split3: 'BO3_SWISS',
    },
  },
  ZPL: {
    id: 'ZPL',
    name: 'ZPL',
    fullName: 'ゼファー・プレミアリーグ',
    category: 'MINOR',
    tier1Count: 6,
    tier2Count: 6,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_4',
    description: '平均試合時間40分超の鉄壁防衛戦を繰り広げる少数精鋭6チーム制。',
    splitFormats: {
      split1: 'BO3_TRIPLE_RR',
      split2: 'BO3_TRIPLE_RR',
      split3: 'BO3_TRIPLE_RR',
    },
  },
  MBL: {
    id: 'MBL',
    name: 'MBL',
    fullName: 'ミラージュ・バトルリーグ',
    category: 'MINOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: true,
    nationsUnionId: 'UNION_5',
    description: '全スプリット・全試合でハードフィアレスを適用する職人・変則ピックのリージョン。',
    splitFormats: {
      split1: 'BO3_SINGLE_RR',
      split2: 'BO3_SINGLE_RR',
      split3: 'BO3_DOUBLE_RR',
    },
  },
  RPL: {
    id: 'RPL',
    name: 'RPL',
    fullName: 'リフトランド・プレミアリーグ',
    category: 'MINOR',
    tier1Count: 8,
    tier2Count: 8,
    isAlwaysHardFearless: false,
    nationsUnionId: 'UNION_6',
    description: 'ソロキューランク1位常連の個人技モンスターが集う超攻撃的Bo1リージョン。',
    splitFormats: {
      split1: 'BO1_DOUBLE_RR',
      split2: 'BO1_DOUBLE_RR',
      split3: 'BO1_DOUBLE_RR',
    },
  },
};

export type ContinentId = 'ORIENT' | 'OCCIDENT' | 'PACIFIC_NORD';

export const REGION_CONTINENT: Record<RegionId, ContinentId> = {
  VCL: 'ORIENT',
  ASL: 'ORIENT',
  HGL: 'ORIENT',
  KCL: 'ORIENT',
  FPL: 'OCCIDENT',
  ECL: 'OCCIDENT',
  SBL: 'OCCIDENT',
  ZPL: 'OCCIDENT',
  UPG: 'PACIFIC_NORD',
  NEC: 'PACIFIC_NORD',
  MBL: 'PACIFIC_NORD',
  RPL: 'PACIFIC_NORD',
};

export const CONTINENT_LABELS: Record<ContinentId, string> = {
  ORIENT: '東洋大陸 (Orient)',
  OCCIDENT: '西方大陸 (Occident)',
  PACIFIC_NORD: '環太平洋・極北圏 (Pacific-Nord)',
};

export const MAJOR_HOST_ROTATION: RegionId[] = ['VCL', 'ASL', 'FPL', 'ECL', 'UPG', 'NEC'];

export function getHostRegionForTournament(
  year: number,
  phase: 'BLOCK_CUP' | 'SPRING_CLASH' | 'MSI' | 'WORLDS',
  playerRegionId: RegionId
): RegionId {
  if (phase === 'BLOCK_CUP') {
    const cont = REGION_CONTINENT[playerRegionId];
    const blockMajors: Record<ContinentId, [RegionId, RegionId]> = {
      ORIENT: ['VCL', 'ASL'],
      OCCIDENT: ['FPL', 'ECL'],
      PACIFIC_NORD: ['UPG', 'NEC'],
    };
    return blockMajors[cont][year % 2];
  }
  const offset = phase === 'SPRING_CLASH' ? 0 : phase === 'MSI' ? 1 : 2;
  return MAJOR_HOST_ROTATION[(year * 3 + offset) % MAJOR_HOST_ROTATION.length];
}

export function getTravelDistanceTier(
  from: RegionId,
  to: RegionId
): 'HOME' | 'NEAR' | 'LONG_HAUL' {
  if (from === to) return 'HOME';
  if (REGION_CONTINENT[from] === REGION_CONTINENT[to]) return 'NEAR';
  return 'LONG_HAUL';
}

export interface PresetClubDefinition {
  name: string;
  shortName: string;
  prestige: number;
  featuredPlayer?: {
    name: string;
    role: Role;
  };
}

/**
 * PDF記載のTier 1 全108チーム（各リージョンの注目選手データ含む）
 */
export const TIER1_PRESET_CLUBS: Record<RegionId, PresetClubDefinition[]> = {
  VCL: [
    { name: 'Valoria Imperium', shortName: 'IMP', prestige: 98, featuredPlayer: { name: 'Soren', role: 'MID' } },
    { name: 'Valoria Knights', shortName: 'VLK', prestige: 90, featuredPlayer: { name: 'Vane', role: 'TOP' } },
    { name: 'Iron Citadel', shortName: 'ICT', prestige: 88, featuredPlayer: { name: 'Gideon', role: 'SUP' } },
    { name: 'Aegis Vanguard', shortName: 'AGV', prestige: 85, featuredPlayer: { name: 'Kael', role: 'JG' } },
    { name: 'Crown Sovereigns', shortName: 'CRW', prestige: 83, featuredPlayer: { name: 'Lyra', role: 'ADC' } },
    { name: 'Silver Bastion', shortName: 'SLB', prestige: 80, featuredPlayer: { name: 'Darius', role: 'TOP' } },
    { name: 'Oathkeeper Gaming', shortName: 'OKG', prestige: 78, featuredPlayer: { name: 'Mira', role: 'MID' } },
    { name: 'Royal Griffin', shortName: 'RYG', prestige: 76, featuredPlayer: { name: 'Titus', role: 'JG' } },
    { name: 'Paladin Order', shortName: 'PLD', prestige: 74, featuredPlayer: { name: 'Caelum', role: 'ADC' } },
    { name: 'Valoria Academy', shortName: 'VLA', prestige: 71, featuredPlayer: { name: 'Riven', role: 'SUP' } },
  ],
  ASL: [
    { name: 'Aurelia Crimson Sun', shortName: 'ACS', prestige: 96, featuredPlayer: { name: 'Zayne', role: 'TOP' } },
    { name: 'Scarlet Lotus', shortName: 'SCL', prestige: 95, featuredPlayer: { name: 'Ren', role: 'MID' } },
    { name: 'Thunder Drake', shortName: 'TDK', prestige: 89, featuredPlayer: { name: 'Volta', role: 'JG' } },
    { name: 'Golden Dragon', shortName: 'GDR', prestige: 87, featuredPlayer: { name: 'Jin', role: 'ADC' } },
    { name: 'Blazing Phoenix', shortName: 'BPX', prestige: 85, featuredPlayer: { name: 'Akira', role: 'MID' } },
    { name: 'Jade Tiger', shortName: 'JDT', prestige: 83, featuredPlayer: { name: 'Kuro', role: 'TOP' } },
    { name: 'Obsidian Fang', shortName: 'OBF', prestige: 81, featuredPlayer: { name: 'Ryu', role: 'JG' } },
    { name: 'Solar Empire', shortName: 'SLE', prestige: 79, featuredPlayer: { name: 'Soraia', role: 'SUP' } },
    { name: 'Vermilion Bird', shortName: 'VMB', prestige: 77, featuredPlayer: { name: 'Haku', role: 'ADC' } },
    { name: 'Storm Chasers', shortName: 'STC', prestige: 76, featuredPlayer: { name: 'Leo', role: 'MID' } },
    { name: 'Iron Lotus', shortName: 'IRL', prestige: 74, featuredPlayer: { name: 'Kenji', role: 'TOP' } },
    { name: 'Azure Serpent', shortName: 'AZS', prestige: 73, featuredPlayer: { name: 'Nyx', role: 'JG' } },
    { name: 'Red Canyon', shortName: 'RDC', prestige: 71, featuredPlayer: { name: 'Taro', role: 'SUP' } },
    { name: 'Dawnbreakers', shortName: 'DWB', prestige: 70, featuredPlayer: { name: 'Yuki', role: 'ADC' } },
  ],
  FPL: [
    { name: 'Frontier Golden Eagles', shortName: 'FGE', prestige: 91, featuredPlayer: { name: 'Luxor', role: 'MID' } },
    { name: 'Starlight Syndicate', shortName: 'SLS', prestige: 93, featuredPlayer: { name: 'Ace', role: 'ADC' } },
    { name: 'Maverick Outlaws', shortName: 'MVO', prestige: 85, featuredPlayer: { name: 'Blaze', role: 'JG' } },
    { name: 'Redrock Titans', shortName: 'RRT', prestige: 82, featuredPlayer: { name: 'Atlas', role: 'TOP' } },
    { name: 'Pioneer Spirit', shortName: 'PNS', prestige: 80, featuredPlayer: { name: 'Nova', role: 'MID' } },
    { name: 'Canyon Rangers', shortName: 'CNR', prestige: 78, featuredPlayer: { name: 'Flint', role: 'SUP' } },
    { name: 'Liberty Wings', shortName: 'LBW', prestige: 76, featuredPlayer: { name: 'Jet', role: 'ADC' } },
    { name: 'Starlight United', shortName: 'SLU', prestige: 74, featuredPlayer: { name: 'Orion', role: 'JG' } },
  ],
  ECL: [
    { name: 'Elysium Sanctum', shortName: 'ELS', prestige: 92, featuredPlayer: { name: 'Oracles', role: 'SUP' } },
    { name: 'Celestial Choir', shortName: 'CLC', prestige: 87, featuredPlayer: { name: 'Seraph', role: 'MID' } },
    { name: 'Radiant Bastion', shortName: 'RDB', prestige: 85, featuredPlayer: { name: 'Aurelius', role: 'TOP' } },
    { name: 'Arcane Academy', shortName: 'ACA', prestige: 83, featuredPlayer: { name: 'Merlin', role: 'MID' } },
    { name: 'Valkyrie Esports', shortName: 'VLK-E', prestige: 81, featuredPlayer: { name: 'Freya-E', role: 'ADC' } },
    { name: 'Solaris Knights', shortName: 'SLK', prestige: 79, featuredPlayer: { name: 'Lancelot', role: 'JG' } },
    { name: 'Astral Guild', shortName: 'ASG', prestige: 77, featuredPlayer: { name: 'Cassian', role: 'SUP' } },
    { name: 'Luminance Gaming', shortName: 'LMG', prestige: 75, featuredPlayer: { name: 'Vesper', role: 'TOP' } },
    { name: 'Elysian Sparks', shortName: 'ESP', prestige: 73, featuredPlayer: { name: 'Zephyr', role: 'JG' } },
    { name: 'Harmony Club', shortName: 'HMC', prestige: 71, featuredPlayer: { name: 'Lyric', role: 'ADC' } },
    { name: 'Dawn Citadel', shortName: 'DWC', prestige: 70, featuredPlayer: { name: 'Sol', role: 'TOP' } },
    { name: 'Starfall Knights', shortName: 'SFK', prestige: 69, featuredPlayer: { name: 'Lumen', role: 'SUP' } },
  ],
  UPG: [
    { name: 'Pacific Typhoon', shortName: 'PTF', prestige: 90, featuredPlayer: { name: 'Sora', role: 'ADC' } },
    { name: 'Coral Reefers', shortName: 'CRF', prestige: 84, featuredPlayer: { name: 'Kai', role: 'JG' } },
    { name: 'Tidal Wave', shortName: 'TDW', prestige: 82, featuredPlayer: { name: 'Nami-U', role: 'SUP' } },
    { name: 'Volcanic Eruption', shortName: 'VCE', prestige: 80, featuredPlayer: { name: 'Magma', role: 'TOP' } },
    { name: 'Oceanic Drift', shortName: 'OCD', prestige: 78, featuredPlayer: { name: 'Wave', role: 'MID' } },
    { name: 'Sunburst Gaming', shortName: 'SBG', prestige: 76, featuredPlayer: { name: 'Ray', role: 'ADC' } },
    { name: 'Lagoon Guardians', shortName: 'LGG', prestige: 74, featuredPlayer: { name: 'Pearl', role: 'SUP' } },
    { name: 'Monsoon Riders', shortName: 'MSR', prestige: 73, featuredPlayer: { name: 'Gale', role: 'JG' } },
    { name: 'Pearl Harbor Club', shortName: 'PHC', prestige: 71, featuredPlayer: { name: 'Coral', role: 'MID' } },
    { name: 'Atoll United', shortName: 'ATU', prestige: 70, featuredPlayer: { name: 'Tide', role: 'TOP' } },
    { name: 'Archipelago United', shortName: 'APU', prestige: 69, featuredPlayer: { name: 'Marlin', role: 'ADC' } },
    { name: 'Azure Kraken', shortName: 'AZK', prestige: 68, featuredPlayer: { name: 'Abyss', role: 'JG' } },
  ],
  NEC: [
    { name: 'Nordheim Frostbite', shortName: 'NFB', prestige: 88, featuredPlayer: { name: 'Freya', role: 'JG' } },
    { name: 'Glacier Wolves', shortName: 'GLW', prestige: 85, featuredPlayer: { name: 'Fenrir', role: 'TOP' } },
    { name: 'Aurora Borealis', shortName: 'ARB', prestige: 91, featuredPlayer: { name: 'Soren-N', role: 'MID' } },
    { name: 'Valhalla Raiders', shortName: 'VHR', prestige: 82, featuredPlayer: { name: 'Thor', role: 'JG' } },
    { name: 'Fjord Guardians', shortName: 'FJG', prestige: 79, featuredPlayer: { name: 'Odin', role: 'SUP' } },
    { name: 'Icebreaker Gaming', shortName: 'IBG', prestige: 77, featuredPlayer: { name: 'Frost', role: 'ADC' } },
    { name: 'Tundra Foxes', shortName: 'TDF', prestige: 75, featuredPlayer: { name: 'Loki', role: 'MID' } },
    { name: 'Polar Star', shortName: 'PLS', prestige: 73, featuredPlayer: { name: 'Valkyrie', role: 'TOP' } },
  ],
  HGL: [
    { name: 'Hyperion Nova', shortName: 'HPN', prestige: 84, featuredPlayer: { name: 'Spark', role: 'JG' } },
    { name: 'Nova Rising', shortName: 'NVR', prestige: 76 },
    { name: 'Star Forge', shortName: 'STF', prestige: 74 },
    { name: 'Zenith Youth', shortName: 'ZNY', prestige: 72 },
    { name: 'Apex Seed', shortName: 'APS', prestige: 70 },
    { name: 'Comet Crew', shortName: 'CMC', prestige: 68 },
    { name: 'Meteorite', shortName: 'MTR', prestige: 66 },
    { name: 'Orbit Club', shortName: 'OBC', prestige: 65 },
  ],
  KCL: [
    { name: 'Kharazm Legends', shortName: 'KZL', prestige: 85, featuredPlayer: { name: 'Chronos', role: 'MID' } },
    { name: 'Desert Mirage', shortName: 'DSM', prestige: 76 },
    { name: 'Sandstorm', shortName: 'SDS', prestige: 74 },
    { name: 'Oasis Kings', shortName: 'OSK', prestige: 72 },
    { name: 'Ancient Guard', shortName: 'ANG', prestige: 70 },
    { name: 'Nomad Raiders', shortName: 'NMR', prestige: 68 },
    { name: 'Dune Runners', shortName: 'DNR', prestige: 67 },
    { name: 'Sun Scorpions', shortName: 'SSC', prestige: 65 },
  ],
  SBL: [
    { name: 'Solis Vipers', shortName: 'SLV', prestige: 81, featuredPlayer: { name: 'Vipera', role: 'JG' } },
    { name: 'Venom Strike', shortName: 'VNS', prestige: 75 },
    { name: 'Shadow Fang', shortName: 'SHF', prestige: 73 },
    { name: 'Ambush Gaming', shortName: 'ABG', prestige: 71 },
    { name: 'Viper Pit', shortName: 'VPP', prestige: 69 },
    { name: 'Cobra Kai', shortName: 'CBK', prestige: 68 },
    { name: 'Mirage Fang', shortName: 'MRF', prestige: 66 },
    { name: 'Desert Rose', shortName: 'DRS', prestige: 65 },
  ],
  ZPL: [
    { name: 'Zephyr Fortress', shortName: 'ZPF', prestige: 82, featuredPlayer: { name: 'Aegis-Z', role: 'SUP' } },
    { name: 'Iron Wall', shortName: 'IRW', prestige: 76 },
    { name: 'Wind Bastion', shortName: 'WNB', prestige: 74 },
    { name: 'Gale Shield', shortName: 'GLS', prestige: 71 },
    { name: 'Sky Citadel', shortName: 'SKC', prestige: 69 },
    { name: 'Cloud Guard', shortName: 'CLG', prestige: 67 },
  ],
  MBL: [
    { name: 'Mirage Illusion', shortName: 'MBI', prestige: 81, featuredPlayer: { name: 'Joker', role: 'TOP' } },
    { name: 'Phantom Trick', shortName: 'PHT', prestige: 75 },
    { name: 'Jester Club', shortName: 'JSC', prestige: 73 },
    { name: 'Enigma', shortName: 'ENG', prestige: 71 },
    { name: 'Puzzle Box', shortName: 'PZB', prestige: 69 },
    { name: 'Riddle Gaming', shortName: 'RDG', prestige: 68 },
    { name: 'Kaleidoscope', shortName: 'KLD', prestige: 66 },
    { name: 'Prism', shortName: 'PRS', prestige: 65 },
  ],
  RPL: [
    { name: 'Riftland Chaos', shortName: 'RLC', prestige: 82, featuredPlayer: { name: 'Chaos', role: 'MID' } },
    { name: 'Anarchy', shortName: 'ANC', prestige: 75 },
    { name: 'Wildcards', shortName: 'WLC', prestige: 73 },
    { name: 'SoloQ Kings', shortName: 'SQK', prestige: 71 },
    { name: 'Mechanical Gods', shortName: 'MCG', prestige: 70 },
    { name: 'Berserkers', shortName: 'BRS', prestige: 68 },
    { name: 'Frenzy', shortName: 'FRZ', prestige: 67 },
    { name: 'Havoc', shortName: 'HVC', prestige: 65 },
  ],
};

export interface StarPlayerTemplate {
  name: string;
  age: number;
  clubShortName: string;
  regionId: RegionId;
  role: Role;
  stats: PlayerBaseStats;
  goldTraits: string[];
  godChamps: string[];
  blueTraits: string[];
  doubleOChamps: string[];
  singleOChamps: string[];
  redTraits: string[];
  crossChamps: string[];
}

/**
 * PDF記載の公式主要スター選手10名データ
 */
export const STAR_PLAYERS: StarPlayerTemplate[] = [
  {
    name: 'Soren',
    age: 23,
    clubShortName: 'IMP',
    regionId: 'VCL',
    role: 'MID',
    stats: { LAN: 965, MEC: 960, MOV: 975, TMF: 980, SUR: 992, MAC: 995 },
    goldTraits: ['帝国の支配者'],
    godChamps: ['chronos', 'seraphina'],
    blueTraits: ['大舞台○', '鉄壁の視界', 'スキル温存◎'],
    doubleOChamps: ['ignis', 'celeste'],
    singleOChamps: ['solvain', 'baldr'],
    redTraits: [],
    crossChamps: ['akalis', 'zenobia'],
  },
  {
    name: 'Zayne',
    age: 21,
    clubShortName: 'ACS',
    regionId: 'ASL',
    role: 'TOP',
    stats: { LAN: 994, MEC: 985, MOV: 910, TMF: 935, SUR: 870, MAC: 895 },
    goldTraits: ['破壊神の覇気'],
    godChamps: ['zephana', 'valerius'],
    blueTraits: ['1v1の鬼', 'タワー破壊王', '大舞台○'],
    doubleOChamps: ['zenobia', 'dragos'],
    singleOChamps: ['sylvas', 'ignis'],
    redTraits: ['前のめり'],
    crossChamps: ['galdran', 'baldr'],
  },
  {
    name: 'Ren',
    age: 20,
    clubShortName: 'SCL',
    regionId: 'ASL',
    role: 'MID',
    stats: { LAN: 972, MEC: 988, MOV: 968, TMF: 955, SUR: 930, MAC: 925 },
    goldTraits: ['神速の反応'],
    godChamps: ['akalis', 'sylvas'],
    blueTraits: ['ローム職人', '大舞台○', 'Jg連携◎'],
    doubleOChamps: ['zenobia', 'zairas'],
    singleOChamps: ['ignis', 'chronos'],
    redTraits: ['スロースターター'],
    crossChamps: ['seraphina', 'celeste'],
  },
  {
    name: 'Ace',
    age: 22,
    clubShortName: 'SLS',
    regionId: 'FPL',
    role: 'ADC',
    stats: { LAN: 955, MEC: 996, MOV: 905, TMF: 982, SUR: 945, MAC: 885 },
    goldTraits: ['弾幕の舞踏家'],
    godChamps: ['kairos', 'valkyrie'],
    blueTraits: ['ペンタキル製造機', '大舞台○', 'カイティング◎'],
    doubleOChamps: ['vayne_la', 'artemis'],
    singleOChamps: ['solvain'],
    redTraits: ['強気すぎ（限界突破狙い）'],
    crossChamps: ['astrea'],
  },
  {
    name: 'Oracles',
    age: 24,
    clubShortName: 'ELS',
    regionId: 'ECL',
    role: 'SUP',
    stats: { LAN: 890, MEC: 940, MOV: 975, TMF: 990, SUR: 955, MAC: 985 },
    goldTraits: ['集団戦の指揮官'],
    godChamps: ['rakanis', 'renata'],
    blueTraits: ['35分以降の魔術', '視界の支配者'],
    doubleOChamps: ['tarix', 'pykes'],
    singleOChamps: ['baldr'],
    redTraits: ['序盤の無理仕掛け'],
    crossChamps: ['luminaria'],
  },
  {
    name: 'Sora',
    age: 19,
    clubShortName: 'PTF',
    regionId: 'UPG',
    role: 'ADC',
    stats: { LAN: 982, MEC: 968, MOV: 935, TMF: 920, SUR: 860, MAC: 875 },
    goldTraits: ['序盤の破壊神'],
    godChamps: ['artemis', 'astrea'],
    blueTraits: ['2v2最強', 'スノーボール◎'],
    doubleOChamps: ['kairos', 'solvain'],
    singleOChamps: ['dravna'],
    redTraits: ['35分以降失速', '前のめり'],
    crossChamps: ['valkyrie'],
  },
  {
    name: 'Soren-N',
    age: 22,
    clubShortName: 'ARB',
    regionId: 'NEC',
    role: 'MID',
    stats: { LAN: 935, MEC: 950, MOV: 945, TMF: 940, SUR: 930, MAC: 940 },
    goldTraits: ['フィアレスの申し子'],
    godChamps: ['ignis'],
    blueTraits: ['広大なプール（全フレックス対応）', '奇策職人'],
    doubleOChamps: ['sylvas', 'baldr', 'zenobia'],
    singleOChamps: ['zairas'],
    redTraits: ['1v1の爆発力不足'],
    crossChamps: [],
  },
  {
    name: 'Spark',
    age: 18,
    clubShortName: 'HPN',
    regionId: 'HGL',
    role: 'JG',
    stats: { LAN: 880, MEC: 945, MOV: 935, TMF: 910, SUR: 895, MAC: 915 },
    goldTraits: ['奇跡のエンゲージ'],
    godChamps: ['fenrir'],
    blueTraits: ['ポテンシャル◎', 'スマイト職人', 'ジャイアントキリング'],
    doubleOChamps: ['nocturnis', 'lumina'],
    singleOChamps: ['ignis'],
    redTraits: ['フィアレス苦手'],
    crossChamps: ['aurelias', 'baldr'],
  },
  {
    name: 'Luxor',
    age: 25,
    clubShortName: 'FGE',
    regionId: 'FPL',
    role: 'MID',
    stats: { LAN: 940, MEC: 945, MOV: 955, TMF: 975, SUR: 960, MAC: 970 },
    goldTraits: ['不屈の司令塔'],
    godChamps: ['celeste'],
    blueTraits: ['ベテランの知略', '大舞台○'],
    doubleOChamps: ['chronos', 'seraphina'],
    singleOChamps: ['malefius'],
    redTraits: ['序盤のレーン受け身'],
    crossChamps: ['akalis'],
  },
  {
    name: 'Chronos',
    age: 26,
    clubShortName: 'KZL',
    regionId: 'KCL',
    role: 'MID',
    stats: { LAN: 875, MEC: 890, MOV: 940, TMF: 945, SUR: 950, MAC: 975 },
    goldTraits: ['老獪なる軍師'],
    godChamps: ['malefius'],
    blueTraits: ['バロンベイト職人', '視界掌握◎'],
    doubleOChamps: ['chronos', 'baldr'],
    singleOChamps: [],
    redTraits: ['フィジカル衰え'],
    crossChamps: ['zenobia', 'sylvas'],
  },
];
