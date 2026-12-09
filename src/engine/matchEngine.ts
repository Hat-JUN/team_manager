import { CHAMPION_MAP } from '@/data/champions';
import { getFanRankInfo } from '@/engine/fanSystem';
import {
  DraftEvaluation,
  evaluateDraftModifiers,
  runAutoDraft,
} from '@/engine/draftEngine';
import {
  Archetype,
  Club,
  MatchTurnLog,
  PatchMeta,
  Player,
  PlayerCondition,
  PowerSpike,
  Role,
  SeriesFormat,
  SingleGameResult,
  StaffMember,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export interface SimulateGameInput {
  gameNumber: number;
  blueClub: Club;
  redClub: Club;
  blueRoster: Record<Role, Player>;
  redRoster: Record<Role, Player>;
  bluePicks: Record<Role, string>;
  redPicks: Record<Role, string>;
  staffMap?: Record<string, StaffMember>;
  currentPatch?: PatchMeta;
  isPlayoffOrInternational?: boolean;
  isFinalGameOfSeries?: boolean;
  isHardFearless?: boolean;
  blueExpeditionBuff?: number;
  redExpeditionBuff?: number;
}

export interface SeriesSimulationResult {
  winnerClubId: string;
  homeScore: number;
  awayScore: number;
  games: SingleGameResult[];
}

function getConditionModifier(cond: PlayerCondition): number {
  switch (cond) {
    case 'GREAT':
      return 12;
    case 'GOOD':
      return 6;
    case 'NORMAL':
      return 0;
    case 'BAD':
      return -10;
    case 'SLUMP':
      return -25;
  }
}

function getSpikeBonus(spike: PowerSpike, turn: number): number {
  if (turn <= 2) {
    if (spike === 'EARLY') return turn === 1 ? 15 : 12;
    if (spike === 'EARLY_MID') return 10;
    if (spike === 'LATE') return -8;
    return 0;
  }
  if (turn <= 4) {
    if (spike === 'EARLY_MID') return 12;
    if (spike === 'MID') return 10;
    if (spike === 'EARLY') return 6;
    if (spike === 'MID_LATE') return 4;
    return -4;
  }
  if (turn <= 6) {
    if (spike === 'MID') return 14;
    if (spike === 'MID_LATE') return 8;
    if (spike === 'EARLY_MID') return 6;
    return 0;
  }
  if (turn <= 8) {
    if (spike === 'LATE') return 18;
    if (spike === 'MID_LATE') return 12;
    if (spike === 'EARLY') return -8;
    return 2;
  }
  if (turn <= 10) {
    if (spike === 'LATE') return 26;
    if (spike === 'MID_LATE') return 15;
    if (spike === 'EARLY') return -12;
    return 0;
  }
  // Turn 11 延長戦
  if (spike === 'LATE') return 30;
  if (spike === 'MID_LATE') return 18;
  return 0;
}

function hasTrait(p: Player, name: string): boolean {
  if (!p?.traits) return false;
  return (
    Boolean(p.traits.goldTraits?.includes(name)) ||
    Boolean(p.traits.blueTraits?.includes(name)) ||
    Boolean(p.traits.redTraits?.includes(name))
  );
}

function calcTeamAverageStat(
  roster: Record<Role, Player>,
  statKey: keyof Player['stats']
): number {
  let sum = 0;
  for (const r of ROLES) {
    sum += roster[r].stats[statKey];
  }
  return sum / 5;
}

/**
 * 1試合（5ターン＋接戦時Turn 6延長戦）をシミュレートする
 */
export function simulateSingleGame(input: SimulateGameInput): SingleGameResult {
  const {
    gameNumber,
    blueRoster,
    redRoster,
    bluePicks,
    redPicks,
    isPlayoffOrInternational = false,
    isFinalGameOfSeries = false,
    isHardFearless = false,
  } = input;

  const draftEval: DraftEvaluation = evaluateDraftModifiers(
    bluePicks,
    redPicks,
    blueRoster,
    redRoster
  );

  // 格上判定（平均総合値30以上の差）
  const blueAvgOvr =
    ROLES.reduce((s, r) => s + blueRoster[r].overall, 0) / 5;
  const redAvgOvr =
    ROLES.reduce((s, r) => s + redRoster[r].overall, 0) / 5;

  let blueCumulative = 0;
  let redCumulative = 0;
  let blueDragons = 0;
  let redDragons = 0;
  let blueHasBaron = false;
  let redHasBaron = false;
  let blueHasSoul = false;
  let redHasSoul = false;
  let blueLostEarly = false;
  let redLostEarly = false;

  const turns: MatchTurnLog[] = [];

  const calcSideTurnPower = (
    side: 'BLUE' | 'RED',
    turn: number,
    logs: string[]
  ): number => {
    const isBlue = side === 'BLUE';
    const roster = isBlue ? blueRoster : redRoster;
    const picks = isBlue ? bluePicks : redPicks;
    const masteryBonus = isBlue ? draftEval.blueMasteryBonus : draftEval.redMasteryBonus;
    const counterBonus = isBlue ? draftEval.blueCounterBonus : draftEval.redCounterBonus;
    const synergyBonus = isBlue ? draftEval.blueSynergyBonus : draftEval.redSynergyBonus;
    const matchupBonus = isBlue ? draftEval.blueMatchupBonus : draftEval.redMatchupBonus;
    const domArch: Archetype | null = isBlue
      ? draftEval.blueArchetype
      : draftEval.redArchetype;

    const myCum = isBlue ? blueCumulative : redCumulative;
    const enemyCum = isBlue ? redCumulative : blueCumulative;
    const isBehind = myCum < enemyCum;
    const lostEarly = isBlue ? blueLostEarly : redLostEarly;
    const enemyAvgOvr = isBlue ? redAvgOvr : blueAvgOvr;
    const myAvgOvr = isBlue ? blueAvgOvr : redAvgOvr;

    // 1. ターン別重視基礎能力（999スケール -> 10で割って100点スケールへ正規化）
    const lan = calcTeamAverageStat(roster, 'LAN');
    const mec = calcTeamAverageStat(roster, 'MEC');
    const mov = calcTeamAverageStat(roster, 'MOV');
    const tmf = calcTeamAverageStat(roster, 'TMF');
    const sur = calcTeamAverageStat(roster, 'SUR');
    const mac = calcTeamAverageStat(roster, 'MAC');

    let rawBase = 0;
    if (turn <= 2) rawBase = lan * 0.55 + mov * 0.3 + mec * 0.15;
    else if (turn <= 4) rawBase = lan * 0.35 + mac * 0.35 + mov * 0.3;
    else if (turn <= 6) rawBase = mac * 0.45 + tmf * 0.4 + sur * 0.15;
    else if (turn <= 8) rawBase = tmf * 0.55 + sur * 0.3 + mac * 0.15;
    else if (turn <= 10) rawBase = tmf * 0.5 + mec * 0.35 + sur * 0.15;
    else rawBase = tmf * 0.4 + mec * 0.35 + mac * 0.25;
    const baseScore = rawBase / 3.3;

    // 2. ドラフト補正・コンディション・疲労・スパイク（5人平均）
    let modifierSum = 0;
    let spikeSum = 0;

    for (const role of ROLES) {
      const p = roster[role];
      const champ = CHAMPION_MAP[picks[role]];
      const spike = champ?.spike ?? 'MID';

      spikeSum += getSpikeBonus(spike, turn);

      // 熟練度 + 1v1カウンター + パッチメタ補正 (S:+16 / A:+7 / B:0 / C:-7 / D:-16)
      modifierSum += masteryBonus[role];
      if (turn <= 2) {
        modifierSum += counterBonus[role];
      }
      if (input.currentPatch && champ) {
        const tier = input.currentPatch.tiers?.[champ.id];
        if (tier === 'S') modifierSum += 16;
        else if (tier === 'A') modifierSum += 7;
        else if (tier === 'C') modifierSum -= 7;
        else if (tier === 'D') modifierSum -= 16;
        else {
          if (input.currentPatch.buffedChampionIds.includes(champ.id)) modifierSum += 12;
          if (input.currentPatch.nerfedChampionIds.includes(champ.id)) modifierSum -= 10;
        }
      }

      // コンディション & 段階的疲労ペナルティ & 外国人枠ペナルティ & サブロール起用ペナルティ
      modifierSum += getConditionModifier(p.condition);
      if (p.fatigue >= 75) modifierSum -= 24;
      else if (p.fatigue >= 60) modifierSum -= 14;
      else if (p.fatigue >= 40) modifierSum -= 5;
      if (p.importPenaltyWeeks > 0) modifierSum -= 10;
      if (p.primaryRole !== role && !hasTrait(p, '多芸多才')) {
        modifierSum -= 15;
      }

      // アシスタントコーチ & データアナリスト補正（スタッフレベル連動）
      const clubObj = isBlue ? input.blueClub : input.redClub;
      if (input.staffMap) {
        const acBonus = clubObj.staffIds
          .map((id) => input.staffMap?.[id])
          .filter((s) => s?.role === 'ASSISTANT_COACH')
          .reduce((sum, s) => sum + 2 + Math.max(1, s?.skillLevel ?? 1), 0);
        const daBonus = clubObj.staffIds
          .map((id) => input.staffMap?.[id])
          .filter((s) => s?.role === 'DATA_ANALYST')
          .reduce((sum, s) => sum + 2 + Math.max(1, s?.skillLevel ?? 1), 0);
        if (turn >= 2) modifierSum += acBonus;
        if (isHardFearless) modifierSum += daBonus;
      }

      // === 金特（16種）発動判定 ===
      if (hasTrait(p, '帝国の支配者') && turn >= 2 && turn <= 4) {
        modifierSum += 20;
        logs.push(`👑 ${p.name} の【帝国の支配者】が発動！中盤オブジェクト戦を完全に支配！`);
      }
      if (hasTrait(p, '不死身の魔王')) {
        const bonus = isBehind ? 30 : 15;
        modifierSum += bonus;
        if (isBehind && turn >= 3) {
          logs.push(`👑 劣勢の ${p.name} が【不死身の魔王】を発動！凄まじい気迫で全能力+${bonus}！`);
        }
      }
      if (hasTrait(p, '神速のガンク王') && turn <= 2) {
        modifierSum += 20;
        logs.push(`👑 ${p.name} の【神速のガンク王】が炸裂！序盤からマップを縦横無尽に駆け回る！`);
      }
      if (hasTrait(p, '奇跡のエンゲージ') && turn >= 4 && isBehind && Math.random() < 0.45) {
        modifierSum += 35;
        logs.push(`👑 逆境の ${p.name} が【奇跡のエンゲージ】を発動！完璧なイニシエートで集団戦を粉砕！`);
      }
      if (hasTrait(p, '絶対的キャリー') && turn >= 4) {
        modifierSum += 22;
        if (turn === 5) {
          logs.push(`👑 ${p.name} の【絶対的キャリー】が火を噴く！圧倒的DPMで敵陣を溶かす！`);
        }
      }
      if (hasTrait(p, 'スプリットの鬼神') && turn >= 3 && turn <= 5 && domArch === 'SPLIT') {
        modifierSum += 24;
        logs.push(`👑 ${p.name} が【スプリットの鬼神】を発揮！サイドレーンから拠点を破壊し尽くす！`);
      }
      if (hasTrait(p, '鉄壁の守護神') && turn >= 3) {
        modifierSum += 18;
      }
      if (hasTrait(p, '大舞台の鬼') && (isPlayoffOrInternational || isFinalGameOfSeries)) {
        modifierSum += 25;
        if (turn === 1) {
          logs.push(`👑 ${p.name} が【大舞台の鬼】として覚醒！大一番で能力大幅上昇！`);
        }
      }
      if (hasTrait(p, 'ハードフィアレスの申し子') && isHardFearless && gameNumber >= 3) {
        modifierSum += 18;
      }
      if (hasTrait(p, '逆転のシナリオ') && turn >= 5 && isBehind) {
        modifierSum += 25;
        logs.push(`👑 ${p.name} の【逆転のシナリオ】が起動！終盤の奇跡へチームを導く！`);
      }
      if (hasTrait(p, '孤高の1v1王者') && turn <= 2) {
        modifierSum += 25;
        if (turn === 1) logs.push(`👑 ${p.name} の【孤高の1v1王者】が発動！対面を圧倒するレーン支配力！`);
      }
      if (hasTrait(p, '不屈のクラッチ神') && (isFinalGameOfSeries || (turn >= 4 && isBehind))) {
        modifierSum += 22;
        if (turn === 4) logs.push(`👑 ${p.name} が【不屈のクラッチ神】を発動！土壇場で神懸かり的プレイ！`);
      }
      if (hasTrait(p, 'ドラフトの魔術師') && isHardFearless && gameNumber >= 2) {
        modifierSum += 20;
      }
      if (hasTrait(p, '鉄のメンタル') && isBehind) {
        modifierSum += 22;
      }

      // === 青特（23種） ===
      if (hasTrait(p, 'ソロキル職人') && turn === 1) modifierSum += 10;
      if (hasTrait(p, 'ローム巧者') && turn <= 2) modifierSum += 10;
      if (hasTrait(p, '序盤の仕掛け人') && turn <= 2 && (spike === 'EARLY' || spike === 'EARLY_MID')) {
        modifierSum += 8;
      }
      if (hasTrait(p, '視界の魔術師')) modifierSum += 8;
      if (hasTrait(p, 'オブジェクト意識') && turn <= 4) modifierSum += 8;
      if (hasTrait(p, '集団戦の鬼') && turn >= 3) modifierSum += 10;
      if (hasTrait(p, 'ポーク職人') && domArch === 'POKE' && turn >= 2 && turn <= 5) {
        modifierSum += 10;
      }
      if (hasTrait(p, 'ピール職人') && domArch === 'PROTECT' && turn >= 3) {
        modifierSum += 10;
      }
      if (hasTrait(p, 'レイトスケーラー') && turn >= 4 && (spike === 'LATE' || spike === 'MID_LATE')) {
        modifierSum += 10;
      }
      if (hasTrait(p, '大舞台○') && isPlayoffOrInternational) modifierSum += 10;
      if (hasTrait(p, 'ジャイアントキラー') && enemyAvgOvr - myAvgOvr >= 30) {
        modifierSum += 12;
      }
      if (hasTrait(p, 'ファーストブラッド職人') && turn === 1) modifierSum += 10;
      if (hasTrait(p, '耐えのスペシャリスト') && turn <= 3 && isBehind) modifierSum += 12;
      if (hasTrait(p, 'クラッチプレイヤー') && isFinalGameOfSeries) modifierSum += 12;
      if (hasTrait(p, 'フィアレス適応○') && isHardFearless && gameNumber >= 3) modifierSum += 10;
      if (hasTrait(p, '連携の潤滑油') && turn >= 3 && turn <= 5 && (domArch === 'DIVE' || domArch === 'PROTECT')) {
        modifierSum += 10;
      }

      // === 赤特（12種） ※鉄のメンタル所持時は無効化 ===
      if (!hasTrait(p, '鉄のメンタル')) {
        if (hasTrait(p, '大舞台×') && isPlayoffOrInternational) {
          modifierSum -= 18;
          if (turn === 1) logs.push(`⚠️ ${p.name} に【大舞台×】が発動…緊張で動きが硬い。`);
        }
        if (hasTrait(p, 'ガラスのメンタル') && lostEarly && turn >= 3) {
          modifierSum -= 15;
          if (turn === 3) logs.push(`⚠️ ${p.name} の【ガラスのメンタル】が砕け、パフォーマンスが急落！`);
        }
        if (hasTrait(p, '前のめり') && turn >= 3 && Math.random() < 0.3) {
          modifierSum -= 18;
          logs.push(`⚠️ ${p.name} が【前のめり】な位置取りでキャッチされ孤立デス！`);
        }
        if (hasTrait(p, '序盤の無理仕掛け') && turn === 1) modifierSum -= 12;
        if (hasTrait(p, '視界軽視') && turn >= 3 && turn <= 5) modifierSum -= 14;
        if (hasTrait(p, 'スロースターター') && turn === 1) modifierSum -= 12;
        if (hasTrait(p, 'ガス欠') && turn >= 5) modifierSum -= 15;
        if (hasTrait(p, 'ソロQプレイヤー') && turn >= 3) modifierSum -= 12;
        if (hasTrait(p, 'チャンププール狭小') && isHardFearless && gameNumber >= 3) {
          modifierSum -= 12;
        }
      }
    }

    // 3. チームシナジー & 5すくみ & 戦術練度 & スクリム連携 & オブジェクト永続バフ
    let teamBuff = 0;
    const clubObj = isBlue ? input.blueClub : input.redClub;
    if (turn >= 3) {
      teamBuff += synergyBonus + matchupBonus;
      if (domArch && synergyBonus > 0) {
        const aiFallback = !clubObj.isPlayerControlled ? Math.min(75, Math.max(25, clubObj.clubPrestige - 20)) : 0;
        const mastery = clubObj.tacticalMastery?.[domArch] ?? aiFallback;
        teamBuff += Math.round(mastery / 20); // 練度100で最大+5
      }
      teamBuff += clubObj.nextMatchScrimBuff ?? 0;
      if (isPlayoffOrInternational) {
        teamBuff += getFanRankInfo(clubObj.fanPopularity).cheerBonus;
      }
      teamBuff += isBlue ? (input.blueExpeditionBuff ?? 0) : (input.redExpeditionBuff ?? 0);
    }
    if ((isBlue && blueHasBaron) || (!isBlue && redHasBaron)) {
      teamBuff += 30;
    }
    if ((isBlue && blueHasSoul) || (!isBlue && redHasSoul)) {
      teamBuff += 25;
    }

    // ランダム揺らぎ (±10)
    const variance = (Math.random() - 0.5) * 20;

    return baseScore + modifierSum / 5 + spikeSum / 5 + teamBuff + variance;
  };

  let earlyWin = false;
  let isOvertime = false;

  const turnConfigs: {
    turn: number;
    minuteLabel: string;
    title: string;
  }[] = [
    { turn: 1, minuteLabel: '0〜4分', title: '序盤レーン戦＆ジャングルルート' },
    { turn: 2, minuteLabel: '4〜8分', title: '1stドラゴン＆ヴォイドグラブ攻防' },
    { turn: 3, minuteLabel: '8〜12分', title: 'ガンク＆タワープレート争奪' },
    { turn: 4, minuteLabel: '12〜16分', title: 'ヘラルド＆2ndドラゴン戦' },
    { turn: 5, minuteLabel: '16〜20分', title: 'ミッドタワー攻防＆中盤ローテーション' },
    { turn: 6, minuteLabel: '20〜24分', title: '3rdドラゴン＆視界主導権争い' },
    { turn: 7, minuteLabel: '24〜28分', title: 'バロンナッシャー決戦' },
    { turn: 8, minuteLabel: '28〜32分', title: 'ドラゴンソウル＆インヒビター攻防' },
    { turn: 9, minuteLabel: '32〜36分', title: '2ndバロン＆敵陣ジャングル制圧' },
    { turn: 10, minuteLabel: '36〜40分', title: 'エルダー＆最終集団戦' },
  ];

  for (const cfg of turnConfigs) {
    const events: string[] = [];
    if (cfg.turn === 1 && draftEval.summaryLogs.length > 0) {
      events.push(...draftEval.summaryLogs);
    }

    const bPower = calcSideTurnPower('BLUE', cfg.turn, events);
    const rPower = calcSideTurnPower('RED', cfg.turn, events);
    const diff = bPower - rPower;

    let turnGain = Math.round(Math.abs(diff) * 0.65) + 4;
    const blueWonTurn = diff >= 0;

    // 特殊効果: レーンの暴君 / CSマシーン
    if (cfg.turn === 1) {
      const winnerRoster = blueWonTurn ? blueRoster : redRoster;
      const loserRoster = blueWonTurn ? redRoster : blueRoster;
      if (ROLES.some((r) => hasTrait(winnerRoster[r], 'レーンの暴君'))) {
        turnGain = Math.round(turnGain * 1.5);
        events.push(`👑 【レーンの暴君】発動！序盤のゴールドリードが1.5倍に拡大！`);
      }
      if (ROLES.some((r) => hasTrait(loserRoster[r], 'CSマシーン'))) {
        turnGain = Math.round(turnGain * 0.8);
      }
      if (blueWonTurn) redLostEarly = true;
      else blueLostEarly = true;
    }

    if (blueWonTurn) {
      blueCumulative += turnGain;
    } else {
      redCumulative += turnGain;
    }

    // オブジェクト判定
    let heraldWinner: 'BLUE' | 'RED' | undefined;
    let baronWinner: 'BLUE' | 'RED' | undefined;
    let soulWinner: 'BLUE' | 'RED' | undefined;
    let elderWinner: 'BLUE' | 'RED' | undefined;

    if (cfg.turn === 2 || cfg.turn === 4 || cfg.turn === 6) {
      let objBlue = blueWonTurn;
      const loserJg = objBlue ? redRoster.JG : blueRoster.JG;
      if (Math.abs(diff) < 12 && hasTrait(loserJg, 'スマイト巧者') && Math.random() < 0.15) {
        objBlue = !objBlue;
        events.push(`🔷 ${loserJg.name} が【スマイト巧者】で接戦のオブジェクトを奪取！`);
      }
      if (objBlue) blueDragons++;
      else redDragons++;
      if (cfg.turn === 4) heraldWinner = objBlue ? 'BLUE' : 'RED';
      const objLabel =
        cfg.turn === 2 ? '1stドラゴン' : cfg.turn === 4 ? 'ヘラルド＆2ndドラゴン' : '3rdドラゴン';
      events.push(`${objBlue ? input.blueClub.shortName : input.redClub.shortName} が主導権を握り、${objLabel}を獲得！`);
    } else if (cfg.turn === 7 || cfg.turn === 9) {
      let baronBlue = blueWonTurn;
      const loserJg = baronBlue ? redRoster.JG : blueRoster.JG;
      if (hasTrait(loserJg, 'バロン・スティール神') && Math.random() < 0.25) {
        baronBlue = !baronBlue;
        events.push(`👑 驚愕！！ ${loserJg.name} が【バロン・スティール神】を発動しバロンを強奪！！`);
      }
      baronWinner = baronBlue ? 'BLUE' : 'RED';
      if (baronBlue) blueHasBaron = true;
      else redHasBaron = true;
      events.push(`${baronBlue ? input.blueClub.shortName : input.redClub.shortName} がバロンナッシャーを討伐（戦闘力+30）！`);
    } else if (cfg.turn === 8) {
      if (blueWonTurn) {
        blueDragons++;
        if (blueDragons >= 4 && !blueHasSoul && !redHasSoul) {
          blueHasSoul = true;
          soulWinner = 'BLUE';
          events.push(`🐉 ${input.blueClub.shortName} が4体目のドラゴンを討伐しドラゴンソウル完成（永続+25）！`);
        } else {
          events.push(`${input.blueClub.shortName} が集団戦を制しドラゴン獲得！`);
        }
      } else {
        redDragons++;
        if (redDragons >= 4 && !blueHasSoul && !redHasSoul) {
          redHasSoul = true;
          soulWinner = 'RED';
          events.push(`🐉 ${input.redClub.shortName} が4体目のドラゴンを討伐しドラゴンソウル完成（永続+25）！`);
        } else {
          events.push(`${input.redClub.shortName} が集団戦を制しドラゴン獲得！`);
        }
      }
    } else if (cfg.turn === 10) {
      let elderBlue = blueWonTurn;
      const loserJg = elderBlue ? redRoster.JG : blueRoster.JG;
      if (hasTrait(loserJg, 'バロン・スティール神') && Math.random() < 0.25) {
        elderBlue = !elderBlue;
        events.push(`👑 ${loserJg.name} が【バロン・スティール神】でエルダードラゴンを強奪！！`);
      }
      elderWinner = elderBlue ? 'BLUE' : 'RED';
      if (elderBlue) blueCumulative += 45;
      else redCumulative += 45;
      events.push(`🔥 ${elderBlue ? input.blueClub.shortName : input.redClub.shortName} がエルダードラゴン(+45)を獲得！`);
    } else {
      events.push(`${blueWonTurn ? input.blueClub.shortName : input.redClub.shortName} が小規模戦・ローテーションで優位に立つ。`);
    }

    const goldDiff = Math.round((blueCumulative - redCumulative) * 110);

    turns.push({
      turn: cfg.turn,
      minuteLabel: cfg.minuteLabel,
      title: cfg.title,
      blueScore: blueCumulative,
      redScore: redCumulative,
      goldDiff,
      events,
      objectives: {
        blueDragons,
        redDragons,
        heraldWinner,
        baronWinner,
        soulWinner,
        elderWinner,
      },
    });

    // Turn 6 終了時、累積リード+100以上で24分早期決着 (Early Win)
    if (cfg.turn === 6 && Math.abs(blueCumulative - redCumulative) >= 100) {
      earlyWin = true;
      events.push(`⚡ 圧倒的スノーボール！24分でネクサスが破壊され早期決着（Early Win）！`);
      break;
    }
  }

  // Turn 10 終了時、累積スコア差が15未満なら Turn 11（40分超・延長戦）へ突入
  if (!earlyWin && Math.abs(blueCumulative - redCumulative) < 15) {
    isOvertime = true;
    const otEvents: string[] = [
      `⏱️ 40分を超える大激戦！勝敗は最終ネクサス決戦（Turn 11 延長戦）へ！`,
    ];
    const bOt = calcSideTurnPower('BLUE', 11, otEvents);
    const rOt = calcSideTurnPower('RED', 11, otEvents);
    if (bOt >= rOt) {
      blueCumulative += 25;
      otEvents.push(`🏆 ${input.blueClub.shortName} が最終集団戦を制しネクサスを破壊！`);
    } else {
      redCumulative += 25;
      otEvents.push(`🏆 ${input.redClub.shortName} が最終集団戦を制しネクサスを破壊！`);
    }
    turns.push({
      turn: 11,
      minuteLabel: '40分超',
      title: '最終ネクサス決戦（延長戦）',
      blueScore: blueCumulative,
      redScore: redCumulative,
      goldDiff: Math.round((blueCumulative - redCumulative) * 110),
      events: otEvents,
      objectives: {
        blueDragons,
        redDragons,
      },
    });
  }

  const winnerSide: 'BLUE' | 'RED' = blueCumulative >= redCumulative ? 'BLUE' : 'RED';
  const durationMinutes = earlyWin ? 25 : isOvertime ? 44 : 36;

  return {
    gameNumber,
    winnerSide,
    isEarlyWin: earlyWin,
    isOvertime,
    durationMinutes,
    turns,
    bluePicks,
    redPicks,
  };
}

/**
 * Bo1 / Bo3 / Bo5 / Bo7 のシリーズ全体をオートドラフトでシミュレートする
 */
export function simulateSeries(params: {
  homeClub: Club;
  awayClub: Club;
  players: Record<string, Player>;
  format: SeriesFormat;
  isHardFearless: boolean;
  staffMap?: Record<string, StaffMember>;
  currentPatch?: PatchMeta;
  isPlayoffOrInternational?: boolean;
  isBlindPickGame7?: boolean;
  homeExpeditionBuff?: number;
  awayExpeditionBuff?: number;
}): SeriesSimulationResult {
  const {
    homeClub,
    awayClub,
    players,
    format,
    isHardFearless,
    staffMap,
    currentPatch,
    isPlayoffOrInternational = false,
    isBlindPickGame7 = false,
    homeExpeditionBuff = 0,
    awayExpeditionBuff = 0,
  } = params;

  const winsNeeded =
    format === 'Bo1' ? 1 : format === 'Bo3' ? 2 : format === 'Bo5' ? 3 : 4;
  const maxGames =
    format === 'Bo1' ? 1 : format === 'Bo3' ? 3 : format === 'Bo5' ? 5 : 7;

  const getRoster = (club: Club): Record<Role, Player> => {
    const r = {} as Record<Role, Player>;
    for (const role of ROLES) {
      r[role] = players[club.starterIds[role]];
    }
    return r;
  };

  const homeRoster = getRoster(homeClub);
  const awayRoster = getRoster(awayClub);

  let homeScore = 0;
  let awayScore = 0;
  const games: SingleGameResult[] = [];
  const fearlessLockedIds: string[] = [];

  for (let g = 1; g <= maxGames; g++) {
    if (homeScore >= winsNeeded || awayScore >= winsNeeded) break;

    const isGame7Blind = isBlindPickGame7 && g === 7;
    const isFinalGame = g === maxGames || (homeScore === winsNeeded - 1 && awayScore === winsNeeded - 1);

    const draft = runAutoDraft({
      blueRoster: homeRoster,
      redRoster: awayRoster,
      fearlessLockedIds: isHardFearless && !isGame7Blind ? fearlessLockedIds : [],
      isBlindPickGame7: isGame7Blind,
      currentPatch,
    });

    const result = simulateSingleGame({
      gameNumber: g,
      blueClub: homeClub,
      redClub: awayClub,
      blueRoster: homeRoster,
      redRoster: awayRoster,
      bluePicks: draft.bluePicks,
      redPicks: draft.redPicks,
      staffMap,
      currentPatch,
      isPlayoffOrInternational,
      isFinalGameOfSeries: isFinalGame,
      isHardFearless,
      blueExpeditionBuff: homeExpeditionBuff,
      redExpeditionBuff: awayExpeditionBuff,
    });

    games.push(result);
    if (result.winnerSide === 'BLUE') homeScore++;
    else awayScore++;

    if (isHardFearless) {
      for (const role of ROLES) {
        fearlessLockedIds.push(draft.bluePicks[role], draft.redPicks[role]);
      }
    }
  }

  return {
    winnerClubId: homeScore >= awayScore ? homeClub.id : awayClub.id,
    homeScore,
    awayScore,
    games,
  };
}
