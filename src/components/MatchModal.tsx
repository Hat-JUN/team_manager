'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ARCHETYPE_LABELS,
  CHAMPIONS,
  CHAMPION_MAP,
  getChampionsForRole,
} from '@/data/champions';
import { runAutoDraft, scoreChampionForAI } from '@/engine/draftEngine';
import { simulateSingleGame } from '@/engine/matchEngine';
import {
  Archetype,
  Champion,
  Club,
  MetaTier,
  PatchMeta,
  Player,
  PowerSpike,
  Role,
  ScheduledMatch,
  SingleGameResult,
  StaffMember,
} from '@/types/game';

interface MatchModalProps {
  match: ScheduledMatch;
  homeClub: Club;
  awayClub: Club;
  playerClubId: string;
  players: Record<string, Player>;
  staffMap: Record<string, StaffMember>;
  currentPatch?: PatchMeta;
  homeExpeditionBuff?: number;
  awayExpeditionBuff?: number;
  onCompleteSeries: (
    matchId: string,
    winnerClubId: string,
    homeScore: number,
    awayScore: number,
    lastPlayerPicks: Partial<Record<Role, string>>
  ) => void;
  onClose: () => void;
}

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

type DraftPhaseName = '1st BAN' | '1st PICK' | '2nd BAN' | '2nd PICK';

interface DraftStep {
  phase: DraftPhaseName;
  type: 'BAN' | 'PICK';
  side: 'BLUE' | 'RED';
  slotIndex: number; // BAN: 0..4, PICK: 0..4
  label: string;
}

/**
 * LoLプロシーン準拠 4段階・全20ステップ BAN/PICK シーケンス
 */
const DRAFT_STEPS: DraftStep[] = [
  // 1st BAN Phase (B-R-B-R-B-R)
  { phase: '1st BAN', type: 'BAN', side: 'BLUE', slotIndex: 0, label: 'Blue BAN 1' },
  { phase: '1st BAN', type: 'BAN', side: 'RED', slotIndex: 0, label: 'Red BAN 1' },
  { phase: '1st BAN', type: 'BAN', side: 'BLUE', slotIndex: 1, label: 'Blue BAN 2' },
  { phase: '1st BAN', type: 'BAN', side: 'RED', slotIndex: 1, label: 'Red BAN 2' },
  { phase: '1st BAN', type: 'BAN', side: 'BLUE', slotIndex: 2, label: 'Blue BAN 3' },
  { phase: '1st BAN', type: 'BAN', side: 'RED', slotIndex: 2, label: 'Red BAN 3' },
  // 1st PICK Phase (B1 - R1,R2 - B2,B3 - R3)
  { phase: '1st PICK', type: 'PICK', side: 'BLUE', slotIndex: 0, label: 'Blue PICK 1' },
  { phase: '1st PICK', type: 'PICK', side: 'RED', slotIndex: 0, label: 'Red PICK 1' },
  { phase: '1st PICK', type: 'PICK', side: 'RED', slotIndex: 1, label: 'Red PICK 2' },
  { phase: '1st PICK', type: 'PICK', side: 'BLUE', slotIndex: 1, label: 'Blue PICK 2' },
  { phase: '1st PICK', type: 'PICK', side: 'BLUE', slotIndex: 2, label: 'Blue PICK 3' },
  { phase: '1st PICK', type: 'PICK', side: 'RED', slotIndex: 2, label: 'Red PICK 3' },
  // 2nd BAN Phase (R4 - B4 - R5 - B5)
  { phase: '2nd BAN', type: 'BAN', side: 'RED', slotIndex: 3, label: 'Red BAN 4' },
  { phase: '2nd BAN', type: 'BAN', side: 'BLUE', slotIndex: 3, label: 'Blue BAN 4' },
  { phase: '2nd BAN', type: 'BAN', side: 'RED', slotIndex: 4, label: 'Red BAN 5' },
  { phase: '2nd BAN', type: 'BAN', side: 'BLUE', slotIndex: 4, label: 'Blue BAN 5' },
  // 2nd PICK Phase (R4 - B4,B5 - R5)
  { phase: '2nd PICK', type: 'PICK', side: 'RED', slotIndex: 3, label: 'Red PICK 4' },
  { phase: '2nd PICK', type: 'PICK', side: 'BLUE', slotIndex: 3, label: 'Blue PICK 4' },
  { phase: '2nd PICK', type: 'PICK', side: 'BLUE', slotIndex: 4, label: 'Blue PICK 5' },
  { phase: '2nd PICK', type: 'PICK', side: 'RED', slotIndex: 4, label: 'Red PICK 5' },
];

const TIER_ORDER: Record<MetaTier, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };
const SPIKE_ORDER: Record<PowerSpike, number> = {
  EARLY: 1,
  EARLY_MID: 2,
  MID: 3,
  MID_LATE: 4,
  LATE: 5,
};

