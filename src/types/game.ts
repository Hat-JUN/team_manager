// ============================================================================
// 2027 LoL eSports クラブ経営＆ドラフトシミュレーション 型定義
// ============================================================================

export type Role = 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP';

export type Archetype = 'DIVE' | 'POKE' | 'PROTECT' | 'CONTROL' | 'SPLIT';

export type PowerSpike = 'EARLY' | 'EARLY_MID' | 'MID' | 'MID_LATE' | 'LATE';

export type ChampionMasteryRank =
  | 'GOD'      // 【神域】 +25
  | 'DOUBLE_O' // 【◎】   +15
  | 'SINGLE_O' // 【○】   +7
  | 'NONE'     // 【無印】  0
  | 'CROSS';   // 【×】   -20

export interface Champion {
  id: string;
  name: string;
  roles: Role[];
  isFlex: boolean;
  archetype: Archetype;
  spike: PowerSpike;
  description: string;
  /** 1対1ハードカウンター：有利な相手チャンピオンID (LAN/MEC +18) */
  advantageAgainstId: string;
  /** 1対1ハードカウンター：天敵となる相手チャンピオンID (LAN/MEC -18) */
  disadvantageAgainstId: string;
}

// ============================================================================
// 選手・ステータス・特殊能力
// ============================================================================

export type PotentialRank = 'S' | 'A' | 'B' | 'C';

export type PlayerCondition =
  | 'GREAT'   // 絶好調
  | 'GOOD'    // 好調
  | 'NORMAL'  // 普通
  | 'BAD'     // 不調
  | 'SLUMP';  // 体調不良・スランプ

export interface PlayerBaseStats {
  /** レーン戦 (1-999) */
  LAN: number;
  /** メカニクス (1-999) */
  MEC: number;
  /** マップ移動・ガンク (1-999) */
  MOV: number;
  /** 集団戦 (1-999) */
  TMF: number;
  /** 生存・視界 (1-999) */
  SUR: number;
  /** マクロ・コール (1-999) */
  MAC: number;
}

export interface PlayerTraits {
  /** 金特（固有の超特殊能力名） */
  goldTraits: string[];
  /** 青特（プラス特性名） */
  blueTraits: string[];
  /** 赤特（マイナス特性名） */
  redTraits: string[];
}

export interface ChampionMasteryEntry {
  championId: string;
  rank: ChampionMasteryRank;
  /** 次のランクへの熟練度進捗 (0-100) */
  progress: number;
}

export interface Player {
  id: string;
  name: string;
  age: number;
  nationalityRegionId: RegionId;
  primaryRole: Role;
  subRoles: Role[];
  potential: PotentialRank;
  stats: PlayerBaseStats;
  /** 能力値ごとの内部小数端数（非表示・次回上昇へ繰り越し） */
  statProgress?: Partial<PlayerBaseStats>;
  /** 能力別の個別上限（ポテンシャル基準＋選手タイプによる凸凹） */
  statCaps?: PlayerBaseStats;
  /** 総合値（6能力平均） */
  overall: number;
  traits: PlayerTraits;
  /** チャンピオン熟練度マップ (championId -> entry) */
  masteries: Record<string, ChampionMasteryEntry>;
  /** 契約関連 */
  clubId: string | null;
  salaryPerYear: number;
  contractYearsLeft: number;
  /** 18歳以下から2年以上在籍で獲得する生え抜き特典 */
  joinedAge: number;
  yearsAtClub: number;
  isFranchisePlayer: boolean;
  /** 外国人枠適応ペナルティ残り週数 (0なら適応済み) */
  importPenaltyWeeks: number;
  /** コンディション・疲労 */
  fatigue: number; // 0-100
  condition: PlayerCondition;
  /** スカウト情報開示状態 (trueなら正確な能力・ポテンシャル・隠れ赤特が判明) */
  isScouted: boolean;
  /** 精密査定レポート等でポテンシャル・各能力上限が完全開示済みか */
  isCapRevealed?: boolean;
  /** 限界突破の極意の使用回数（最大2回） */
  limitBreaksUsed?: number;
  /** 引退表明フラグ */
  retiringThisYear: boolean;
  /** スター選手 / 注目選手フラグ */
  isStarPlayer?: boolean;
}

// ============================================================================
// スタッフシステム（全5役職・最大合計14枠）
// ============================================================================

