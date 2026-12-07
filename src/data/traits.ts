import { Role } from '@/types/game';

export type TraitCategory = 'GOLD' | 'BLUE' | 'RED';

export const MAX_GOLD_TRAITS = 2;
export const MAX_BLUE_TRAITS = 5;

export interface TraitDefinition {
  id: string;
  name: string;
  category: TraitCategory;
  targetRoles?: Role[];
  timing: string;
  description: string;
}

/**
 * 金特（レジェンド・固有プレイスタイル／全16種）
 */
export const GOLD_TRAITS: TraitDefinition[] = [
  {
    id: 'gold_emperor',
    name: '帝国の支配者',
    category: 'GOLD',
    timing: 'Turn 2〜4（中盤オブジェクト戦）',
    description: 'チーム全体の MAC と TMF に +20。オブジェクト獲得率大幅UP。',
  },
  {
    id: 'gold_immortal_demon',
    name: '不死身の魔王',
    category: 'GOLD',
    targetRoles: ['MID', 'TOP'],
    timing: '全ターン常時（特に劣勢時）',
    description: '自身の全能力 +15。さらにチームが劣勢の時は +30 に倍増。',
  },
  {
    id: 'gold_lane_tyrant',
    name: 'レーンの暴君',
    category: 'GOLD',
    targetRoles: ['TOP', 'MID', 'ADC'],
    timing: 'Turn 1（0〜10分 レーン戦）',
    description: '対面との LAN 差を強制拡大。Turn 1勝利時のゴールドリードが1.5倍になる。',
  },
  {
    id: 'gold_gank_king',
    name: '神速のガンク王',
    category: 'GOLD',
    targetRoles: ['JG', 'SUP'],
    timing: 'Turn 1〜2（序盤〜中盤）',
    description: 'MOV 判定に +35。ファーストブラッド獲得率＆序盤スノーボール率激増。',
  },
  {
    id: 'gold_miracle_engage',
    name: '奇跡のエンゲージ',
    category: 'GOLD',
    targetRoles: ['TOP', 'JG', 'SUP'],
    timing: 'Turn 4〜6（終盤集団戦）',
    description: '劣勢時でも 45%の確率で神エンゲージ発動。集団戦スコアに +35 加算。',
  },
  {
    id: 'gold_absolute_carry',
    name: '絶対的キャリー',
    category: 'GOLD',
    targetRoles: ['ADC', 'MID'],
    timing: 'Turn 4〜6（レイトゲーム）',
    description: 'MEC と TMF に +25。Turn 4以降の集団戦ダメージ計算が跳ね上がる。',
  },
  {
    id: 'gold_split_god',
    name: 'スプリットの鬼神',
    category: 'GOLD',
    targetRoles: ['TOP', 'MID'],
    timing: 'Turn 3〜5（サイドレーン）',
    description: '構成が SPLIT 系の時、集団戦を回避してタワー・インヒビター破壊スコアを倍増。',
  },
  {
    id: 'gold_baron_steal',
    name: 'バロン・スティール神',
    category: 'GOLD',
    targetRoles: ['JG'],
    timing: 'Turn 3 / Turn 5（バロン・エルダー戦）',
    description: 'オブジェクト判定で負けていても、25%の確率で強奪成功しバフを奪い取る。',
  },
  {
    id: 'gold_iron_guardian',
    name: '鉄壁の守護神',
    category: 'GOLD',
    targetRoles: ['SUP', 'JG'],
    timing: 'Turn 3〜6（集団戦）',
    description: '味方キャリーの SUR に +25 を付与し、相手のダイブ構成を無力化。',
  },
  {
    id: 'gold_big_stage_demon',
    name: '大舞台の鬼',
    category: 'GOLD',
    timing: 'プレイオフ・国際大会・最終戦',
    description: 'BOシリーズ最終戦（Game 3/5/7）や国際大会で、自身の全能力 +25。',
  },
  {
    id: 'gold_fearless_prodigy',
    name: 'ハードフィアレスの申し子',
    category: 'GOLD',
    timing: 'BOシリーズの Game 3 以降',
    description: '封印チャンプが増えるほど集中力が増し、Game 3以降は全能力 +18。',
  },
  {
    id: 'gold_comeback_script',
    name: '逆転のシナリオ',
    category: 'GOLD',
    targetRoles: ['MID', 'JG', 'SUP'],
    timing: 'Turn 5〜6（エルダー・延長戦）',
    description: 'Turn 4終了時点で負けていても、Turn 5以降のチーム戦闘力に +25 の逆転バフ。',
  },
  {
    id: 'gold_1v1_king',
    name: '孤高の1v1王者',
    category: 'GOLD',
    targetRoles: ['TOP', 'MID'],
    timing: 'Turn 1〜2（序盤レーン）',
    description: '1対1の主導権を完全に掌握し、Turn 1〜2の LAN・MEC 判定に +25。',
  },
  {
    id: 'gold_clutch_god',
    name: '不屈のクラッチ神',
    category: 'GOLD',
    timing: 'BO最終戦・Turn 4以降劣勢時',
    description: 'BO最終戦や終盤劣勢時に極限の集中力を発揮し、自身の全能力 +22。',
  },
  {
    id: 'gold_draft_wizard',
    name: 'ドラフトの魔術師',
    category: 'GOLD',
    timing: 'ハードフィアレス Game 2以降',
    description: '広いチャンププールと構成理解で、ハードフィアレス Game 2以降に全能力 +20。',
  },
  {
    id: 'gold_iron_mental',
    name: '鉄のメンタル',
    category: 'GOLD',
    timing: '常時・劣勢時',
    description: '自身の試合中赤特ペナルティを無効化し、劣勢時の SUR・安定感に +22。',
  },
];

