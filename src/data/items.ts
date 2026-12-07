import { ItemId } from '@/types/game';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  icon: string;
  description: string;
  shopPrice?: number;
  annualLimit?: number;
  isRareReward?: boolean;
}

export const ITEMS: ItemDefinition[] = [
  {
    id: 'PRECISION_REPORT',
    name: '精密査定レポート',
    icon: '🔍',
    description: '選手1人の正確なポテンシャル（S/A/B/C）と全6能力の上限値を完全開示する。',
    shopPrice: 12000,
    annualLimit: 2,
  },
  {
    id: 'RECOVERY_KIT',
    name: 'リカバリーキット',
    icon: '⚡',
    description: '選手1人の疲労を全回復（0%）にし、コンディションを「好調」にする（コマンド消費なし）。',
    shopPrice: 6000,
    annualLimit: 4,
  },
  {
    id: 'MENTAL_MANUAL',
    name: 'メンタル克服マニュアル',
    icon: '🧠',
    description: '選手1人が持つ赤特を1つ確実に消去する。',
    shopPrice: 18000,
    annualLimit: 2,
  },
  {
    id: 'BLUE_TRAIT_BOOK',
    name: '青特教本',
    icon: '📘',
    description: '選手1人にロール適合の青特を1つ習得させる（シーズン中でも使用可・上限5個まで）。',
    shopPrice: 20000,
    annualLimit: 2,
  },
  {
    id: 'MASTERY_BOOST_BOOK',
    name: '熟練度ブースト書',
    icon: '🎮',
    description: '選手1人の指定チャンピオン熟練度を即座に1ランクUPさせる（○→◎→神）。',
    shopPrice: 8000,
    annualLimit: 3,
  },
  {
    id: 'GOLD_AWAKEN_SCROLL',
    name: '覚醒の秘伝書',
    icon: '👑',
    description: '対応青特を持つ選手の金特覚醒を費用ゼロ＆OVR制限緩和（700〜）で即実行する希少アイテム。',
    isRareReward: true,
  },
  {
    id: 'LIMIT_BREAK_BOOK',
    name: '限界突破の極意',
    icon: '🚀',
    description: '選手1人の全6能力上限を +15 底上げする（1選手につき最大2回まで）。',
    isRareReward: true,
  },
];

export const ITEM_BY_ID: Record<ItemId, ItemDefinition> = Object.fromEntries(
  ITEMS.map((item) => [item.id, item])
) as Record<ItemId, ItemDefinition>;