function getTierBadgeStyle(tier: MetaTier): string {
  switch (tier) {
    case 'S':
      return 'bg-amber-500 text-slate-950 border-amber-300';
    case 'A':
      return 'bg-emerald-500/25 text-emerald-300 border-emerald-400/60';
    case 'B':
      return 'bg-slate-700/70 text-slate-200 border-slate-600';
    case 'C':
      return 'bg-orange-500/20 text-orange-300 border-orange-400/50';
    case 'D':
      return 'bg-rose-500/25 text-rose-300 border-rose-400/60';
  }
}

function getRoleBadgeStyle(role: Role): string {
  switch (role) {
    case 'TOP':
      return 'bg-red-500/20 text-red-300 border-red-500/40';
    case 'JG':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    case 'MID':
      return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    case 'ADC':
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    case 'SUP':
      return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
  }
}

function getSpikeBadge(spike: PowerSpike): { label: string; cls: string } {
  switch (spike) {
    case 'EARLY':
      return { label: 'EARLY', cls: 'bg-orange-500/20 text-orange-300 border-orange-400/50' };
    case 'EARLY_MID':
      return { label: 'E-MID', cls: 'bg-yellow-500/20 text-yellow-300 border-yellow-400/50' };
    case 'MID':
      return { label: 'MID', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50' };
    case 'MID_LATE':
      return { label: 'M-LATE', cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/50' };
    case 'LATE':
      return { label: 'LATE', cls: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50' };
  }
}

export default function MatchModal({
  match,
  homeClub,
  awayClub,
  playerClubId,
  players,
  staffMap,
  currentPatch,
  homeExpeditionBuff = 0,
  awayExpeditionBuff = 0,
  onCompleteSeries,
  onClose,
}: MatchModalProps) {
  const playerIsHome = homeClub.id === playerClubId;
  const playerSide: 'BLUE' | 'RED' = playerIsHome ? 'BLUE' : 'RED';
  const playerClub = playerIsHome ? homeClub : awayClub;
  const enemyClub = playerIsHome ? awayClub : homeClub;

  const winsNeeded =
    match.format === 'Bo1'
      ? 1
      : match.format === 'Bo3'
      ? 2
      : match.format === 'Bo5'
      ? 3
      : 4;

  const [homeScore, setHomeScore] = useState(0);
  const [awayScore, setAwayScore] = useState(0);
  const [gameNumber, setGameNumber] = useState(1);
  const [fearlessLocked, setFearlessLocked] = useState<string[]>([]);
  const [draftMode, setDraftMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [preferredArch, setPreferredArch] = useState<Archetype | 'AUTO'>('AUTO');

  // 4段階ドラフト state
  const [stepIndex, setStepIndex] = useState(0);
  const [blueBans, setBlueBans] = useState<(string | null)[]>([null, null, null, null, null]);
  const [redBans, setRedBans] = useState<(string | null)[]>([null, null, null, null, null]);
  const [bluePicks, setBluePicks] = useState<Partial<Record<Role, string>>>({});
  const [redPicks, setRedPicks] = useState<Partial<Record<Role, string>>>({});
  const [activePickRole, setActivePickRole] = useState<Role>('TOP');

  // フィルター・ソート UI state
  const [laneFilter, setLaneFilter] = useState<Role | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<'TIER' | 'MASTERY' | 'SPIKE' | 'ARCHETYPE'>('TIER');

  const [currentGameResult, setCurrentGameResult] = useState<SingleGameResult | null>(null);
  const [lastPlayerPicks, setLastPlayerPicks] = useState<Partial<Record<Role, string>>>({});
  const [revealedTurnCount, setRevealedTurnCount] = useState(1);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);

  const isPlaybackDone = currentGameResult
    ? revealedTurnCount >= currentGameResult.turns.length
    : false;

  useEffect(() => {
    if (!currentGameResult || !isAutoPlaying) return;
    if (revealedTurnCount >= currentGameResult.turns.length) return;
    const latest = currentGameResult.turns[revealedTurnCount - 1];
    const hasCutIn = latest?.events.some(
      (ev) => ev.startsWith('👑') || ev.startsWith('🔷') || ev.startsWith('⚠️')
    );
    const delay = hasCutIn ? 1400 : 850;
    const timer = setTimeout(() => {
      setRevealedTurnCount((c) => Math.min(currentGameResult.turns.length, c + 1));
    }, delay);
    return () => clearTimeout(timer);
  }, [currentGameResult, isAutoPlaying, revealedTurnCount]);

  const playerRoster = useMemo(() => {
    const r = {} as Record<Role, Player>;
    for (const role of ROLES) r[role] = players[playerClub.starterIds[role]];
    return r;
  }, [playerClub, players]);

  const enemyRoster = useMemo(() => {
    const r = {} as Record<Role, Player>;
    for (const role of ROLES) r[role] = players[enemyClub.starterIds[role]];
    return r;
  }, [enemyClub, players]);

  const homeRoster = playerIsHome ? playerRoster : enemyRoster;
  const awayRoster = playerIsHome ? enemyRoster : playerRoster;

  const seriesFinished = homeScore >= winsNeeded || awayScore >= winsNeeded;
  const isGame7Blind = Boolean(match.isBlindPickGame7 && gameNumber === 7);

  const lockedSet = useMemo(
    () => new Set(isGame7Blind ? [] : fearlessLocked),
    [fearlessLocked, isGame7Blind]
  );

  const unavailableSet = useMemo(() => {
    const s = new Set<string>(lockedSet);
    blueBans.forEach((id) => id && s.add(id));
    redBans.forEach((id) => id && s.add(id));
    Object.values(bluePicks).forEach((id) => id && s.add(id));
    Object.values(redPicks).forEach((id) => id && s.add(id));
    return s;
  }, [lockedSet, blueBans, redBans, bluePicks, redPicks]);

  const currentStep = stepIndex < DRAFT_STEPS.length ? DRAFT_STEPS[stepIndex] : null;
  const draftComplete =
    ROLES.every((r) => Boolean(bluePicks[r])) &&
    ROLES.every((r) => Boolean(redPicks[r]));

  // AIのターンを自動進行（次のプレイヤーターンまたは完了まで）
  useEffect(() => {
    if (draftMode !== 'MANUAL' || currentGameResult) return;

    // Game 7 ブラインドピック：BANなし、相手ピックを自動セットしてプレイヤーは自由に5体ロック
    if (isGame7Blind) {
      const eMap = playerIsHome ? redPicks : bluePicks;
      if (!ROLES.every((r) => Boolean(eMap[r]))) {
        const timer = setTimeout(() => {
          const auto = runAutoDraft({
            blueRoster: homeRoster,
            redRoster: awayRoster,
            fearlessLockedIds: [],
            isBlindPickGame7: true,
            currentPatch,
          });
          if (playerIsHome) setRedPicks(auto.redPicks);
          else setBluePicks(auto.bluePicks);
        }, 0);
        return () => clearTimeout(timer);
      }
      return;
    }

    if (stepIndex >= DRAFT_STEPS.length) return;

    const step = DRAFT_STEPS[stepIndex];
    if (step.side === playerSide) {
      if (step.type === 'PICK') {
        const pMap = playerIsHome ? bluePicks : redPicks;
        if (pMap[activePickRole]) {
          const openRole = ROLES.find((r) => !pMap[r]);
          if (openRole) {
            const timer = setTimeout(() => setActivePickRole(openRole), 0);
            return () => clearTimeout(timer);
          }
        }
      }
      return;
    }

    // AIの手番を少しだけ遅延または即時実行
    const timer = setTimeout(() => {
      const used = new Set<string>(lockedSet);
      blueBans.forEach((id) => id && used.add(id));
      redBans.forEach((id) => id && used.add(id));
      Object.values(bluePicks).forEach((id) => id && used.add(id));
      Object.values(redPicks).forEach((id) => id && used.add(id));

      if (step.type === 'BAN') {
        // 相手の得意【神域】/【◎】とS/Aメタを優先BAN
        const candidates = CHAMPIONS.filter((c) => !used.has(c.id));
        candidates.sort((a, b) => {
          const scoreBan = (c: Champion) => {
            let s = 0;
            const tier = currentPatch?.tiers?.[c.id] ?? 'B';
            s += TIER_ORDER[tier] * 18;
            for (const r of ROLES) {
              if (!playerPicks[r]) {
                const rank = playerRoster[r].masteries[c.id]?.rank;
                if (rank === 'GOD') s += 70;
                else if (rank === 'DOUBLE_O') s += 35;
              }
            }
            return s + Math.random() * 10;
          };
          return scoreBan(b) - scoreBan(a);
        });
        const banId = candidates[0]?.id;
        if (banId) {
          if (step.side === 'BLUE') {
            setBlueBans((prev) => {
              const next = [...prev];
              next[step.slotIndex] = banId;
              return next;
            });
          } else {
            setRedBans((prev) => {
              const next = [...prev];
              next[step.slotIndex] = banId;
              return next;
            });
          }
        }
      } else {
        // AI PICK
        const targetMap = step.side === 'BLUE' ? bluePicks : redPicks;
        const enemyMap = step.side === 'BLUE' ? redPicks : bluePicks;
        const openRole = ROLES.find((r) => !targetMap[r]) ?? 'TOP';
        const allyChamps = Object.values(targetMap)
          .map((id) => (id ? CHAMPION_MAP[id] : undefined))
          .filter((c): c is Champion => Boolean(c));
        const enemyChamps = Object.values(enemyMap)
          .map((id) => (id ? CHAMPION_MAP[id] : undefined))
          .filter((c): c is Champion => Boolean(c));

        const candidates = CHAMPIONS.filter(
          (c) => c.roles.includes(openRole) && !used.has(c.id)
        );
        const pool = candidates.length > 0 ? candidates : CHAMPIONS.filter((c) => !used.has(c.id));
        pool.sort(
          (a, b) =>
            scoreChampionForAI(b, openRole, enemyRoster[openRole], allyChamps, enemyChamps, undefined, currentPatch) -
            scoreChampionForAI(a, openRole, enemyRoster[openRole], allyChamps, enemyChamps, undefined, currentPatch)
        );
        const chosen = pool[0];
        if (chosen) {
          if (step.side === 'BLUE') {
            setBluePicks((prev) => ({ ...prev, [openRole]: chosen.id }));
          } else {
            setRedPicks((prev) => ({ ...prev, [openRole]: chosen.id }));
          }
        }
      }
      setStepIndex((i) => i + 1);
    }, 120);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex, draftMode, currentGameResult, isGame7Blind]);

  const playerPicks = playerIsHome ? bluePicks : redPicks;
  const enemyPicks = playerIsHome ? redPicks : bluePicks;

  const handlePlayerAction = (champId: string) => {
    if (isGame7Blind) {
      const champ = CHAMPION_MAP[champId];
      if (!champ) return;
      const targetRole =
        champ.roles.includes(activePickRole) && !playerPicks[activePickRole]
          ? activePickRole
          : champ.roles.find((r) => !playerPicks[r]);
      if (!targetRole) return;
      if (playerSide === 'BLUE') {
        setBluePicks((prev) => ({ ...prev, [targetRole]: champId }));
      } else {
        setRedPicks((prev) => ({ ...prev, [targetRole]: champId }));
      }
      return;
    }

    if (!currentStep || currentStep.side !== playerSide) return;

    if (currentStep.type === 'BAN') {
      if (playerSide === 'BLUE') {
        setBlueBans((prev) => {
          const next = [...prev];
          next[currentStep.slotIndex] = champId;
          return next;
        });
      } else {
        setRedBans((prev) => {
          const next = [...prev];
          next[currentStep.slotIndex] = champId;
          return next;
        });
      }
      setStepIndex((i) => i + 1);
    } else {
      const champ = CHAMPION_MAP[champId];
      if (!champ) return;
      // 指定中のロールに対応していて空いていればそこへ、そうでなければ対応している空きロールへ自動配置
      const targetRole =
        champ.roles.includes(activePickRole) && !playerPicks[activePickRole]
          ? activePickRole
          : champ.roles.find((r) => !playerPicks[r]);
      if (!targetRole) return;

      if (playerSide === 'BLUE') {
        setBluePicks((prev) => ({ ...prev, [targetRole]: champId }));
      } else {
        setRedPicks((prev) => ({ ...prev, [targetRole]: champId }));
      }
      setStepIndex((i) => i + 1);
    }
  };

  // フィルター＆ソート済みチャンピオンリスト
  const displayedChampions = useMemo(() => {
    const base =
      laneFilter === 'ALL' ? CHAMPIONS : getChampionsForRole(laneFilter);

    const masteryVal = (cid: string) => {
      const rk = playerRoster[activePickRole]?.masteries[cid]?.rank;
      return rk === 'GOD' ? 4 : rk === 'DOUBLE_O' ? 3 : rk === 'SINGLE_O' ? 2 : rk === 'CROSS' ? 0 : 1;
    };

    return [...base].sort((a, b) => {
      if (sortBy === 'TIER') {
        const ta = TIER_ORDER[currentPatch?.tiers?.[a.id] ?? 'B'];
        const tb = TIER_ORDER[currentPatch?.tiers?.[b.id] ?? 'B'];
        if (tb !== ta) return tb - ta;
        return masteryVal(b.id) - masteryVal(a.id);
      }
      if (sortBy === 'MASTERY') {
        const ma = masteryVal(a.id);
        const mb = masteryVal(b.id);
        if (mb !== ma) return mb - ma;
        return TIER_ORDER[currentPatch?.tiers?.[b.id] ?? 'B'] - TIER_ORDER[currentPatch?.tiers?.[a.id] ?? 'B'];
      }
      if (sortBy === 'SPIKE') {
        return SPIKE_ORDER[a.spike] - SPIKE_ORDER[b.spike];
      }
      return a.archetype.localeCompare(b.archetype);
    });
  }, [laneFilter, sortBy, currentPatch, playerRoster, activePickRole]);

  const handleRunGame = () => {
    let finalBluePicks: Record<Role, string>;
    let finalRedPicks: Record<Role, string>;

    if (draftMode === 'MANUAL' && draftComplete) {
      finalBluePicks = bluePicks as Record<Role, string>;
      finalRedPicks = redPicks as Record<Role, string>;
    } else {
      const auto = runAutoDraft({
        blueRoster: homeRoster,
        redRoster: awayRoster,
        fearlessLockedIds: match.isHardFearless && !isGame7Blind ? fearlessLocked : [],
        isBlindPickGame7: isGame7Blind,
        bluePreferredArchetype:
          playerIsHome && preferredArch !== 'AUTO' ? preferredArch : undefined,
        redPreferredArchetype:
          !playerIsHome && preferredArch !== 'AUTO' ? preferredArch : undefined,
        currentPatch,
      });
      finalBluePicks = auto.bluePicks;
      finalRedPicks = auto.redPicks;
    }

    const pPicks = playerIsHome ? finalBluePicks : finalRedPicks;
    setLastPlayerPicks(pPicks);

    const result = simulateSingleGame({
      gameNumber,
      blueClub: homeClub,
      redClub: awayClub,
      blueRoster: homeRoster,
      redRoster: awayRoster,
      bluePicks: finalBluePicks,
      redPicks: finalRedPicks,
      staffMap,
      currentPatch,
      isPlayoffOrInternational: match.format === 'Bo5' || match.format === 'Bo7',
      isFinalGameOfSeries:
        homeScore === winsNeeded - 1 && awayScore === winsNeeded - 1,
      isHardFearless: match.isHardFearless,
      blueExpeditionBuff: homeExpeditionBuff,
      redExpeditionBuff: awayExpeditionBuff,
    });

    setCurrentGameResult(result);
    setRevealedTurnCount(1);
    setIsAutoPlaying(true);
    if (result.winnerSide === 'BLUE') setHomeScore((s) => s + 1);
    else setAwayScore((s) => s + 1);

    if (match.isHardFearless) {
      const newlyUsed: string[] = [];
      for (const r of ROLES) newlyUsed.push(finalBluePicks[r], finalRedPicks[r]);
      setFearlessLocked((prev) => Array.from(new Set([...prev, ...newlyUsed])));
    }
  };

  const handleNextGame = () => {
    setGameNumber((g) => g + 1);
    setStepIndex(0);
    setBlueBans([null, null, null, null, null]);
    setRedBans([null, null, null, null, null]);
    setBluePicks({});
    setRedPicks({});
    setActivePickRole('TOP');
    setLaneFilter('ALL');
    setCurrentGameResult(null);
  };

  const handleFinishSeries = () => {
    const winnerId = homeScore >= awayScore ? homeClub.id : awayClub.id;
    onCompleteSeries(match.id, winnerId, homeScore, awayScore, lastPlayerPicks);
  };

  const renderGoldGraph = (res: SingleGameResult, visibleCount: number) => {
    const width = 520;
    const height = 140;
    const padX = 36;
    const padY = 20;
    const visibleTurns = res.turns.slice(0, visibleCount);
    const maxAbs = Math.max(3000, ...visibleTurns.map((t) => Math.abs(t.goldDiff)));
    const axisMaxTurns = Math.max(10, res.turns.length);
    const totalSlots = Math.max(1, axisMaxTurns - 1);
    const points = visibleTurns.map((t, idx) => {
      const x = padX + (idx / totalSlots) * (width - padX * 2);
      const y = height / 2 - (t.goldDiff / maxAbs) * (height / 2 - padY);
      return { x, y, turn: t.turn, goldDiff: t.goldDiff };
    });
    const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');
    const latest = visibleTurns[visibleTurns.length - 1];
    const isFinished = visibleCount >= res.turns.length;

    return (
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
        <div className="flex justify-between items-center text-[11px] text-slate-400 mb-1">
          <span>{homeClub.shortName} 有利 (+Gold)</span>
          <span className="font-semibold text-slate-200">
            ゴールド差推移グラフ（Turn {visibleCount}
            {isFinished ? ` / 決着` : ''}
            {latest ? ` ｜ ${latest.goldDiff >= 0 ? '+' : ''}${latest.goldDiff.toLocaleString()}G` : ''}）
          </span>
          <span>{awayClub.shortName} 有利 (-Gold)</span>
        </div>
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36">
          <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#334155" strokeDasharray="4 4" />
          <polyline fill="none" stroke="#f59e0b" strokeWidth="3" points={polyline} />
          {Array.from({ length: axisMaxTurns }, (_, idx) => {
            const turnNum = idx + 1;
            const x = padX + (idx / totalSlots) * (width - padX * 2);
            return (
              <text key={`lbl_${turnNum}`} x={x} y={height - 4} textAnchor="middle" fill={idx < visibleCount ? '#94a3b8' : '#334155'} fontSize="10">
                T{turnNum}
              </text>
            );
          })}
          {points.map((p) => (
            <circle key={p.turn} cx={p.x} cy={p.y} r="4.5" fill={p.goldDiff >= 0 ? '#38bdf8' : '#fb7185'} />
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto">
      <div className="max-w-6xl w-full bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden my-4">
        {/* ヘッダー */}
        <div className="px-3 sm:px-6 py-3 sm:py-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div>
            <p className="text-xs font-mono text-amber-400">
              {match.competitionName} ({match.format}
              {match.isHardFearless ? ' / ハードフィアレス' : ''}
              {isGame7Blind ? ' / Game 7 ブラインドピック' : ''})
            </p>
            <h2 className="text-xl font-bold text-white flex items-center gap-3 mt-0.5">
              <span className="text-sky-300">{homeClub.name}</span>
              <span className="px-3 py-0.5 rounded bg-slate-800 font-mono text-amber-300">
                {currentGameResult && !isPlaybackDone
                  ? `${homeScore - (currentGameResult.winnerSide === 'BLUE' ? 1 : 0)} - ${awayScore - (currentGameResult.winnerSide === 'RED' ? 1 : 0)}`
                  : `${homeScore} - ${awayScore}`}
              </span>
              <span className="text-rose-300">{awayClub.name}</span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded bg-indigo-500/20 text-indigo-300 text-xs font-mono font-bold">
              Game {gameNumber}
            </span>
            {!currentGameResult && (
              <button type="button" onClick={onClose} className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer">
                後で行う
              </button>
            )}
          </div>
        </div>

        <div className="p-5 max-h-[82vh] overflow-y-auto space-y-4">
          {!currentGameResult ? (
            <>
              {/* モード切替 & パッチ/ラボ情報 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftMode('MANUAL')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                      draftMode === 'MANUAL' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    プロシーン4段階 手動ドラフト
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftMode('AUTO')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                      draftMode === 'AUTO' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    オートドラフトモード
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {currentPatch && (
                    <span className="px-2.5 py-1 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono">
                      Patch {currentPatch.version} ({currentPatch.favoredArchetype})
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono">
                    戦術ラボ予測率: {Math.round(15 + (playerClub.facilities.TACTICAL_LAB - 1) * (83 / 7))}%
                  </span>
                  {match.isHardFearless && fearlessLocked.length > 0 && (
                    <span className="text-rose-300">🔒 封印中: {fearlessLocked.length}体</span>
                  )}
                </div>
              </div>

              {draftMode === 'AUTO' ? (
                <div className="p-5 rounded-xl bg-slate-950 border border-slate-800 space-y-4">
                  <p className="text-sm text-slate-200 font-semibold">構成方針を選択してAIにドラフトを委任します</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPreferredArch('AUTO')}
                      className={`px-3 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                        preferredArch === 'AUTO' ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-900 text-slate-300 border-slate-700'
                      }`}
                    >
                      お任せ（熟練度最適）
                    </button>
                    {(Object.keys(ARCHETYPE_LABELS) as Archetype[]).map((arch) => (
                      <button
                        key={arch}
                        type="button"
                        onClick={() => setPreferredArch(arch)}
                        className={`px-3 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                          preferredArch === arch ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-900 text-slate-300 border-slate-700'
                        }`}
                      >
                        {ARCHETYPE_LABELS[arch]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* プロシーン4段階進行バナー */}
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {(['1st BAN', '1st PICK', '2nd BAN', '2nd PICK'] as DraftPhaseName[]).map((ph) => {
                        const isCur = currentStep?.phase === ph;
                        return (
                          <span
                            key={ph}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold font-mono ${
                              isCur
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-900 text-slate-500 border border-slate-800'
                            }`}
                          >
                            {ph}
                          </span>
                        );
                      })}
                    </div>
                    <span className="text-xs font-bold text-amber-300">
                      {draftComplete
                        ? '✅ 全BAN/PICK完了！試合を開始できます'
                        : currentStep?.side === playerSide
                        ? `▶ あなたの番: ${currentStep.label} ${
                            currentStep.type === 'PICK' ? `（配置先: ${activePickRole}）` : '（BAN対象を選択）'
                          }`
                        : `⏳ 相手 (${enemyClub.shortName}) 思考中...`}
                    </span>
                  </div>

                  {/* Blue / Red 両チーム BAN & PICK ボード */}
                  <div className="grid md:grid-cols-2 gap-3">
                    {/* Blue Side */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-sky-500/30 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-sky-300">
                          BLUE: {homeClub.shortName} {playerIsHome ? '(あなた)' : '(相手)'}
                        </span>
                        <div className="flex flex-wrap gap-1 justify-end">
                          {blueBans.map((bid, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-slate-900 border border-rose-500/30 text-rose-300 font-mono"
                            >
                              {bid ? `✕${CHAMPION_MAP[bid]?.name}` : `B${i + 1}`}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {ROLES.map((r) => {
                          const cid = bluePicks[r];
                          const champ = cid ? CHAMPION_MAP[cid] : null;
                          const isSelectable = playerIsHome && currentStep?.type === 'PICK' && !cid;
                          return (
                            <button
                              key={r}
                              type="button"
                              disabled={!isSelectable}
                              onClick={() => {
                                setActivePickRole(r);
                                setLaneFilter(r);
                              }}
                              className={`p-2 rounded border text-left text-[11px] ${
                                playerIsHome && currentStep?.type === 'PICK' && activePickRole === r
                                  ? 'border-amber-400 bg-amber-500/15 cursor-pointer'
                                  : isSelectable
                                  ? 'border-slate-700 bg-slate-900 hover:border-slate-500 cursor-pointer'
                                  : 'border-slate-800 bg-slate-900/70'
                              }`}
                            >
                              <div className="font-mono font-bold text-sky-300">{r}</div>
                              <div className="truncate text-white mt-0.5">{champ ? champ.name : '---'}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Red Side */}
                    <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/30 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-rose-300">
                          RED: {awayClub.shortName} {!playerIsHome ? '(あなた)' : '(相手)'}
                        </span>
                        <div className="flex flex-wrap gap-1 justify-end">
                          {redBans.map((bid, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-slate-900 border border-rose-500/30 text-rose-300 font-mono"
                            >
                              {bid ? `✕${CHAMPION_MAP[bid]?.name}` : `B${i + 1}`}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {ROLES.map((r) => {
                          const cid = redPicks[r];
                          const champ = cid ? CHAMPION_MAP[cid] : null;
                          const isSelectable = !playerIsHome && currentStep?.type === 'PICK' && !cid;
                          return (
                            <button
                              key={r}
                              type="button"
                              disabled={!isSelectable}
                              onClick={() => {
                                setActivePickRole(r);
                                setLaneFilter(r);
                              }}
                              className={`p-2 rounded border text-left text-[11px] ${
                                !playerIsHome && currentStep?.type === 'PICK' && activePickRole === r
                                  ? 'border-amber-400 bg-amber-500/15 cursor-pointer'
                                  : isSelectable
                                  ? 'border-slate-700 bg-slate-900 hover:border-slate-500 cursor-pointer'
                                  : 'border-slate-800 bg-slate-900/70'
                              }`}
                            >
                              <div className="font-mono font-bold text-rose-300">{r}</div>
                              <div className="truncate text-white mt-0.5">{champ ? champ.name : '---'}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* レーンフィルター & ソートバー */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950 p-2.5 rounded-xl border border-slate-800">
                    <div className="flex flex-wrap gap-1.5">
                      {(['ALL', 'TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map((lf) => (
                        <button
                          key={lf}
                          type="button"
                          onClick={() => setLaneFilter(lf)}
                          className={`px-2.5 py-1 rounded text-xs font-mono font-bold cursor-pointer ${
                            laneFilter === lf
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          {lf}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-400">並び替え:</span>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                        className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 font-semibold"
                      >
                        <option value="TIER">メタTier順 (S→D)</option>
                        <option value="MASTERY">選手熟練度順</option>
                        <option value="SPIKE">パワースパイク順</option>
                        <option value="ARCHETYPE">アーキタイプ順</option>
                      </select>
                    </div>
                  </div>

                  {/* チャンピオン選択グリッド（色付き四角タグ付き） */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-64 overflow-y-auto pr-1">
                    {displayedChampions.map((c) => {
                      const isUnavailable = isGame7Blind
                        ? Object.values(playerPicks).includes(c.id)
                        : unavailableSet.has(c.id);
                      const isPlayerTurn = isGame7Blind || currentStep?.side === playerSide;
                      const targetRoleForChamp =
                        c.roles.includes(activePickRole) && !playerPicks[activePickRole]
                          ? activePickRole
                          : c.roles.find((r) => !playerPicks[r]);
                      const cannotPickRole =
                        (isGame7Blind || currentStep?.type === 'PICK') && !targetRoleForChamp;
                      const disabled = !isPlayerTurn || isUnavailable || cannotPickRole;

                      const evalRole = targetRoleForChamp ?? c.roles[0] ?? activePickRole;
                      const metaTier: MetaTier = currentPatch?.tiers?.[c.id] ?? 'B';
                      const spikeBadge = getSpikeBadge(c.spike);
                      const mastery = playerRoster[evalRole]?.masteries[c.id]?.rank;
                      const enemyPickId = enemyPicks[evalRole];
                      const isCounterAdv = enemyPickId && c.advantageAgainstId === enemyPickId;
                      const isCounterDis = enemyPickId && c.disadvantageAgainstId === enemyPickId;

                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={disabled}
                          onClick={() => handlePlayerAction(c.id)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                            isCounterAdv
                              ? 'bg-emerald-950/40 border-emerald-500/70'
                              : isCounterDis
                              ? 'bg-rose-950/30 border-rose-500/50'
                              : 'bg-slate-950 border-slate-800 hover:border-amber-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-xs text-white truncate">{c.name}</span>
                            {mastery && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold shrink-0">
                                {mastery === 'GOD' ? '神域' : mastery === 'DOUBLE_O' ? '◎' : mastery === 'SINGLE_O' ? '○' : '×'}
                              </span>
                            )}
                          </div>

                          {/* 色付き四角タグ群 (Tier / Roles / Spike) */}
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border ${getTierBadgeStyle(metaTier)}`}
                            >
                              {metaTier}
                            </span>
                            {c.roles.map((r) => (
                              <span
                                key={r}
                                className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border ${getRoleBadgeStyle(r)}`}
                              >
                                {r}
                              </span>
                            ))}
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border ${spikeBadge.cls}`}
                            >
                              {spikeBadge.label}
                            </span>
                          </div>

                          <p className="text-[10px] text-slate-400 mt-1 truncate">
                            {c.archetype}
                            {isCounterAdv && ' • 🟢有利'}
                            {isCounterDis && ' • 🔴不利'}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={draftMode === 'MANUAL' && !draftComplete}
                  onClick={handleRunGame}
                  className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-sm cursor-pointer"
                >
                  {draftMode === 'MANUAL' && !draftComplete
                    ? 'BAN / PICK を完了してください'
                    : `Game ${gameNumber} 試合開始！`}
                </button>
              </div>
            </>
          ) : (
            (() => {
              const visibleTurns = currentGameResult.turns.slice(0, revealedTurnCount);
              const latestTurn = visibleTurns[visibleTurns.length - 1];
              const cutInEvents =
                latestTurn?.events.filter(
                  (ev) => ev.startsWith('👑') || ev.startsWith('🔷') || ev.startsWith('⚠️')
                ) ?? [];

              return (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-mono text-slate-400">
                        Game {currentGameResult.gameNumber}{' '}
                        {isPlaybackDone
                          ? `結果 (${currentGameResult.durationMinutes}分${
                              currentGameResult.isEarlyWin ? ' / 24分早期決着' : ''
                            }${currentGameResult.isOvertime ? ' / Turn 11延長戦' : ''})`
                          : `進行中 — ${latestTurn?.minuteLabel ?? ''}`}
                      </span>
                      <h3 className="text-lg font-bold text-amber-300 mt-0.5">
                        {isPlaybackDone
                          ? `勝者: ${currentGameResult.winnerSide === 'BLUE' ? homeClub.name : awayClub.name}`
                          : `Turn ${latestTurn?.turn}: ${latestTurn?.title}`}
                      </h3>
                    </div>
                    <div className="flex flex-col text-xs gap-1">
                      <div>
                        <span className="text-sky-400 font-bold">{homeClub.shortName}: </span>
                        {ROLES.map((r) => CHAMPION_MAP[currentGameResult.bluePicks[r]]?.name).join(' / ')}
                      </div>
                      <div>
                        <span className="text-rose-400 font-bold">{awayClub.shortName}: </span>
                        {ROLES.map((r) => CHAMPION_MAP[currentGameResult.redPicks[r]]?.name).join(' / ')}
                      </div>
                    </div>
                  </div>

                  {/* 再生コントロールバー */}
                  {!isPlaybackDone && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <span className="text-xs text-slate-400 font-mono">
                        試合経過を1ターンずつ再生中...
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setIsAutoPlaying((p) => !p)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                        >
                          {isAutoPlaying ? '⏸ 一時停止' : '▶ 自動再生'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedTurnCount((c) =>
                              Math.min(currentGameResult.turns.length, c + 1)
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white cursor-pointer"
                        >
                          次のターン ▶
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAutoPlaying(false);
                            setRevealedTurnCount(currentGameResult.turns.length);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-bold text-amber-300 cursor-pointer"
                        >
                          ⏭ 全ターン表示
                        </button>
                      </div>
                    </div>
                  )}

                  {renderGoldGraph(currentGameResult, revealedTurnCount)}

                  {/* 能力発動カットイン演出 */}
                  {cutInEvents.length > 0 && (
                    <div className="space-y-1.5">
                      {cutInEvents.map((ev, idx) => {
                        const isGold = ev.startsWith('👑');
                        const isRed = ev.startsWith('⚠️');
                        return (
                          <div
                            key={`${latestTurn?.turn}_${idx}`}
                            className={`px-4 py-2.5 rounded-xl border-2 font-bold text-xs shadow-lg flex items-center gap-2.5 animate-pulse ${
                              isGold
                                ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                                : isRed
                                ? 'bg-rose-500/15 border-rose-500 text-rose-200'
                                : 'bg-sky-500/15 border-sky-400 text-sky-200'
                            }`}
                          >
                            <span className="px-2 py-0.5 rounded bg-slate-950/80 text-[10px] font-mono shrink-0">
                              Turn {latestTurn?.turn} 能力発動！
                            </span>
                            <span>{ev}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {[...visibleTurns].reverse().map((t) => (
                      <div key={t.turn} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-amber-300">
                            Turn {t.turn}（{t.minuteLabel}）: {t.title}
                          </span>
                          <span className="text-xs font-mono text-slate-300">
                            スコア {homeClub.shortName} {t.blueScore} - {t.redScore} {awayClub.shortName} | ドラゴン {t.objectives.blueDragons}-{t.objectives.redDragons}
                          </span>
                        </div>
                        <ul className="space-y-0.5 text-xs text-slate-300">
                          {t.events.map((ev, i) => (
                            <li key={i} className={ev.startsWith('👑') ? 'text-amber-300 font-semibold' : ev.startsWith('⚠️') ? 'text-rose-300' : ''}>
                              • {ev}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end pt-1">
                    {!isPlaybackDone ? (
                      <span className="text-xs text-slate-500 font-mono">
                        全ターン終了後に次へ進めます
                      </span>
                    ) : seriesFinished ? (
                      <button
                        type="button"
                        onClick={handleFinishSeries}
                        className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm cursor-pointer"
                      >
                        シリーズ結果を確定して戻る
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleNextGame}
                        className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
                      >
                        Game {gameNumber + 1} ドラフトへ進む
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