/**
 * 青特（強み・得意戦術・良性格／全23種）
 */
export const BLUE_TRAITS: TraitDefinition[] = [
  { id: 'blue_solo_kill', name: 'ソロキル職人', category: 'BLUE', timing: 'Turn 1', description: 'Turn 1の LAN・MEC 判定に +10。' },
  { id: 'blue_cs_machine', name: 'CSマシーン', category: 'BLUE', timing: 'Turn 1', description: 'レーン戦で負けてもゴールド差がつきにくい（失点軽減）。' },
  { id: 'blue_roam_master', name: 'ローム巧者', category: 'BLUE', timing: 'Turn 1〜2', description: 'Turn 1〜2の MOV 判定に +10。他レーンのスコアも底上げ。' },
  { id: 'blue_early_starter', name: '序盤の仕掛け人', category: 'BLUE', timing: 'Turn 1〜2', description: 'Earlyスパイク使用時、Turn 1〜2の全能力 +8。' },
  { id: 'blue_vision_wizard', name: '視界の魔術師', category: 'BLUE', timing: '常時', description: 'SUR と MAC に +10。相手の奇襲を無効化。' },
  { id: 'blue_objective_focus', name: 'オブジェクト意識', category: 'BLUE', timing: 'Turn 1〜4', description: 'ドラゴン・ヘラルド争奪戦の判定に +10。' },
  { id: 'blue_side_push', name: 'サイドプッシュ上手', category: 'BLUE', timing: 'Turn 3〜4', description: 'Turn 3〜4でのタワー破壊ゴールド獲得量アップ。' },
  { id: 'blue_smite_master', name: 'スマイト巧者', category: 'BLUE', targetRoles: ['JG'], timing: 'Turn 1〜5', description: 'Jg専用。バロン・ドラゴン接戦時の競り勝ち率 +15%。' },
  { id: 'blue_teamfight_demon', name: '集団戦の鬼', category: 'BLUE', timing: 'Turn 3〜6', description: 'Turn 3〜6の TMF 判定に +10。' },
  { id: 'blue_poke_master', name: 'ポーク職人', category: 'BLUE', timing: 'Turn 2〜5', description: 'POKE 構成時、オブジェクト前の削り合いでチームスコア +10。' },
  { id: 'blue_peel_master', name: 'ピール職人', category: 'BLUE', timing: 'Turn 3〜6', description: 'PROTECT 構成時、味方ADCの生存率と戦闘力を +10 底上げ。' },
  { id: 'blue_late_scaler', name: 'レイトスケーラー', category: 'BLUE', timing: 'Turn 4〜6', description: 'Lateスパイク使用時、Turn 4以降の全能力 +10。' },
  { id: 'blue_big_stage', name: '大舞台○', category: 'BLUE', timing: 'PO・国際大会', description: 'プレイオフ・国際大会で全能力 +10。' },
  { id: 'blue_mood_maker', name: 'ムードメーカー', category: 'BLUE', timing: '週次/連敗時', description: 'チーム全体のコンディション低下を防ぎ、士気を維持。' },
  { id: 'blue_hard_worker', name: '努力の天才', category: 'BLUE', timing: '平日コマンド', description: '平日練習コマンドでの基礎能力上昇量 +20%。' },
  { id: 'blue_versatile', name: '多芸多才', category: 'BLUE', timing: '常時', description: 'サブロール起用時の能力低下ペナルティを無効化。' },
  { id: 'blue_giant_killer', name: 'ジャイアントキラー', category: 'BLUE', timing: '格上戦', description: '格上（平均能力差30以上の相手）と戦う時、全能力 +12。' },
  { id: 'blue_stream_star', name: '配信スター', category: 'BLUE', timing: '平日/週次', description: '週次ファン人気上昇量 +20%、広報コマンド効率アップ。' },
  { id: 'blue_first_blood', name: 'ファーストブラッド職人', category: 'BLUE', timing: 'Turn 1', description: 'Turn 1の序盤攻防・ファーストブラッド判定に +10。' },
  { id: 'blue_endure_pro', name: '耐えのスペシャリスト', category: 'BLUE', timing: 'Turn 1〜3（劣勢時）', description: '劣勢時でも崩れにくく、Turn 1〜3の SUR と安定感に +12。' },
  { id: 'blue_clutch_player', name: 'クラッチプレイヤー', category: 'BLUE', timing: 'BO最終戦', description: 'BOシリーズの最終戦（Game 3/5/7）で MEC と集中力に +12。' },
  { id: 'blue_fearless_adapt', name: 'フィアレス適応○', category: 'BLUE', timing: 'ハードフィアレス Game 3以降', description: 'ハードフィアレス長期戦に強く、Game 3以降で全能力 +10。' },
  { id: 'blue_synergy_oil', name: '連携の潤滑油', category: 'BLUE', timing: 'Turn 3〜5', description: 'DIVE / PROTECT 構成時、集団戦の連携スコアに +10。' },
];

