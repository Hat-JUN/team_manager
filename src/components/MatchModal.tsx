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
  Player,
  Role,
  ScheduledMatch,
  SingleGameResult,
} from '@/types/game';

interface MatchModalProps {
  match: ScheduledMatch;
  homeClub: Club;
  awayClub: Club;
  playerClubId: string;
  players: Record<string, Player>;
  onCompleteSeries: (
    matchId: string,
    winnerClubId: string,
    homeScore: number,
    awayScore: number
  ) => void;
  onClose: () => void;
}

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export default function MatchModal({
  match,
  homeClub,
  awayClub,
  playerClubId,
  players,
  onCompleteSeries,
  onClose,
}: MatchModalProps) {
  const playerIsHome = homeClub.id === playerClubId;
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

  // 手動ドラフト用 state
  const [manualBans, setManualBans] = useState<string[]>([]);
  const [manualPicks, setManualPicks] = useState<Partial<Record<Role, string>>>({});
  const [activePickRole, setActivePickRole] = useState<Role>('TOP');

  // 試合結果表示用
  const [currentGameResult, setCurrentGameResult] = useState<SingleGameResult | null>(null);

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

  const lockedSet = useMemo(() => new Set(fearlessLocked), [fearlessLocked]);
  const usedInManual = useMemo(() => {
    const s = new Set<string>(lockedSet);
    manualBans.forEach((id) => s.add(id));
    Object.values(manualPicks).forEach((id) => {
      if (id) s.add(id);
    });
    return s;
  }, [lockedSet, manualBans, manualPicks]);

  const allManualPicked = ROLES.every((r) => Boolean(manualPicks[r]));

  const toggleBan = (champId: string) => {
    if (manualBans.includes(champId)) {
      setManualBans(manualBans.filter((id) => id !== champId));
    } else if (manualBans.length < 5) {
      setManualBans([...manualBans, champId]);
    }
  };

  const selectPick = (role: Role, champId: string) => {
    setManualPicks((prev) => ({ ...prev, [role]: champId }));
    const nextIdx = ROLES.indexOf(role) + 1;
    if (nextIdx < ROLES.length) {
      setActivePickRole(ROLES[nextIdx]);
    }
  };

  const handleRunGame = () => {
    const isGame7Blind = Boolean(match.isBlindPickGame7 && gameNumber === 7);

    // 敵チームのドラフトはオート生成
    const autoDraft = runAutoDraft({
      blueRoster: homeRoster,
      redRoster: awayRoster,
      fearlessLockedIds: match.isHardFearless && !isGame7Blind ? fearlessLocked : [],
      isBlindPickGame7: isGame7Blind,
      bluePreferredArchetype:
        playerIsHome && preferredArch !== 'AUTO' ? preferredArch : undefined,
      redPreferredArchetype:
        !playerIsHome && preferredArch !== 'AUTO' ? preferredArch : undefined,
    });

    let bluePicks = autoDraft.bluePicks;
    let redPicks = autoDraft.redPicks;

    if (draftMode === 'MANUAL' && allManualPicked) {
      const pPicks = manualPicks as Record<Role, string>;
      if (playerIsHome) bluePicks = pPicks;
      else redPicks = pPicks;
    }

    const result = simulateSingleGame({
      gameNumber,
      blueClub: homeClub,
      redClub: awayClub,
      blueRoster: homeRoster,
      redRoster: awayRoster,
      bluePicks,
      redPicks,
      isPlayoffOrInternational: match.format === 'Bo5' || match.format === 'Bo7',
      isFinalGameOfSeries:
        homeScore === winsNeeded - 1 && awayScore === winsNeeded - 1,
      isHardFearless: match.isHardFearless,
    });

    setCurrentGameResult(result);
    if (result.winnerSide === 'BLUE') {
      setHomeScore((s) => s + 1);
    } else {
      setAwayScore((s) => s + 1);
    }

    if (match.isHardFearless) {
      const newlyUsed: string[] = [];
      for (const r of ROLES) {
        newlyUsed.push(bluePicks[r], redPicks[r]);
      }
      setFearlessLocked((prev) => Array.from(new Set([...prev, ...newlyUsed])));
    }
  };

  const handleNextGame = () => {
    setGameNumber((g) => g + 1);
    setManualBans([]);
    setManualPicks({});
    setActivePickRole('TOP');
    setCurrentGameResult(null);
  };

  const handleFinishSeries = () => {
    const winnerId = homeScore >= awayScore ? homeClub.id : awayClub.id;
    onCompleteSeries(match.id, winnerId, homeScore, awayScore);
  };

  const roleCandidates = useMemo(
    () => getChampionsForRole(activePickRole),
    [activePickRole]
  );

  // ゴールド差SVGグラフ座標計算
  const renderGoldGraph = (res: SingleGameResult) => {
    const width = 520;
    const height = 140;
    const padX = 36;
    const padY = 20;
    const maxAbs = Math.max(
      3000,
      ...res.turns.map((t) => Math.abs(t.goldDiff))
    );
    const points = res.turns.map((t, idx) => {
      const x =
        padX +
        (idx / Math.max(1, res.turns.length - 1)) * (width - padX * 2);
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
          <line
            x1={padX}
            y1={height / 2}
            x2={width - padX}
            y2={height / 2}
            stroke="#334155"
            strokeDasharray="4 4"
          />
          <polyline
            fill="none"
            stroke="#f59e0b"
            strokeWidth="3"
            points={polyline}
          />
          {points.map((p) => (
            <g key={p.turn}>
              <circle
                cx={p.x}
                cy={p.y}
                r="4.5"
                fill={p.goldDiff >= 0 ? '#38bdf8' : '#fb7185'}
              />
              <text
                x={p.x}
                y={height - 4}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="10"
              >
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
        {/* ヘッダー */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-amber-400">
              {match.competitionName} ({match.format}
              {match.isHardFearless ? ' / ハードフィアレス' : ''})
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
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                後で行う
              </button>
            )}
          </div>
        </div>

        {/* コンテンツ */}
        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-6">
          {!currentGameResult ? (
            <>
              {/* ドラフトモード切替 & 戦術分析ラボ予測 */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDraftMode('MANUAL')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                      draftMode === 'MANUAL'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    完全手動指揮モード
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftMode('AUTO')}
                    className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                      draftMode === 'AUTO'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    オートドラフトモード
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs">
                  <span className="px-2.5 py-1 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono">
                    戦術ラボ予測率: {Math.round(15 + (playerClub.facilities.TACTICAL_LAB - 1) * (83 / 7))}%
                  </span>
                  {match.isHardFearless && fearlessLocked.length > 0 && (
                    <span className="text-rose-300">
                      🔒 フィアレス封印中: {fearlessLocked.length}体
                    </span>
                  )}
                </div>
              </div>

              {/* 相手得意ピック予想バー */}
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs flex flex-wrap items-center gap-3">
                <span className="font-bold text-sky-300">相手 ({enemyClub.shortName}) 注目ピック予想:</span>
                {ROLES.map((r) => {
                  const ep = enemyRoster[r];
                  const topEntry = Object.values(ep.masteries).sort((a, b) => {
                    const order = { GOD: 4, DOUBLE_O: 3, SINGLE_O: 2, NONE: 1, CROSS: 0 };
                    return order[b.rank] - order[a.rank];
                  })[0];
                  const champ = topEntry ? CHAMPION_MAP[topEntry.championId] : null;
                  return (
                    <span key={r} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                      <strong className="text-slate-400">{r}:</strong>{' '}
                      {champ ? `${champ.name} (${topEntry.rank === 'GOD' ? '神域' : topEntry.rank === 'DOUBLE_O' ? '◎' : '○'})` : '不明'}
                    </span>
                  );
                })}
              </div>

              {draftMode === 'AUTO' ? (
                <div className="p-5 rounded-xl bg-slate-950 border border-slate-800 space-y-4">
                  <p className="text-sm text-slate-200 font-semibold">
                    チーム構成方針を選択してAIにドラフトを委任します
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPreferredArch('AUTO')}
                      className={`px-3 py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                        preferredArch === 'AUTO'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700'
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
                          preferredArch === arch
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 text-slate-300 border-slate-700'
                        }`}
                      >
                        {ARCHETYPE_LABELS[arch]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* ロール別ピック状況 */}
                  <div className="grid grid-cols-5 gap-2">
                    {ROLES.map((r) => {
                      const pickedId = manualPicks[r];
                      const pickedChamp = pickedId ? CHAMPION_MAP[pickedId] : null;
                      const p = playerRoster[r];
                      const mastery = pickedId ? p.masteries[pickedId]?.rank : undefined;

                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setActivePickRole(r)}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                            activePickRole === r
                              ? 'bg-amber-500/15 border-amber-400'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex justify-between items-center text-[11px] font-mono">
                            <span className="text-amber-300 font-bold">{r}</span>
                            <span className="text-slate-400">{p.name}</span>
                          </div>
                          <p className="text-xs font-bold text-white mt-1 truncate">
                            {pickedChamp ? pickedChamp.name : '未選択'}
                          </p>
                          {pickedChamp && (
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {pickedChamp.archetype} {mastery ? `[${mastery}]` : ''}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* BAN選択 (任意5体まで) */}
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold text-rose-300">
                        BAN指定 ({manualBans.length}/5) — クリックで解除
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {manualBans.map((bid) => (
                          <button
                            key={bid}
                            type="button"
                            onClick={() => toggleBan(bid)}
                            className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-rose-200 text-[11px] cursor-pointer"
                          >
                            ✕ {CHAMPION_MAP[bid]?.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* チャンピオン選択グリッド */}
                  <div>
                    <p className="text-xs text-slate-400 mb-2">
                      <strong className="text-amber-300">{activePickRole}</strong> 対応チャンピオン一覧（クリックでPICK / 右端ボタンでBAN）
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                      {roleCandidates.map((c) => {
                        const isLocked = lockedSet.has(c.id);
                        const isPicked = Object.values(manualPicks).includes(c.id);
                        const isBanned = manualBans.includes(c.id);
                        const disabled = isLocked || isPicked || isBanned;
                        const mastery = playerRoster[activePickRole].masteries[c.id]?.rank;

                        return (
                          <div
                            key={c.id}
                            className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                              disabled
                                ? 'bg-slate-950/40 border-slate-800/50 opacity-45'
                                : 'bg-slate-950 border-slate-800 hover:border-amber-400/60'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => selectPick(activePickRole, c.id)}
                              className="text-left flex-1 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-xs text-white">
                                  {c.name}
                                </span>
                                {c.isFlex && (
                                  <span className="text-[9px] px-1 rounded bg-purple-500/20 text-purple-300">
                                    FLEX
                                  </span>
                                )}
                                {mastery && (
                                  <span className="text-[10px] px-1 rounded bg-amber-500/20 text-amber-300 font-bold">
                                    {mastery === 'GOD' ? '神域' : mastery === 'DOUBLE_O' ? '◎' : mastery === 'SINGLE_O' ? '○' : '×'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                {c.archetype} / {c.spike}
                              </p>
                            </button>
                            <button
                              type="button"
                              disabled={disabled || manualBans.length >= 5}
                              onClick={() => toggleBan(c.id)}
                              className="px-2 py-1 rounded bg-rose-950 hover:bg-rose-800 text-rose-200 text-[10px] border border-rose-800 disabled:opacity-30 cursor-pointer"
                            >
                              BAN
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={draftMode === 'MANUAL' && !allManualPicked}
                  onClick={handleRunGame}
                  className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-sm cursor-pointer transition-all"
                >
                  {draftMode === 'MANUAL' && !allManualPicked
                    ? '全5ロールのチャンピオンを選択してください'
                    : `Game ${gameNumber} 試合開始！`}
                </button>
              </div>
            </>
          ) : (
            /* 試合結果 & 実況ログ表示 */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-mono text-slate-400">
                    Game {currentGameResult.gameNumber} 結果 ({currentGameResult.durationMinutes}分
                    {currentGameResult.isEarlyWin ? ' / 25分早期決着' : ''}
                    {currentGameResult.isOvertime ? ' / Turn 6延長戦' : ''})
                  </span>
                  <h3 className="text-lg font-bold text-amber-300 mt-0.5">
                    勝者:{' '}
                    {currentGameResult.winnerSide === 'BLUE'
                      ? homeClub.name
                      : awayClub.name}
                  </h3>
                </div>
                <div className="flex gap-4 text-xs">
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

              {/* ターン別実況ログ */}
              <div className="space-y-2.5">
                {currentGameResult.turns.map((t) => (
                  <div
                    key={t.turn}
                    className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5"
                  >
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
