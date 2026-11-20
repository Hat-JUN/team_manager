'use client';

import React, { useMemo, useState } from 'react';
import {
  ARCHETYPE_LABELS,
  CHAMPIONS,
  CHAMPION_MAP,
  getChampionsForRole,
} from '@/data/champions';
import { runAutoDraft } from '@/engine/draftEngine';
import { simulateSingleGame } from '@/engine/matchEngine';
import {
  Archetype,
  Club,
  PatchMeta,
  Player,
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

const PICK_SEQUENCE: { side: 'BLUE' | 'RED'; label: string }[] = [
  { side: 'BLUE', label: 'B1' },
  { side: 'RED', label: 'R1' },
  { side: 'RED', label: 'R2' },
  { side: 'BLUE', label: 'B2' },
  { side: 'BLUE', label: 'B3' },
  { side: 'RED', label: 'R3' },
  { side: 'RED', label: 'R4' },
  { side: 'BLUE', label: 'B4' },
  { side: 'BLUE', label: 'B5' },
  { side: 'RED', label: 'R5' },
];

export default function MatchModal({
  match,
  homeClub,
  awayClub,
  playerClubId,
  players,
  staffMap,
  currentPatch,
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

  // 交互ターン制手動ドラフト state
  const [phase, setPhase] = useState<'BAN' | 'PICK'>('BAN');
  const [playerBans, setPlayerBans] = useState<string[]>([]);
  const [enemyBans, setEnemyBans] = useState<string[]>([]);
  const [bluePicks, setBluePicks] = useState<Partial<Record<Role, string>>>({});
  const [redPicks, setRedPicks] = useState<Partial<Record<Role, string>>>({});
  const [pickStepIndex, setPickStepIndex] = useState(0);
  const [activePickRole, setActivePickRole] = useState<Role>('TOP');

  const [currentGameResult, setCurrentGameResult] = useState<SingleGameResult | null>(null);
  const [lastPlayerPicks, setLastPlayerPicks] = useState<Partial<Record<Role, string>>>({});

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

  const lockedSet = useMemo(() => new Set(isGame7Blind ? [] : fearlessLocked), [fearlessLocked, isGame7Blind]);
  const unavailableSet = useMemo(() => {
    const s = new Set<string>(lockedSet);
    playerBans.forEach((id) => s.add(id));
    enemyBans.forEach((id) => s.add(id));
    Object.values(bluePicks).forEach((id) => id && s.add(id));
    Object.values(redPicks).forEach((id) => id && s.add(id));
    return s;
  }, [lockedSet, playerBans, enemyBans, bluePicks, redPicks]);

  const playerPicks = playerIsHome ? bluePicks : redPicks;
  const enemyPicks = playerIsHome ? redPicks : bluePicks;

  const advanceAIUntilPlayerTurn = (
    startIdx: number,
    currBlue: Partial<Record<Role, string>>,
    currRed: Partial<Record<Role, string>>,
    usedIds: Set<string>
  ) => {
    let idx = startIdx;
    const nextBlue = { ...currBlue };
    const nextRed = { ...currRed };

    while (idx < PICK_SEQUENCE.length && PICK_SEQUENCE[idx].side !== playerSide) {
      const targetEnemyMap = playerIsHome ? nextRed : nextBlue;
      const openRole = ROLES.find((r) => !targetEnemyMap[r]) ?? 'TOP';
      const candidates = CHAMPIONS.filter(
        (c) => c.roles.includes(openRole) && !usedIds.has(c.id)
      );
      candidates.sort((a, b) => {
        const ra = enemyRoster[openRole].masteries[a.id]?.rank;
        const rb = enemyRoster[openRole].masteries[b.id]?.rank;
        const val = (rk?: string) => (rk === 'GOD' ? 4 : rk === 'DOUBLE_O' ? 3 : rk === 'SINGLE_O' ? 2 : rk === 'CROSS' ? 0 : 1);
        return val(rb) - val(ra);
      });
      const chosen = candidates[0] ?? CHAMPIONS.find((c) => !usedIds.has(c.id))!;
      usedIds.add(chosen.id);
      targetEnemyMap[openRole] = chosen.id;
      idx++;
    }

    setBluePicks(nextBlue);
    setRedPicks(nextRed);
    setPickStepIndex(idx);

    // 次に開いているプレイヤーロールを自動選択
    const pMap = playerIsHome ? nextBlue : nextRed;
    const nextOpenRole = ROLES.find((r) => !pMap[r]);
    if (nextOpenRole) setActivePickRole(nextOpenRole);
  };

  const handleToggleBan = (champId: string) => {
    if (playerBans.includes(champId)) {
      setPlayerBans(playerBans.filter((id) => id !== champId));
    } else if (playerBans.length < 5) {
      setPlayerBans([...playerBans, champId]);
    }
  };

  const handleConfirmBans = () => {
    // AIが5BANを実行してPICKフェーズへ
    const used = new Set<string>([...lockedSet, ...playerBans]);
    const aiBans: string[] = [];
    for (const r of ROLES) {
      if (aiBans.length >= 5) break;
      const godOrDouble = Object.values(playerRoster[r].masteries).find(
        (m) => (m.rank === 'GOD' || m.rank === 'DOUBLE_O') && !used.has(m.championId)
      );
      if (godOrDouble) {
        used.add(godOrDouble.championId);
        aiBans.push(godOrDouble.championId);
      }
    }
    for (const c of CHAMPIONS) {
      if (aiBans.length >= 5) break;
      if (!used.has(c.id)) {
        used.add(c.id);
        aiBans.push(c.id);
      }
    }
    setEnemyBans(aiBans);
    setPhase('PICK');
    advanceAIUntilPlayerTurn(0, {}, {}, used);
  };

  const handleSelectPick = (champId: string) => {
    if (pickStepIndex >= PICK_SEQUENCE.length) return;
    if (playerPicks[activePickRole]) return;

    const nextBlue = { ...bluePicks };
    const nextRed = { ...redPicks };
    if (playerIsHome) nextBlue[activePickRole] = champId;
    else nextRed[activePickRole] = champId;

    const used = new Set(unavailableSet);
    used.add(champId);

    advanceAIUntilPlayerTurn(pickStepIndex + 1, nextBlue, nextRed, used);
  };

  const allManualPicked =
    ROLES.every((r) => Boolean(bluePicks[r])) &&
    ROLES.every((r) => Boolean(redPicks[r]));

  const handleRunGame = () => {
    let finalBluePicks: Record<Role, string>;
    let finalRedPicks: Record<Role, string>;

    if (draftMode === 'MANUAL' && allManualPicked) {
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
    });

    setCurrentGameResult(result);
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
    setPhase('BAN');
    setPlayerBans([]);
    setEnemyBans([]);
    setBluePicks({});
    setRedPicks({});
    setPickStepIndex(0);
    setActivePickRole('TOP');
    setCurrentGameResult(null);
  };

  const handleFinishSeries = () => {
    const winnerId = homeScore >= awayScore ? homeClub.id : awayClub.id;
    onCompleteSeries(match.id, winnerId, homeScore, awayScore, lastPlayerPicks);
  };

  const roleCandidates = useMemo(
    () => (phase === 'BAN' ? CHAMPIONS : getChampionsForRole(activePickRole)),
    [phase, activePickRole]
  );

  const renderGoldGraph = (res: SingleGameResult) => {
    const width = 520;
    const height = 140;
    const padX = 36;
    const padY = 20;
    const maxAbs = Math.max(3000, ...res.turns.map((t) => Math.abs(t.goldDiff)));
    const points = res.turns.map((t, idx) => {
      const x = padX + (idx / Math.max(1, res.turns.length - 1)) * (width - padX * 2);
      const y = height / 2 - (t.goldDiff / maxAbs) * (height / 2 - padY);
      return { x, y, turn: t.turn, goldDiff: t.goldDiff };
    });
    const polyline = points.map((p) => `${p.x},${p.y}`).join(' ');

    return (
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
        <div className="flex justify-between text-[11px] text-slate-400 mb-1">
          <span>{homeClub.shortName} 有利 (+Gold)</span>
          <span className="font-semibold text-slate-200">ゴールド差推移グラフ</span>
          <span>{awayClub.shortName} 有利 (-Gold)</span>
        </div>
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36">
          <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#334155" strokeDasharray="4 4" />
          <polyline fill="none" stroke="#f59e0b" strokeWidth="3" points={polyline} />
          {points.map((p) => (
            <g key={p.turn}>
              <circle cx={p.x} cy={p.y} r="4.5" fill={p.goldDiff >= 0 ? '#38bdf8' : '#fb7185'} />
              <text x={p.x} y={height - 4} textAnchor="middle" fill="#94a3b8" fontSize="10">
                T{p.turn}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="max-w-5xl w-full bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden my-6">
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-amber-400">
              {match.competitionName} ({match.format}
              {match.isHardFearless ? ' / ハードフィアレス' : ''}
              {isGame7Blind ? ' / Game 7 ブラインドピック' : ''})
            </p>
            <h2 className="text-xl font-bold text-white flex items-center gap-3 mt-0.5">
              <span>{homeClub.name}</span>
              <span className="px-3 py-0.5 rounded bg-slate-800 font-mono text-amber-300">
                {homeScore} - {awayScore}
              </span>
              <span>{awayClub.name}</span>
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

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-5">
          {!currentGameResult ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftMode('MANUAL')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                      draftMode === 'MANUAL' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    交互ターン制 手動ドラフト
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

                <div className="flex items-center gap-3 text-xs">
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
                <div className="space-y-4">
                  {/* 両チーム状況パネル */}
                  <div className="grid md:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-slate-950 border border-sky-500/30 space-y-2">
                      <p className="text-xs font-bold text-sky-300">自軍 ({playerClub.shortName})</p>
                      <div className="grid grid-cols-5 gap-1.5">
                        {ROLES.map((r) => {
                          const cid = playerPicks[r];
                          const champ = cid ? CHAMPION_MAP[cid] : null;
                          return (
                            <button
                              key={r}
                              type="button"
                              disabled={phase === 'BAN'}
                              onClick={() => setActivePickRole(r)}
                              className={`p-2 rounded border text-left text-[11px] cursor-pointer ${
                                phase === 'PICK' && activePickRole === r
                                  ? 'border-amber-400 bg-amber-500/15'
                                  : 'border-slate-800 bg-slate-900'
                              }`}
                            >
                              <div className="font-mono font-bold text-amber-300">{r}</div>
                              <div className="truncate text-white mt-0.5">{champ ? champ.name : '---'}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 border border-rose-500/30 space-y-2">
                      <p className="text-xs font-bold text-rose-300">相手 ({enemyClub.shortName})</p>
                      <div className="grid grid-cols-5 gap-1.5">
                        {ROLES.map((r) => {
                          const cid = enemyPicks[r];
                          const champ = cid ? CHAMPION_MAP[cid] : null;
                          return (
                            <div key={r} className="p-2 rounded border border-slate-800 bg-slate-900 text-[11px]">
                              <div className="font-mono font-bold text-rose-300">{r}</div>
                              <div className="truncate text-white mt-0.5">{champ ? champ.name : '---'}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {phase === 'BAN' ? (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-rose-300">BAN選択 ({playerBans.length}/5):</span>
                        {playerBans.map((bid) => (
                          <button
                            key={bid}
                            type="button"
                            onClick={() => handleToggleBan(bid)}
                            className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs cursor-pointer"
                          >
                            ✕ {CHAMPION_MAP[bid]?.name}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleConfirmBans}
                        className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                      >
                        BAN確定して交互PICKへ →
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-amber-300 font-bold">
                        {allManualPicked
                          ? '✅ 両チーム全ピック完了！試合を開始できます'
                          : `現在 ${activePickRole} ロールのピックを選択してください (${PICK_SEQUENCE[pickStepIndex]?.label ?? ''})`}
                      </span>
                      <span className="text-slate-400">
                        相手BAN: {enemyBans.map((id) => CHAMPION_MAP[id]?.name).join(', ')}
                      </span>
                    </div>
                  )}

                  {/* チャンピオン選択グリッド */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-60 overflow-y-auto pr-1">
                    {roleCandidates.map((c) => {
                      const isDisabled = unavailableSet.has(c.id);
                      const isBannedByMe = playerBans.includes(c.id);
                      const mastery = phase === 'PICK' ? playerRoster[activePickRole].masteries[c.id]?.rank : undefined;
                      const enemyPickId = phase === 'PICK' ? enemyPicks[activePickRole] : undefined;
                      const isCounterAdv = enemyPickId && c.advantageAgainstId === enemyPickId;
                      const isCounterDis = enemyPickId && c.disadvantageAgainstId === enemyPickId;
                      const isMetaBuff = currentPatch?.buffedChampionIds.includes(c.id);
                      const isMetaNerf = currentPatch?.nerfedChampionIds.includes(c.id);

                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={phase === 'PICK' ? isDisabled || Boolean(playerPicks[activePickRole]) : isDisabled && !isBannedByMe}
                          onClick={() => (phase === 'BAN' ? handleToggleBan(c.id) : handleSelectPick(c.id))}
                          className={`p-2 rounded-lg border text-left transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                            isBannedByMe
                              ? 'bg-rose-950/60 border-rose-500'
                              : isCounterAdv
                              ? 'bg-emerald-950/40 border-emerald-500/70'
                              : isCounterDis
                              ? 'bg-rose-950/30 border-rose-500/50'
                              : 'bg-slate-950 border-slate-800 hover:border-amber-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-xs text-white truncate">
                              {isMetaBuff && '🔥'}
                              {isMetaNerf && '❄️'}
                              {c.name}
                            </span>
                            {mastery && (
                              <span className="text-[10px] px-1 rounded bg-amber-500/20 text-amber-300 font-bold">
                                {mastery === 'GOD' ? '神域' : mastery === 'DOUBLE_O' ? '◎' : mastery === 'SINGLE_O' ? '○' : '×'}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            {c.archetype} / {c.spike}
                            {isMetaBuff && ' 🔥META'}
                            {isMetaNerf && ' ❄️NERF'}
                            {isCounterAdv && ' 🟢有利'}
                            {isCounterDis && ' 🔴不利'}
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
                  disabled={draftMode === 'MANUAL' && !allManualPicked}
                  onClick={handleRunGame}
                  className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-sm cursor-pointer"
                >
                  {draftMode === 'MANUAL' && !allManualPicked
                    ? '全5ロールのピックを完了してください'
                    : `Game ${gameNumber} 試合開始！`}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-mono text-slate-400">
                    Game {currentGameResult.gameNumber} 結果 ({currentGameResult.durationMinutes}分
                    {currentGameResult.isEarlyWin ? ' / 25分早期決着' : ''}
                    {currentGameResult.isOvertime ? ' / Turn 6延長戦' : ''})
                  </span>
                  <h3 className="text-lg font-bold text-amber-300 mt-0.5">
                    勝者: {currentGameResult.winnerSide === 'BLUE' ? homeClub.name : awayClub.name}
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

              {renderGoldGraph(currentGameResult)}

              <div className="space-y-2.5">
                {currentGameResult.turns.map((t) => (
                  <div key={t.turn} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-300">
                        Turn {t.turn}（{t.minuteLabel}）: {t.title}
                      </span>
                      <span className="text-xs font-mono text-slate-300">
                        スコア {homeClub.shortName} {t.blueScore} - {t.redScore} {awayClub.shortName} | ドラゴン {t.objectives.blueDragons}-{t.objectives.redDragons}
                      </span>
                    </div>
                    <ul className="space-y-1 text-xs text-slate-300">
                      {t.events.map((ev, i) => (
                        <li key={i} className={ev.startsWith('👑') ? 'text-amber-300 font-semibold' : ev.startsWith('⚠️') ? 'text-rose-300' : ''}>
                          • {ev}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="flex justify-end pt-2">
                {seriesFinished ? (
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
          )}
        </div>
      </div>
    </div>
  );
}