/**
 * 赤特（弱点・悪癖・メンタル課題／全12種）
 */
export const RED_TRAITS: TraitDefinition[] = [
  { id: 'red_choker', name: '大舞台×', category: 'RED', timing: 'PO・国際大会・昇格戦', description: 'プレッシャーに負け、重要な試合で全能力 -18。' },
  { id: 'red_glass_mental', name: 'ガラスのメンタル', category: 'RED', timing: 'Turn 3〜6（劣勢時）', description: 'Turn 1〜2で負けると一気に崩れ、Turn 3以降の全能力 -15。' },
  { id: 'red_overaggressive', name: '前のめり', category: 'RED', timing: 'Turn 3〜6', description: '30%の確率でキャッチ（孤立デス）し、チームスコア -15＆バロン献上リスク。' },
  { id: 'red_reckless_early', name: '序盤の無理仕掛け', category: 'RED', timing: 'Turn 1', description: 'ガンク刺さりすぎ・ダイブ失敗でファーストブラッド献上率UP（LAN -12）。' },
  { id: 'red_facecheck', name: '視界軽視', category: 'RED', timing: 'Turn 3〜5', description: 'SUR に -15。ブッシュ確認で捕まりオブジェクトを落とす。' },
  { id: 'red_slow_starter', name: 'スロースターター', category: 'RED', timing: 'Turn 1', description: '立ち上がりが遅く、Turn 1のみ全能力 -12。' },
  { id: 'red_no_stamina', name: 'ガス欠', category: 'RED', timing: 'Turn 5〜6', description: '集中力が切れ、Turn 5以降の MEC と SUR に -15。' },
  { id: 'red_soloq_habit', name: 'ソロQプレイヤー', category: 'RED', timing: 'Turn 3〜6', description: '味方と呼吸が合わず、TMF と MAC に -12。' },
  { id: 'red_narrow_pool', name: 'チャンププール狭小', category: 'RED', timing: 'Game 3以降', description: 'ハードフィアレスで得意チャンプが消えると焦り、Game 3以降全能力 -12。' },
  { id: 'red_lazy_practice', name: '練習嫌い', category: 'RED', timing: '平日コマンド', description: '練習コマンドでの能力成長効率 -25%。' },
  { id: 'red_slump_prone', name: 'スランプ体質', category: 'RED', timing: '疲労蓄積時', description: '疲労50以上でコンディションが「不調/スランプ」に落ちやすくなる。' },
  { id: 'red_troublemaker', name: '炎上体質', category: 'RED', timing: '週次進行時', description: '稀にSNS炎上イベントを起こし、クラブのファン人気度が -15〜-30 急落する。' },
];

