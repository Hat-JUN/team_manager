import { calcOverall, generatePlayer } from '@/engine/worldGenerator';
import {
  Club,
  GameState,
  PendingGameEvent,
  Player,
  Role,
} from '@/types/game';

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function adjustPlayerStats(
  p: Player,
  keys: (keyof Player['stats'])[],
  delta: number
): Player {
  const nextStats = { ...p.stats };
  for (const k of keys) {
    nextStats[k] = Math.max(400, Math.min(999, nextStats[k] + delta));
  }
  return {
    ...p,
    stats: nextStats,
    overall: calcOverall(nextStats),
  };
}

/**
 * ターン進行時にランダムイベントを抽選する（発生率 ~28%）
 */
export function rollTurnEvent(state: GameState): PendingGameEvent | null {
  if (state.isGameOver || state.pendingEvent) return state.pendingEvent ?? null;
  if (state.currentPhase === 'AWARDS_SETTLEMENT') return null;
  if (Math.random() > 0.28) return null;

  const club = state.clubs[state.playerClubId];
  const starterIds = ROLES.map((r) => club.starterIds[r]).filter((id) => Boolean(state.players[id]));
  if (starterIds.length === 0) return null;

  const targetId = pickRandom(starterIds);
  const target = state.players[targetId];
  const hasPrStaff = club.staffIds.some((id) => state.staff[id]?.role === 'PR_INTERPRETER');
  const mediaLv = club.facilities.MEDIA_STUDIO;
  const isInternational =
    (state.currentPhase === 'SPRING_CLASH' ||
      state.currentPhase === 'MSI' ||
      state.currentPhase === 'WORLDS') &&
    state.phaseMaxTurns !== 5;

  const pool: (() => PendingGameEvent)[] = [
    // 1. 引き抜きイベント（他クラブから主力選手への高額オファー）
    () => {
      const rivals = Object.values(state.clubs).filter(
        (c) => !c.isPlayerControlled && c.tier <= club.tier
      );
      const poachClub = rivals.length > 0 ? pickRandom(rivals) : club;
      const offerFunds = Math.max(12000, Math.round(target.salaryPerYear * 1.8));
      const retentionCost = Math.max(2500, Math.round(target.salaryPerYear * 0.35));
      return {
        id: `evt_${Date.now()}`,
        templateId: 'POACH_OFFER',
        title: `💼 引き抜きオファー：${target.name}`,
        description: `${poachClub.name} がエース ${target.name} (${target.primaryRole} / OVR ${target.overall}) に対し、移籍金 ${offerFunds.toLocaleString()} Cr での引き抜きを打診してきました。`,
        category: 'POACH',
        targetPlayerId: target.id,
        poachClubId: poachClub.id,
        poachOfferFunds: offerFunds,
        choices: [
          {
            id: 'ACCEPT_BUYOUT',
            label: `オファーを受諾し売却する (+${offerFunds.toLocaleString()} Cr)`,
            effectSummary: `${target.name} が移籍（控えまたは新人補充）／クラブ資金大幅増`,
            tone: 'NEUTRAL',
          },
          {
            id: 'PAY_RETENTION',
            label: `引き留めボーナスを払う (-${retentionCost.toLocaleString()} Cr)`,
            effectSummary: `${target.name} が残留＆モチベ上昇（全能力+4・人気+10）`,
            costFunds: retentionCost,
            tone: 'POSITIVE',
          },
          {
            id: 'REFUSE_HARD',
            label: '資金ゼロで強硬に拒否する',
            effectSummary: `${target.name} は残留するが不満蓄積（疲労+20・調子悪化）`,
            tone: 'NEGATIVE',
          },
        ],
      };
    },

    // 2. マイナスイベント：手首の負傷・過労ドクターストップ
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'WRIST_INJURY',
      title: `🏥 負傷トラブル：${target.name} の手首痛`,
      description: `${target.name} が連戦と練習の疲労により手首の痛みを訴えています。ドクターからは休養を勧められています。`,
      category: 'TROUBLE',
      targetPlayerId: target.id,
      choices: [
        {
          id: 'REST_REHAB',
          label: '治療・休養を優先させる (-2,000 Cr)',
          effectSummary: '治療費 -2,000 Cr／疲労 -35 回復するが、練習不足で LAN/MEC -4',
          costFunds: 2000,
          tone: 'NEGATIVE',
        },
        {
          id: 'FORCE_PLAY',
          label: '痛み止めで強行出場させる',
          effectSummary: '費用ゼロ／疲労 +25・体調が BAD〜SLUMP に悪化',
          tone: 'NEGATIVE',
        },
      ],
    }),

    // 3. マイナスイベント：ゲーミング機材・回線トラブル
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'GEAR_FAILURE',
      title: '⚡ 設備トラブル：練習室機材の故障',
      description: '練習ルームのメインPCとネットワーク回線に深刻な障害が発生しました。',
      category: 'TROUBLE',
      choices: [
        {
          id: 'EMERGENCY_REPAIR',
          label: '緊急修理業者を手配する (-3,500 Cr)',
          effectSummary: '資金 -3,500 Cr／選手コンディションへの悪影響を回避',
          costFunds: 3500,
          tone: 'NEGATIVE',
        },
        {
          id: 'MAKESHIFT_GEAR',
          label: '予備機材でやり過ごす',
          effectSummary: '費用ゼロ／環境悪化によりスタメン全員の疲労 +14・人気 -10',
          tone: 'NEGATIVE',
        },
      ],
    }),

    // 4. マイナスイベント：SNS炎上・失言トラブル
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'SNS_BACKLASH',
      title: `🔥 SNS炎上：${target.name} の配信発言`,
      description: `${target.name} のソロQ中の発言がSNSで切り抜かれ、批判が集まっています。`,
      category: 'TROUBLE',
      targetPlayerId: target.id,
      choices: [
        {
          id: 'PR_CRISIS',
          label: hasPrStaff || mediaLv >= 4
            ? '広報チーム総動員で火消しする (-1,500 Cr)'
            : '広報危機対応を行う (-3,000 Cr)',
          effectSummary: hasPrStaff || mediaLv >= 4
            ? '資金 -1,500 Cr／広報力で被害を最小限に抑える（人気 -5）'
            : '資金 -3,000 Cr／人気 -12 で鎮火',
          costFunds: hasPrStaff || mediaLv >= 4 ? 1500 : 3000,
          tone: 'NEGATIVE',
        },
        {
          id: 'QUIET_APOLOGY',
          label: '謝罪文のみ出して静観する',
          effectSummary: '費用ゼロ／ファン人気 -30・対象選手疲労 +10',
          tone: 'NEGATIVE',
        },
      ],
    }),

    // 5. マイナスイベント：リーグ規定違反の制裁金
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'LEAGUE_FINE',
      title: '⚖️ リーグ運営からの制裁通知',
      description: 'ロスター提出遅延および規定違反の疑いでリーグ事務局から制裁通知が届きました。',
      category: 'TROUBLE',
      choices: [
        {
          id: 'PAY_FINE',
          label: '規定通り制裁金を支払う (-4,000 Cr)',
          effectSummary: '資金 -4,000 Cr／騒動を即時収束',
          costFunds: 4000,
          tone: 'NEGATIVE',
        },
        {
          id: 'CONTEST_FINE',
          label: '不服申し立てを行い減額交渉する (-2,000 Cr)',
          effectSummary: '資金 -2,000 Cr／交渉の余波でファン人気 -20',
          costFunds: 2000,
          tone: 'NEGATIVE',
        },
      ],
    }),

    // 6. 育成イベント：ソロQランク1位到達
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'SOLOQ_RANK1',
      title: `🌟 ${target.name} がソロQサーバー1位を達成！`,
      description: `${target.name} が圧倒的なパフォーマンスでチャレンジャー1位に到達し、コミュニティで話題になっています。`,
      category: 'PLAYER',
      targetPlayerId: target.id,
      choices: [
        {
          id: 'FOCUS_GRIND',
          label: '勢いのまま個人練習を深める',
          effectSummary: `${target.name} の LAN +8 / MEC +8（疲労 +8）`,
          tone: 'POSITIVE',
        },
        {
          id: 'MEDIA_PUSH',
          label: '記念インタビュー・配信を打つ',
          effectSummary: 'ファン人気 +25 / クラブ資金 +2,500 Cr',
          tone: 'POSITIVE',
        },
      ],
    }),

    // 7. チームイベント：結束の食事会 vs 戦術合宿
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'TEAM_BONDING',
      title: '🍽️ チーム結束と士気向上の機会',
      description: 'ハードな日程が続く中、選手たちの結束をさらに高めるタイミングが訪れました。',
      category: 'PLAYER',
      choices: [
        {
          id: 'TEAM_DINNER',
          label: '高級焼肉でリフレッシュ会 (-2,000 Cr)',
          effectSummary: '資金 -2,000 Cr／スタメン全員の疲労 -20・ファン人気 +10',
          costFunds: 2000,
          tone: 'POSITIVE',
        },
        {
          id: 'VOD_CAMP',
          label: '深夜まで徹底VOD分析会を開く',
          effectSummary: '費用ゼロ／全員の MAC +5 / SUR +5（疲労 +10）',
          tone: 'NEUTRAL',
        },
      ],
    }),

    // 8. 経営イベント：特別タイアップ企画
    () => ({
      id: `evt_${Date.now()}`,
      templateId: 'SPECIAL_COLLAB',
      title: '📺 大手企業からの単発コラボ配信オファー',
      description: '人気ゲーム周辺機器メーカーから、週末の特別PRイベント出演オファーが届きました。',
      category: 'FINANCE',
      choices: [
        {
          id: 'ACCEPT_COLLAB',
          label: '全力で出演を引き受ける',
          effectSummary: '資金 +6,500 Cr / ファン人気 +18（スタメン全員疲労 +12）',
          tone: 'POSITIVE',
        },
        {
          id: 'DECLINE_COLLAB',
          label: '競技集中を理由に辞退する',
          effectSummary: '疲労なし／スタメン全員の疲労 -8',
          tone: 'NEUTRAL',
        },
      ],
    }),
  ];

  if (state.currentPhase === 'OFFSEASON') {
    pool.push(() => ({
      id: `evt_${Date.now()}`,
      templateId: 'OFFSEASON_TRYOUT',
      title: '🌱 ストーブリーグ特別トライアウト',
      description: 'スカウト網に載っていない無名の逸材（U18）が練習生としてのテスト入団を志願してきました。',
      category: 'OFFSEASON',
      choices: [
        {
          id: 'SIGN_TRYOUT',
          label: '控えとして契約する (-3,000 Cr)',
          effectSummary: '資金 -3,000 Cr／有望な若手控え選手（Pot A〜S候補）が加入',
          costFunds: 3000,
          tone: 'POSITIVE',
        },
        {
          id: 'PASS_TRYOUT',
          label: '見送って既存ロスターに集中する',
          effectSummary: '資金消費なし／スタメン全員の TMF +4',
          tone: 'NEUTRAL',
        },
      ],
    }));
  }

  if (isInternational) {
    pool.push(() => ({
      id: `evt_${Date.now()}`,
      templateId: 'INTL_BOOTCAMP',
      title: '🌍 現地強豪チームとの非公開スクリム打診',
      description: '他リージョンのトップシードクラブから、非公開の集中スクリムを申し込まれました。',
      category: 'INTERNATIONAL',
      choices: [
        {
          id: 'HARD_BOOTCAMP',
          label: '徹夜覚悟で徹底対戦する',
          effectSummary: 'スタメン全員の LAN / MEC / TMF +5（疲労 +16）',
          tone: 'POSITIVE',
        },
        {
          id: 'LIGHT_ADJUST',
          label: '軽めの調整に留める',
          effectSummary: 'スタメン全員の疲労 -12・体調安定',
          tone: 'NEUTRAL',
        },
      ],
    }));
  }

  return pickRandom(pool)();
}