export type StaffRole =
  | 'ASSISTANT_COACH'  // 最大3枠 (戦術分析ラボ Lv.2/5/8)
  | 'POSITION_COACH'   // 最大5枠 (練習ルーム Lv.1初期1枠 + Lv.2/4/6/8)
  | 'DATA_ANALYST'     // 最大3枠 (戦術分析ラボ Lv.3/6/8)
  | 'TRAINER'          // 最大2枠 (メディカル＆ケア室 Lv.2/6)
  | 'PR_INTERPRETER';  // 最大1枠 (スカウトネットワーク Lv.2)

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  /** ポジションコーチの場合の担当ロール */
  assignedLane?: Role;
  skillLevel: number; // 1-5
  salaryPerYear: number;
  specialtyDescription: string;
  /** 引退選手から転身した場合の伝授可能特能 */
  teachableTrait?: string;
}

// ============================================================================
// クラブ経営・施設・スポンサー
// ============================================================================

export type FacilityType =
  | 'PRACTICE_ROOM'     // 練習ルーム
  | 'TACTICAL_LAB'      // 戦術分析ラボ
  | 'MEDICAL_CARE'      // メディカル＆ケア室
  | 'MENTAL_TRAINING'   // メンタルトレーニング室
  | 'ACADEMY_WING'      // アカデミー棟
  | 'SCOUT_NETWORK'     // スカウトネットワーク
  | 'MEDIA_STUDIO';     // 配信・広報スタジオ

export type FacilityLevels = Record<FacilityType, number>; // 各1〜8

export type SponsorType = 'PR_COOP' | 'PERFORMANCE' | 'YOUTH_SUPPORT' | 'POPULARITY' | 'PATRON';

export type SponsorRank = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';

export interface SponsorContract {
  id: string;
  name: string;
  type: SponsorType;
  rank?: SponsorRank;
  /** 契約金（一括） */
  signingBonus: number;
  /** 毎週の継続支援金 */
  weeklyIncome?: number;
  /** 目標達成報酬 */
  successReward: number;
  /** 広報協力型：必要PRコマンド回数 */
  requiredPrCommands?: number;
  completedPrCommands?: number;
  /** 若手育成支援型：必要個人特訓回数 */
  requiredYouthDrills?: number;
  completedYouthDrills?: number;
  /** 人気連動型：必要ファン人気度 */
  minPopularity?: number;
  /** 成績連動型：達成条件キー */
  targetCondition?: 'PROMOTION' | 'PLAYOFF' | 'INTERNATIONAL' | 'WORLDS_TOP8';
  targetLabel: string;
  expiresWeek: number;
  isResolved: boolean;
}

export type ClubTier = 1 | 2 | 3;

export interface Club {
  id: string;
  name: string;
  shortName: string;
  regionId: RegionId;
  tier: ClubTier;
  isPlayerControlled: boolean;
  /** 2部所属の1部アカデミーチームか（昇格不可） */
  isAcademyTeam: boolean;
  parentClubId?: string;
  /** 経営リソース */
  funds: number; // Cr
  fanPopularity: number; // 0-999
  facilities: FacilityLevels;
  /** ロスター（ID配列） */
  starterIds: Record<Role, string>;
  subIds: string[];
  staffIds: string[];
  sponsors: SponsorContract[];
  /** シーズン成績 */
  championshipPoints: number;
  splitWins: number;
  splitLosses: number;
  splitGameDiff: number;
  /** クラブ総合力目安 (AIクラブ簡易参照用) */
  clubPrestige: number; // 1-100
  /** 戦術スタイル練度 (0-100) */
  tacticalMastery?: Partial<Record<Archetype, number>>;
  /** スクリムによる次戦チーム連携バフ */
  nextMatchScrimBuff?: number;
  /** 格上スクリムのクールダウン残ターン */
  upperScrimCooldown?: number;
  /** U-20 アカデミーロスター（Tier 1 必須・20歳以下限定） */
  academyRosterIds?: Partial<Record<Role, string>>;
  academyWins?: number;
  academyLosses?: number;
}

// ============================================================================
// リージョン・シーズン・大会スケジュール
// ============================================================================

export type RegionId =
  // 6大メジャーリージョン
  | 'VCL' | 'ASL' | 'FPL' | 'ECL' | 'UPG' | 'NEC'
  // 6マイナーリージョン
  | 'HGL' | 'KCL' | 'SBL' | 'ZPL' | 'MBL' | 'RPL';

export type RegionCategory = 'MAJOR' | 'MINOR';