export const LEGACY_PRESET_TRAITS: TraitDefinition[] = [
  { id: 'pre_iron_vision', name: '鉄壁の視界', category: 'GOLD', timing: '常時', description: '視界確保・ディープワード管理に優れ、奇襲被弾を抑えるスター選手固有特性。' },
  { id: 'pre_skill_save', name: 'スキル温存◎', category: 'BLUE', timing: '集団戦', description: '重要スキルを的確なタイミングまで温存し、集団戦の勝率を高める。' },
  { id: 'pre_destroyer_aura', name: '破壊神の覇気', category: 'GOLD', timing: 'レーン〜集団戦', description: '圧倒的なメカニクスと圧力で対面をねじ伏せるスター選手固有特性。' },
  { id: 'pre_1v1_demon', name: '1v1の鬼', category: 'BLUE', timing: 'Turn 1〜2', description: '1対1のダメージトレード・ソロキル能力に長ける。' },
  { id: 'pre_tower_king', name: 'タワー破壊王', category: 'BLUE', timing: '中盤以降', description: 'サイドプッシュやシージ時のタワー破壊効率が高い。' },
  { id: 'pre_god_reaction', name: '神速の反応', category: 'GOLD', timing: '常時', description: '極限の反応速度で相手の仕掛けを回避・カウンターするスター選手固有特性。' },
  { id: 'pre_roam_artisan', name: 'ローム職人', category: 'BLUE', timing: 'Turn 1〜2', description: '他レーンへの介入・合流判断が速い。' },
  { id: 'pre_jg_synergy', name: 'Jg連携◎', category: 'BLUE', timing: '序盤〜中盤', description: 'ジャングラーとの合わせ・オブジェクト連動が得意。' },
  { id: 'pre_barrage_dancer', name: '弾幕の舞踏家', category: 'GOLD', timing: '終盤集団戦', description: '集団戦で完璧なポジショニングから継続火力を叩き込むスター選手固有特性。' },
  { id: 'pre_pentakill', name: 'ペンタキル製造機', category: 'BLUE', timing: '終盤集団戦', description: 'キル回収からのスノーボール・連続キル性能が高い。' },
  { id: 'pre_kiting', name: 'カイティング◎', category: 'BLUE', timing: '集団戦', description: '引き撃ち精度が高く、ファイターの突撃を捌きやすい。' },
  { id: 'pre_overconfident', name: '強気すぎ（限界突破狙い）', category: 'RED', timing: '全ターン', description: '限界ギリギリの攻めを狙いすぎてキャッチされるリスクがある。' },
  { id: 'pre_tf_commander', name: '集団戦の指揮官', category: 'GOLD', timing: '中盤〜終盤', description: 'チーム全体の集団戦フォーカスと連携を統率するスター選手固有特性。' },
  { id: 'pre_35min_magic', name: '35分以降の魔術', category: 'BLUE', timing: 'Turn 6以降', description: '超終盤のレイトゲームで驚異的な勝負強さを発揮する。' },
  { id: 'pre_vision_ruler', name: '視界の支配者', category: 'GOLD', timing: '常時', description: 'マップ全体の視界主導権を掌握し、オブジェクト戦を有利に導く。' },
  { id: 'pre_early_destroyer', name: '序盤の破壊神', category: 'GOLD', timing: 'Turn 1〜2', description: '序盤から圧倒的なテンポで試合を破壊するスター選手固有特性。' },
  { id: 'pre_2v2_best', name: '2v2最強', category: 'BLUE', timing: 'Turn 1〜2', description: 'ボットレーンやミッドジャングル2v2の小規模戦に極めて強い。' },
  { id: 'pre_snowball', name: 'スノーボール◎', category: 'BLUE', timing: '有利時', description: '序盤にリードを奪った際、一気に試合を畳む展開力が高い。' },
  { id: 'pre_35min_falloff', name: '35分以降失速', category: 'RED', timing: 'Turn 6以降', description: '試合が長引くほど集中力や影響力が落ちやすい。' },
  { id: 'pre_fearless_child', name: 'フィアレスの申し子', category: 'GOLD', timing: 'Game 3以降', description: 'ハードフィアレスでチャンプが封印されても自在に適応する。' },
  { id: 'pre_wide_pool', name: '広大なプール（全フレックス対応）', category: 'BLUE', timing: 'ドラフト時', description: '幅広いチャンピオンを扱い、ドラフトの柔軟性を高める。' },
  { id: 'pre_cheese_artisan', name: '奇策職人', category: 'BLUE', timing: 'ドラフト/序盤', description: '意表を突くピックや序盤の奇襲で相手のプランを崩す。' },
  { id: 'pre_weak_1v1', name: '1v1の爆発力不足', category: 'RED', timing: 'Turn 1', description: '対面との純粋な1v1レーン戦で押し負けやすい。' },
  { id: 'pre_potential', name: 'ポテンシャル◎', category: 'BLUE', timing: '育成時', description: '高い伸びしろを秘めた有望株。' },
  { id: 'pre_smite_artisan', name: 'スマイト職人', category: 'BLUE', timing: 'オブジェクト戦', description: 'ドラゴン・バロン争奪戦のラストヒット精度が高い。' },
  { id: 'pre_giant_killing', name: 'ジャイアントキリング', category: 'BLUE', timing: '格上戦', description: '格上チーム相手に恐れず勝負を決めに行く大物食い気質。' },
  { id: 'pre_weak_fearless', name: 'フィアレス苦手', category: 'RED', timing: 'Game 3以降', description: '得意チャンプが封印される長期戦（ハードフィアレス）を苦手とする。' },
  { id: 'pre_unyielding_igl', name: '不屈の司令塔', category: 'GOLD', timing: '常時/劣勢時', description: 'どんな劣勢でも冷静なマクロ判断でチームを支える司令塔特性。' },
  { id: 'pre_veteran_wit', name: 'ベテランの知略', category: 'BLUE', timing: '中盤〜終盤', description: '豊富な経験に基づくマクロ・立ち回りの巧みさ。' },
  { id: 'pre_passive_lane', name: '序盤のレーン受け身', category: 'RED', timing: 'Turn 1', description: '序盤のレーン主導権を相手に渡しやすく、押し込まれがち。' },
  { id: 'pre_cunning_tactician', name: '老獪なる軍師', category: 'GOLD', timing: '中盤〜終盤', description: '試合全体を読み切る老獪なマクロ・駆け引きを持つスター特性。' },
  { id: 'pre_baron_bait', name: 'バロンベイト職人', category: 'BLUE', timing: 'Turn 5以降', description: 'バロン周辺の駆け引き・ベイトから有利な集団戦を作る。' },
  { id: 'pre_vision_control', name: '視界掌握◎', category: 'BLUE', timing: '常時', description: 'オブジェクト前の視界確保とデワードに優れる。' },
  { id: 'pre_physical_decline', name: 'フィジカル衰え', category: 'RED', timing: '終盤/長期戦', description: '年齢等による反応速度の低下で、長期戦の操作精度が落ちやすい。' },
];