/**
 * イベントの選択肢を解決して GameState を更新する
 */
export function resolveGameEvent(
  state: GameState,
  choiceId: string
): { nextState: GameState; message: string } {
  const evt = state.pendingEvent;
  if (!evt) return { nextState: state, message: '' };

  const club = { ...state.clubs[state.playerClubId] };
  const nextClubs = { ...state.clubs };
  const nextPlayers = { ...state.players };
  const starterIds = ROLES.map((r) => club.starterIds[r]);
  let msg = '';

  const targetId = evt.targetPlayerId;
  const target = targetId ? nextPlayers[targetId] : undefined;

  switch (evt.templateId) {
    case 'POACH_OFFER': {
      if (choiceId === 'ACCEPT_BUYOUT' && target) {
        const gain = evt.poachOfferFunds ?? 15000;
        club.funds += gain;
        const role = target.primaryRole;
        const subIdx = club.subIds.findIndex((sid) => nextPlayers[sid]?.primaryRole === role);
        let replacementId: string;
        if (subIdx >= 0) {
          replacementId = club.subIds[subIdx];
          club.subIds = club.subIds.filter((id) => id !== replacementId);
        } else {
          const rookie = generatePlayer({
            role,
            regionId: club.regionId,
            clubId: club.id,
            minOvr: 640,
            maxOvr: 710,
            ageMin: 17,
            ageMax: 19,
          });
          nextPlayers[rookie.id] = rookie;
          replacementId = rookie.id;
        }
        club.starterIds = { ...club.starterIds, [role]: replacementId };
        if (evt.poachClubId && nextClubs[evt.poachClubId]) {
          nextPlayers[target.id] = { ...target, clubId: evt.poachClubId };
        } else {
          nextPlayers[target.id] = { ...target, clubId: null };
        }
        msg = `💼 ${target.name} を移籍金 +${gain.toLocaleString()} Cr で売却しました。`;
      } else if (choiceId === 'PAY_RETENTION' && target) {
        const cost = evt.choices.find((c) => c.id === 'PAY_RETENTION')?.costFunds ?? 3000;
        club.funds -= cost;
        club.fanPopularity = Math.min(999, club.fanPopularity + 10);
        nextPlayers[target.id] = adjustPlayerStats(target, ['LAN', 'MEC', 'TMF', 'MAC'], 4);
        msg = `🔥 ${target.name} にボーナス (-${cost.toLocaleString()} Cr) を支払い残留させました！`;
      } else if (target) {
        nextPlayers[target.id] = {
          ...target,
          fatigue: Math.min(100, target.fatigue + 20),
          condition: 'BAD',
        };
        msg = `⚠️ ${target.name} の引き抜きを強硬拒否し、不満が溜まりました。`;
      }
      break;
    }

    case 'WRIST_INJURY': {
      if (choiceId === 'REST_REHAB' && target) {
        club.funds -= 2000;
        let updated = adjustPlayerStats(target, ['LAN', 'MEC'], -4);
        updated = { ...updated, fatigue: Math.max(0, updated.fatigue - 35), condition: 'NORMAL' };
        nextPlayers[target.id] = updated;
        msg = `🏥 ${target.name} を休養させました (-2,000 Cr / 疲労回復・LAN/MEC -4)。`;
      } else if (target) {
        nextPlayers[target.id] = {
          ...target,
          fatigue: Math.min(100, target.fatigue + 25),
          condition: target.fatigue + 25 > 75 ? 'SLUMP' : 'BAD',
        };
        msg = `⚠️ ${target.name} を強行出場させました（疲労+25・体調悪化）。`;
      }
      break;
    }

    case 'GEAR_FAILURE': {
      if (choiceId === 'EMERGENCY_REPAIR') {
        club.funds -= 3500;
        msg = '🔧 緊急修理を実施し、機材トラブルを解消しました (-3,500 Cr)。';
      } else {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = {
              ...nextPlayers[pid],
              fatigue: Math.min(100, nextPlayers[pid].fatigue + 14),
            };
          }
        }
        club.fanPopularity = Math.max(0, club.fanPopularity - 10);
        msg = '⚠️ 予備機材で対応し、スタメンの疲労が蓄積しました (疲労+14・人気-10)。';
      }
      break;
    }

    case 'SNS_BACKLASH': {
      if (choiceId === 'PR_CRISIS') {
        const choice = evt.choices.find((c) => c.id === 'PR_CRISIS');
        const cost = choice?.costFunds ?? 3000;
        const popDrop = cost <= 1500 ? 5 : 12;
        club.funds -= cost;
        club.fanPopularity = Math.max(0, club.fanPopularity - popDrop);
        msg = `🛡️ 広報対応でSNS炎上を鎮火しました (-${cost.toLocaleString()} Cr / 人気 -${popDrop})。`;
      } else {
        club.fanPopularity = Math.max(0, club.fanPopularity - 30);
        if (target) {
          nextPlayers[target.id] = { ...target, fatigue: Math.min(100, target.fatigue + 10) };
        }
        msg = '🔥 炎上の余波でファン人気が -30 低下しました。';
      }
      break;
    }

    case 'LEAGUE_FINE': {
      if (choiceId === 'PAY_FINE') {
        club.funds -= 4000;
        msg = '⚖️ 制裁金 -4,000 Cr を支払いました。';
      } else {
        club.funds -= 2000;
        club.fanPopularity = Math.max(0, club.fanPopularity - 20);
        msg = '⚖️ 減額交渉により制裁金 -2,000 Cr（人気 -20）で決着しました。';
      }
      break;
    }

    case 'SOLOQ_RANK1': {
      if (choiceId === 'FOCUS_GRIND' && target) {
        let updated = adjustPlayerStats(target, ['LAN', 'MEC'], 8);
        updated = { ...updated, fatigue: Math.min(100, updated.fatigue + 8) };
        nextPlayers[target.id] = updated;
        msg = `🌟 ${target.name} の LAN / MEC が +8 成長しました！`;
      } else {
        club.fanPopularity = Math.min(999, club.fanPopularity + 25);
        club.funds += 2500;
        msg = '🌟 記念配信が好評！ファン人気 +25 / 資金 +2,500 Cr を獲得！';
      }
      break;
    }

    case 'TEAM_BONDING': {
      if (choiceId === 'TEAM_DINNER') {
        club.funds -= 2000;
        club.fanPopularity = Math.min(999, club.fanPopularity + 10);
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = {
              ...nextPlayers[pid],
              fatigue: Math.max(0, nextPlayers[pid].fatigue - 20),
            };
          }
        }
        msg = '🍽️ 食事会でチームの士気が上がり、疲労が回復しました (-2,000 Cr)。';
      } else {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            let updated = adjustPlayerStats(nextPlayers[pid], ['MAC', 'SUR'], 5);
            updated = { ...updated, fatigue: Math.min(100, updated.fatigue + 10) };
            nextPlayers[pid] = updated;
          }
        }
        msg = '📊 深夜VOD分析会で全員の MAC / SUR が +5 向上しました！';
      }
      break;
    }

    case 'SPECIAL_COLLAB': {
      if (choiceId === 'ACCEPT_COLLAB') {
        club.funds += 6500;
        club.fanPopularity = Math.min(999, club.fanPopularity + 18);
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = {
              ...nextPlayers[pid],
              fatigue: Math.min(100, nextPlayers[pid].fatigue + 12),
            };
          }
        }
        msg = '📺 コラボ配信大成功！資金 +6,500 Cr / 人気 +18 を獲得！';
      } else {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = {
              ...nextPlayers[pid],
              fatigue: Math.max(0, nextPlayers[pid].fatigue - 8),
            };
          }
        }
        msg = '🛡️ 出演を辞退し、選手のコンディションを整えました。';
      }
      break;
    }

    case 'OFFSEASON_TRYOUT': {
      if (choiceId === 'SIGN_TRYOUT') {
        club.funds -= 3000;
        const rookie = generatePlayer({
          role: pickRandom(ROLES),
          regionId: club.regionId,
          clubId: club.id,
          minOvr: 670,
          maxOvr: 745,
          ageMin: 16,
          ageMax: 18,
          isScouted: true,
        });
        nextPlayers[rookie.id] = rookie;
        club.subIds = [...club.subIds, rookie.id];
        msg = `🌱 トライアウトで ${rookie.name} (${rookie.primaryRole} / OVR ${rookie.overall} / Pot ${rookie.potential}) が加入！`;
      } else {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = adjustPlayerStats(nextPlayers[pid], ['TMF'], 4);
          }
        }
        msg = '⚔️ 既存ロスターの連携強化に集中しました（TMF +4）。';
      }
      break;
    }

    case 'INTL_BOOTCAMP': {
      if (choiceId === 'HARD_BOOTCAMP') {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            let updated = adjustPlayerStats(nextPlayers[pid], ['LAN', 'MEC', 'TMF'], 5);
            updated = { ...updated, fatigue: Math.min(100, updated.fatigue + 16) };
            nextPlayers[pid] = updated;
          }
        }
        msg = '🌍 海外強豪とのブートキャンプで全員の LAN / MEC / TMF が +5 成長！';
      } else {
        for (const pid of starterIds) {
          if (nextPlayers[pid]) {
            nextPlayers[pid] = {
              ...nextPlayers[pid],
              fatigue: Math.max(0, nextPlayers[pid].fatigue - 12),
            };
          }
        }
        msg = '🌍 無理をせずコンディションを整えました（疲労 -12）。';
      }
      break;
    }
  }

  nextClubs[club.id] = club;
  return {
    message: msg,
    nextState: {
      ...state,
      clubs: nextClubs,
      players: nextPlayers,
      pendingEvent: null,
      newsLog: [
        {
          week: state.currentWeek,
          year: state.year,
          message: msg,
          type: evt.category === 'TROUBLE' ? 'INFO' : 'AWARD',
        },
        ...state.newsLog,
      ],
    },
  };
}