export type LeagueFormatType =
  | 'BO3_DOUBLE_RR'
  | 'BO3_2GROUP_SINGLE_RR'
  | 'BO3_2GROUP_DOUBLE_RR'
  | 'BO3_2STAGE_UPPER_LOWER'
  | 'BO1_DOUBLE_RR'
  | 'BO1_TRIPLE_RR'
  | 'BO1_SINGLE_RR'
  | 'BO3_2DIV_INTERLEAGUE'
  | 'BO3_SINGLE_RR'
  | 'BO3_GSL'
  | 'BO3_SWISS'
  | 'BO3_TRIPLE_RR';

export interface RegionConfig {
  id: RegionId;
  name: string;
  fullName: string;
  category: RegionCategory;
  tier1Count: number;
  tier2Count: number;
  isAlwaysHardFearless: boolean;
  nationsUnionId: string;
  description: string;
  splitFormats: {
    split1: LeagueFormatType;
    split2: LeagueFormatType;
    split3: LeagueFormatType;
  };
}

export type SeasonPhase =
  | 'OFFSEASON'          // オフシーズン（Tier1: 3T / Tier2・3: 5T）
  | 'KICKOFF'            // 国内キックオフ（Tier1 全地域DE）
  | 'BLOCK_CUP'          // 4地域ブロック国際大会（メジャー2×3＋マイナー2×2）
  | 'SPLIT_1'            // Split 1（Winter）
  | 'SPRING_CLASH'       // 春国際大会『Spring Clash』
  | 'SPLIT_2'            // Split 2（Spring）
  | 'MSI'                // 夏国際大会『MSI』
  | 'SPLIT_3'            // Split 3（Summer）
  | 'PROMOTION'          // シーズンファイナル＆全地域プロモーション（昇降格戦）
  | 'NATIONS_FESTIVAL'   // 旧Nations Festival（互換用）
  | 'WORLDS'             // World Championship
  | 'AWARDS_SETTLEMENT'; // 年度末表彰・財務決算

export type SeriesFormat = 'Bo1' | 'Bo3' | 'Bo5' | 'Bo7';

export interface ScheduledMatch {
  id: string;
  week: number;
  competitionName: string;
  homeClubId: string;
  awayClubId: string;
  format: SeriesFormat;
  isHardFearless: boolean;
  isBlindPickGame7?: boolean;
  isCompleted: boolean;
  winnerClubId?: string;
  homeScore?: number;
  awayScore?: number;
}

// ============================================================================
// 平日コマンド・試合エンジン・ドラフト
// ============================================================================

export type WeekdayCommandType =
  | 'TEAM_SCRIM'       // チームスクリム (TMF/MAC上昇 + 次戦連携バフ)
  | 'UPPER_SCRIM'      // 格上スクリム (練習ルームLv.4〜 & 格上存在時 & クールダウンあり)
  | 'INDIVIDUAL_DRILL' // 個人特訓 (指定1名の LAN/MEC/MOV 集中強化)
  | 'CHAMPION_GRIND'   // チャンピオン特訓 (指定1名の熟練度UP)
  | 'TACTICAL_STYLE'   // 戦術スタイル特訓 (5戦術の練度UP + 対応能力微増)
  | 'MENTAL_CARE'      // 休養＆メンタルケア (疲労回復 & 赤特消去)
  | 'STREAM_PR';       // 配信・ファン交流 (人気UP & PRノルマ消化)

export interface DraftSelection {
  blueBans: string[];
  redBans: string[];
  bluePicks: Partial<Record<Role, string>>;
  redPicks: Partial<Record<Role, string>>;
  fearlessLockedIds: string[];
}

export interface MatchTurnLog {
  turn: number;
  minuteLabel: string;
  title: string;
  blueScore: number;
  redScore: number;
  goldDiff: number; // +ならBlue有利, -ならRed有利
  events: string[];
  objectives: {
    blueDragons: number;
    redDragons: number;
    heraldWinner?: 'BLUE' | 'RED';
    baronWinner?: 'BLUE' | 'RED';
    soulWinner?: 'BLUE' | 'RED';
    elderWinner?: 'BLUE' | 'RED';
  };
}

export interface SingleGameResult {
  gameNumber: number;
  winnerSide: 'BLUE' | 'RED';
  isEarlyWin: boolean;
  isOvertime: boolean;
  durationMinutes: number;
  turns: MatchTurnLog[];
  bluePicks: Record<Role, string>;
  redPicks: Record<Role, string>;
}

export type MetaTier = 'S' | 'A' | 'B' | 'C' | 'D';

export interface PatchMeta {
  version: string;
  label: string;
  favoredArchetype: Archetype;
  tiers: Record<string, MetaTier>;
  buffedChampionIds: string[]; // S/A
  nerfedChampionIds: string[]; // C/D
}

