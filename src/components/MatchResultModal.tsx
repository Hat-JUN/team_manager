'use client';

import React, { useState } from 'react';
import { CHAMPION_MAP } from '@/data/champions';
import { SeriesSimulationResult } from '@/engine/matchEngine';
import { Club, Role, ScheduledMatch, SingleGameResult } from '@/types/game';

interface MatchResultModalProps {
  match: ScheduledMatch;
  homeClub: Club;
  awayClub: Club;
  result: SeriesSimulationResult;
  onClose: () => void;
}

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

export default function MatchResultModal({
  match,
  homeClub,
  awayClub,
  result,
  onClose,
}: MatchResultModalProps) {
  const [selectedGameIdx, setSelectedGameIdx] = useState(0);
  const game = result.games[selectedGameIdx] ?? result.games[0];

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
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="max-w-4xl w-full bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden my-6">
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-amber-400">
              お任せドラフト結果 — {match.competitionName} ({match.format})
            </p>
            <h2 className="text-xl font-bold text-white flex items-center gap-3 mt-0.5">
              <span className="text-sky-300">{homeClub.name}</span>
              <span className="px-3 py-0.5 rounded bg-slate-800 font-mono text-amber-300">
                {result.homeScore} - {result.awayScore}
              </span>
              <span className="text-rose-300">{awayClub.name}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            閉じる
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-4">
          {/* Game 切り替えタブ */}
          <div className="flex flex-wrap gap-2">
            {result.games.map((g, idx) => (
              <button
                key={g.gameNumber}
                type="button"
                onClick={() => setSelectedGameIdx(idx)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold font-mono cursor-pointer ${
                  selectedGameIdx === idx
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Game {g.gameNumber} ({g.winnerSide === 'BLUE' ? homeClub.shortName : awayClub.shortName}勝)
              </button>
            ))}
          </div>

          {game && (
            <>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-mono text-slate-400">
                    Game {game.gameNumber} ({game.durationMinutes}分
                    {game.isEarlyWin ? ' / 25分早期決着' : ''}
                    {game.isOvertime ? ' / Turn 6延長戦' : ''})
                  </span>
                  <h3 className="text-base font-bold text-amber-300 mt-0.5">
                    勝者: {game.winnerSide === 'BLUE' ? homeClub.name : awayClub.name}
                  </h3>
                </div>
                <div className="flex flex-col text-xs gap-1">
                  <div>
                    <span className="text-sky-400 font-bold">{homeClub.shortName}: </span>
                    {ROLES.map((r) => CHAMPION_MAP[game.bluePicks[r]]?.name).join(' / ')}
                  </div>
                  <div>
                    <span className="text-rose-400 font-bold">{awayClub.shortName}: </span>
                    {ROLES.map((r) => CHAMPION_MAP[game.redPicks[r]]?.name).join(' / ')}
                  </div>
                </div>
              </div>

              {renderGoldGraph(game)}

              <div className="space-y-2.5">
                {game.turns.map((t) => (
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
                        <li
                          key={i}
                          className={
                            ev.startsWith('👑')
                              ? 'text-amber-300 font-semibold'
                              : ev.startsWith('⚠️')
                              ? 'text-rose-300'
                              : ''
                          }
                        >
                          • {ev}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