export const ALL_TRAITS: TraitDefinition[] = [
  ...GOLD_TRAITS,
  ...BLUE_TRAITS,
  ...RED_TRAITS,
];

export const TRAIT_BY_NAME: Record<string, TraitDefinition> = Object.fromEntries(
  [...ALL_TRAITS, ...LEGACY_PRESET_TRAITS].map((t) => [t.name, t])
);

export const BLUE_TRAIT_NAMES = BLUE_TRAITS.map((t) => t.name);
export const RED_TRAIT_NAMES = RED_TRAITS.map((t) => t.name);
export const GOLD_TRAIT_NAMES = GOLD_TRAITS.map((t) => t.name);

/**
 * 青特 → 金特 進化（覚醒）マップ
 */
export const TRAIT_EVOLUTION_MAP: Record<string, string[]> = {
  ソロキル職人: ['レーンの暴君', '孤高の1v1王者'],
  ローム巧者: ['神速のガンク王'],
  集団戦の鬼: ['絶対的キャリー', '奇跡のエンゲージ'],
  スマイト巧者: ['バロン・スティール神'],
  '大舞台○': ['大舞台の鬼'],
  オブジェクト意識: ['帝国の支配者'],
  視界の魔術師: ['鉄壁の守護神'],
  サイドプッシュ上手: ['スプリットの鬼神'],
  レイトスケーラー: ['逆転のシナリオ'],
  努力の天才: ['不死身の魔王'],
  クラッチプレイヤー: ['不屈のクラッチ神'],
  'フィアレス適応○': ['ドラフトの魔術師'],
  耐えのスペシャリスト: ['鉄のメンタル'],
  ファーストブラッド職人: ['神速のガンク王', 'レーンの暴君'],
};