export interface TournamentRecord {
  id: string;
  year: number;
  name: string;
  championClubId: string;
  championName: string;
  runnerUpName: string;
  top8ClubIds: string[];
  playerResultLabel?: string;
}

export interface InternationalBonuses {
  msiExemptMajorRegions: RegionId[];
  msiExemptMinorRegions: RegionId[];
  worldsExtraMajorRegions: RegionId[];
  worldsExtraMinorRegions: RegionId[];
}

export interface InternationalStandingEntry {
  clubId: string;
  group: string;
  wins: number;
  losses: number;
  status: 'PLAYING' | 'QUALIFIED' | 'ELIMINATED';
}

export interface ActiveInternationalTournament {
  name: 'Spring Clash' | 'MSI' | 'World Championship' | 'Tier 2 Cup' | 'Nations Festival' | 'Regional Cup';
  step: 1 | 2 | 3 | 4;
  stepLabel: string;
  isHardFearless: boolean;
  standings: InternationalStandingEntry[];
}

export type GameEventCategory =
  | 'PLAYER'
  | 'FINANCE'
  | 'TROUBLE'
  | 'POACH'
  | 'INTERNATIONAL'
  | 'OFFSEASON';

export interface GameEventChoice {
  id: string;
  label: string;
  effectSummary: string;
  costFunds?: number;
  tone?: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
}

export interface PendingGameEvent {
  id: string;
  templateId: string;
  title: string;
  description: string;
  category: GameEventCategory;
  targetPlayerId?: string;
  poachClubId?: string;
  poachOfferFunds?: number;
  choices: GameEventChoice[];
}

// ============================================================================
// ゲーム全体状態 (セーブデータルート)
// ============================================================================

export type ItemId =
  | 'PRECISION_REPORT'
  | 'RECOVERY_KIT'
  | 'MENTAL_MANUAL'
  | 'BLUE_TRAIT_BOOK'
  | 'GOLD_AWAKEN_SCROLL'
  | 'MASTERY_BOOST_BOOK'
  | 'LIMIT_BREAK_BOOK';

export type ExpeditionHotelTier = 'ECONOMY' | 'BUSINESS' | 'CHARTER';
export type ExpeditionBootcampTier = 'CAFE' | 'GAMING_HOUSE' | 'PRO_BOOTCAMP';

export interface ExpeditionState {
  tournamentName: string;
  hostRegionId: RegionId;
  distanceTier: 'HOME' | 'NEAR' | 'LONG_HAUL';
  isTier2Scale?: boolean;
  hotelTier?: ExpeditionHotelTier;
  bootcampTier?: ExpeditionBootcampTier;
  isConfigured: boolean;
}

export interface GameState {
  version: string;
  year: number;
  /** 互換用: 現在のフェーズ内ターン番号 (1〜) */
  currentWeek: number;
  /** フェーズ内の最大ターン数 (オフシーズン=5, 国際大会不参加=5, 試合フェーズは可変) */
  phaseMaxTurns?: number;
  /** 年間の通算経過ターン数 */
  totalTurns?: number;
  currentPhase: SeasonPhase;
  commandsRemainingThisWeek: number; // 試合あり=1, オフ/不参加=2
  /** 年間の特別指導（青特付与）使用回数（年2回まで） */
  traitCoachingsUsedThisYear?: number;
  /** 所持アイテム一覧 */
  inventory?: Partial<Record<ItemId, number>>;
  /** 年間のショップ購入回数 */
  shopPurchasesThisYear?: Partial<Record<ItemId, number>>;
  playerClubId: string;
  playerRegionId: RegionId;
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  staff: Record<string, StaffMember>;
  freeAgentIds: string[];
  scoutPoolIds: string[];
  availableStaffIds: string[];
  availableSponsorOffers?: SponsorContract[];
  currentPatch?: PatchMeta;
  internationalBonuses?: InternationalBonuses;
  activeInternational?: ActiveInternationalTournament | null;
  /** 国内キックオフ上位クラブID（4地域ブロック杯選出用） */
  kickoffTopClubsByRegion?: Partial<Record<RegionId, string[]>>;
  /** 国際大会遠征設定 */
  expedition?: ExpeditionState | null;
  pendingEvent?: PendingGameEvent | null;
  schedule: ScheduledMatch[];
  tournamentHistory?: TournamentRecord[];
  /** 年間ログ・ニュース */
  newsLog: { week: number; year: number; message: string; type: 'INFO' | 'MATCH' | 'FINANCE' | 'AWARD' }[];
  isGameOver: boolean;
}
