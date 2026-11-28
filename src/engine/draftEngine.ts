import {
  CHAMPIONS,
  CHAMPION_MAP,
  compareArchetypeMatchup,
  getDominantArchetype,
} from '@/data/champions';
import {
  Archetype,
  Champion,
  ChampionMasteryRank,
  PatchMeta,
  Player,
  Role,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export const MASTERY_BONUS_MAP: Record<ChampionMasteryRank, number> = {
  GOD: 25,
  DOUBLE_O: 15,
  SINGLE_O: 7,
  NONE: 0,
  CROSS: -20,
};

export interface DraftEvaluation {
  blueMasteryBonus: Record<Role, number>;
  redMasteryBonus: Record<Role, number>;
  blueCounterBonus: Record<Role, number>;
  redCounterBonus: Record<Role, number>;
  blueArchetype: Archetype | null;
  redArchetype: Archetype | null;
  blueSynergyBonus: number; // TMF/MAC (+8 or +14)
  redSynergyBonus: number;
  blueMatchupBonus: number; // 5すくみ有利で集団戦 +10
  redMatchupBonus: number;
  summaryLogs: string[];
}

/**
 * ドラフト完了後の各種補正値（熟練度・1v1カウンター・構成シナジー・5すくみ）を一括算出
 */
export function evaluateDraftModifiers(
  bluePicks: Record<Role, string>,
  redPicks: Record<Role, string>,
  blueRoster: Record<Role, Player>,
  redRoster: Record<Role, Player>
): DraftEvaluation {
  const blueMasteryBonus = {} as Record<Role, number>;
  const redMasteryBonus = {} as Record<Role, number>;
  const blueCounterBonus = {} as Record<Role, number>;
  const redCounterBonus = {} as Record<Role, number>;
  const summaryLogs: string[] = [];

  for (const role of ROLES) {
    const bChampId = bluePicks[role];
    const rChampId = redPicks[role];
    const bPlayer = blueRoster[role];
    const rPlayer = redRoster[role];

    const bRank: ChampionMasteryRank = bPlayer.masteries[bChampId]?.rank ?? 'NONE';
    const rRank: ChampionMasteryRank = rPlayer.masteries[rChampId]?.rank ?? 'NONE';

    blueMasteryBonus[role] = MASTERY_BONUS_MAP[bRank];
    redMasteryBonus[role] = MASTERY_BONUS_MAP[rRank];

    const bChamp = CHAMPION_MAP[bChampId];
    const rChamp = CHAMPION_MAP[rChampId];

    let bCounter = 0;
    let rCounter = 0;

    if (bChamp && rChamp) {
      if (bChamp.advantageAgainstId === rChamp.id || rChamp.disadvantageAgainstId === bChamp.id) {
        bCounter += 18;
        rCounter -= 18;
        summaryLogs.push(
          `[${role}] ${bChamp.name} が ${rChamp.name} に対し1v1ハードカウンター成立 (LAN/MEC ±18)`
        );
      } else if (
        rChamp.advantageAgainstId === bChamp.id ||
        bChamp.disadvantageAgainstId === rChamp.id
      ) {
        rCounter += 18;
        bCounter -= 18;
        summaryLogs.push(
          `[${role}] ${rChamp.name} が ${bChamp.name} に対し1v1ハードカウンター成立 (LAN/MEC ±18)`
        );
      }
    }

    blueCounterBonus[role] = bCounter;
    redCounterBonus[role] = rCounter;
  }

  const blueChampIds = ROLES.map((r) => bluePicks[r]);
  const redChampIds = ROLES.map((r) => redPicks[r]);

  const blueDom = getDominantArchetype(blueChampIds);
  const redDom = getDominantArchetype(redChampIds);

  const blueSynergyBonus = blueDom.count >= 4 ? 14 : blueDom.count >= 3 ? 8 : 0;
  const redSynergyBonus = redDom.count >= 4 ? 14 : redDom.count >= 3 ? 8 : 0;

  let blueMatchupBonus = 0;
  let redMatchupBonus = 0;

  if (blueDom.archetype && redDom.archetype) {
    const cmp = compareArchetypeMatchup(blueDom.archetype, redDom.archetype);
    if (cmp === 1) {
      blueMatchupBonus = 7;
      summaryLogs.push(
        `構成相性: Blueの ${blueDom.archetype} 構成が Redの ${redDom.archetype} 構成に5すくみ有利 (集団戦 +7)`
      );
    } else if (cmp === -1) {
      redMatchupBonus = 7;
      summaryLogs.push(
        `構成相性: Redの ${redDom.archetype} 構成が Blueの ${blueDom.archetype} 構成に5すくみ有利 (集団戦 +7)`
      );
    }
  }

  return {
    blueMasteryBonus,
    redMasteryBonus,
    blueCounterBonus,
    redCounterBonus,
    blueArchetype: blueDom.archetype,
    redArchetype: redDom.archetype,
    blueSynergyBonus,
    redSynergyBonus,
    blueMatchupBonus,
    redMatchupBonus,
    summaryLogs,
  };
}

export const META_TIER_BONUS: Record<'S' | 'A' | 'B' | 'C' | 'D', number> = {
  S: 16,
  A: 7,
  B: 0,
  C: -7,
  D: -16,
};

/**
 * AIドラフト用のチャンピオン評価スコア算出
 */
export function scoreChampionForAI(
  champ: Champion,
  role: Role,
  player: Player,
  allyPicks: Champion[],
  enemyPicks: Champion[],
  preferredArchetype?: Archetype,
  patch?: PatchMeta
): number {
  let score = 50;

  // 0. パッチメタ補正 (S:+16 / A:+7 / B:0 / C:-7 / D:-16)
  if (patch?.tiers) {
    const tier = patch.tiers[champ.id] ?? 'B';
    score += META_TIER_BONUS[tier] * 1.6;
    if (champ.archetype === patch.favoredArchetype) score += 8;
  } else if (patch) {
    if (patch.buffedChampionIds.includes(champ.id)) score += 22;
    if (patch.nerfedChampionIds.includes(champ.id)) score -= 18;
  }

  // 1. 熟練度
  const rank = player.masteries[champ.id]?.rank ?? 'NONE';
  score += MASTERY_BONUS_MAP[rank] * 1.6;

  // 2. 構成シナジー（同アーキタイプ寄せ）
  const sameArchCount = allyPicks.filter((c) => c.archetype === champ.archetype).length;
  score += sameArchCount * 14;
  if (preferredArchetype && champ.archetype === preferredArchetype) {
    score += 18;
  }

  // 3. 敵ピックへの1v1カウンター & 5すくみ相性
  for (const enemy of enemyPicks) {
    if (champ.advantageAgainstId === enemy.id) score += 30;
    if (champ.disadvantageAgainstId === enemy.id) score -= 28;
    if (enemy.roles.includes(role)) {
      const cmp = compareArchetypeMatchup(champ.archetype, enemy.archetype);
      score += cmp * 14;
    }
  }

  // 4. フレックス優遇（序盤の柔軟性）
  if (champ.isFlex && allyPicks.length < 3) {
    score += 6;
  }

  // 微小なランダム性で多様性を確保（高精度化）
  score += Math.random() * 4;
  return score;
}

/**
 * オートドラフト（またはAIチーム）のBAN/PICK一括実行
 * 10BAN + 両チーム5ピックを生成する
 */
export function runAutoDraft(params: {
  blueRoster: Record<Role, Player>;
  redRoster: Record<Role, Player>;
  fearlessLockedIds: string[];
  isBlindPickGame7?: boolean;
  bluePreferredArchetype?: Archetype;
  redPreferredArchetype?: Archetype;
  currentPatch?: PatchMeta;
}): {
  blueBans: string[];
  redBans: string[];
  bluePicks: Record<Role, string>;
  redPicks: Record<Role, string>;
} {
  const {
    blueRoster,
    redRoster,
    fearlessLockedIds,
    isBlindPickGame7 = false,
    bluePreferredArchetype,
    redPreferredArchetype,
    currentPatch,
  } = params;

  const lockedSet = new Set(fearlessLockedIds);

  // Game 7 ブラインドピック：全封印＆BAN解除、両チーム同時に最良（神域優先）をロック（ミラーマッチ解禁）
  if (isBlindPickGame7) {
    const pickBestForRoster = (roster: Record<Role, Player>, pref?: Archetype) => {
      const picks = {} as Record<Role, string>;
      const used = new Set<string>();
      const pickedChamps: Champion[] = [];
      for (const role of ROLES) {
        const candidates = CHAMPIONS.filter(
          (c) => c.roles.includes(role) && !used.has(c.id)
        );
        candidates.sort(
          (a, b) =>
            scoreChampionForAI(b, role, roster[role], pickedChamps, [], pref, currentPatch) -
            scoreChampionForAI(a, role, roster[role], pickedChamps, [], pref, currentPatch)
        );
        const chosen = candidates[0] ?? CHAMPIONS[0];
        picks[role] = chosen.id;
        used.add(chosen.id);
        pickedChamps.push(chosen);
      }
      return picks;
    };

    return {
      blueBans: [],
      redBans: [],
      bluePicks: pickBestForRoster(blueRoster, bluePreferredArchetype),
      redPicks: pickBestForRoster(redRoster, redPreferredArchetype),
    };
  }

  // 通常 / ハードフィアレスドラフト
  const unavailable = new Set<string>(lockedSet);

  // 1. BANフェーズ (各5BAN: 相手選手の【神域】・【◎】およびパッチMETAチャンプを優先BAN)
  const pickBans = (targetRoster: Record<Role, Player>, count: number): string[] => {
    const targets: { id: string; priority: number }[] = [];
    for (const role of ROLES) {
      const p = targetRoster[role];
      const strongCount = Object.values(p.masteries).filter(
        (m) => m.rank === 'GOD' || m.rank === 'DOUBLE_O'
      ).length;
      const pinchBonus = strongCount <= 2 ? 30 : 0;
      for (const [cid, entry] of Object.entries(p.masteries)) {
        if (unavailable.has(cid)) continue;
        let prio =
          entry.rank === 'GOD' ? 100 + pinchBonus : entry.rank === 'DOUBLE_O' ? 55 + pinchBonus : entry.rank === 'SINGLE_O' ? 20 : 0;
        if (currentPatch?.buffedChampionIds.includes(cid)) prio += 35;
        if (prio > 0) targets.push({ id: cid, priority: prio + Math.random() * 8 });
      }
    }
    if (currentPatch?.tiers) {
      for (const c of CHAMPIONS) {
        if (!unavailable.has(c.id)) {
          const tier = currentPatch.tiers[c.id] ?? 'B';
          if (tier === 'S') targets.push({ id: c.id, priority: 80 + Math.random() * 15 });
          else if (tier === 'A') targets.push({ id: c.id, priority: 40 + Math.random() * 12 });
        }
      }
    } else if (currentPatch) {
      for (const cid of currentPatch.buffedChampionIds) {
        if (!unavailable.has(cid)) {
          targets.push({ id: cid, priority: 45 + Math.random() * 15 });
        }
      }
    }
    targets.sort((a, b) => b.priority - a.priority);
    const bans: string[] = [];
    for (const t of targets) {
      if (bans.length >= count) break;
      if (!unavailable.has(t.id)) {
        unavailable.add(t.id);
        bans.push(t.id);
      }
    }
    // 足りない場合はランダム補完
    for (const c of CHAMPIONS) {
      if (bans.length >= count) break;
      if (!unavailable.has(c.id)) {
        unavailable.add(c.id);
        bans.push(c.id);
      }
    }
    return bans;
  };

  const blueBans = pickBans(redRoster, 5);
  const redBans = pickBans(blueRoster, 5);

  // 2. 交互ピックフェーズ (Blue 1 -> Red 1,2 -> Blue 2,3 -> Red 3,4 -> Blue 4,5 -> Red 5)
  const bluePicks = {} as Record<Role, string>;
  const redPicks = {} as Record<Role, string>;
  const bluePickedChamps: Champion[] = [];
  const redPickedChamps: Champion[] = [];

  const pickOrder: { side: 'BLUE' | 'RED'; role: Role }[] = [
    { side: 'BLUE', role: 'JG' },
    { side: 'RED', role: 'TOP' },
    { side: 'RED', role: 'JG' },
    { side: 'BLUE', role: 'MID' },
    { side: 'BLUE', role: 'ADC' },
    { side: 'RED', role: 'MID' },
    { side: 'RED', role: 'ADC' },
    { side: 'BLUE', role: 'SUP' },
    { side: 'BLUE', role: 'TOP' },
    { side: 'RED', role: 'SUP' },
  ];

  for (const step of pickOrder) {
    const isBlue = step.side === 'BLUE';
    const roster = isBlue ? blueRoster : redRoster;
    const allyChamps = isBlue ? bluePickedChamps : redPickedChamps;
    const enemyChamps = isBlue ? redPickedChamps : bluePickedChamps;
    const pref = isBlue ? bluePreferredArchetype : redPreferredArchetype;

    const candidates = CHAMPIONS.filter(
      (c) => c.roles.includes(step.role) && !unavailable.has(c.id)
    );
    const pool =
      candidates.length > 0
        ? candidates
        : CHAMPIONS.filter((c) => !unavailable.has(c.id));

    pool.sort(
      (a, b) =>
        scoreChampionForAI(b, step.role, roster[step.role], allyChamps, enemyChamps, pref, currentPatch) -
        scoreChampionForAI(a, step.role, roster[step.role], allyChamps, enemyChamps, pref, currentPatch)
    );

    const chosen = pool[0];
    unavailable.add(chosen.id);
    if (isBlue) {
      bluePicks[step.role] = chosen.id;
      bluePickedChamps.push(chosen);
    } else {
      redPicks[step.role] = chosen.id;
      redPickedChamps.push(chosen);
    }
  }

  return { blueBans, redBans, bluePicks, redPicks };
}
