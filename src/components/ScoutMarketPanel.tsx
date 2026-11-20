'use client';

import React, { useState } from 'react';
import { Club, Player, Role } from '@/types/game';

interface ScoutMarketPanelProps {
  club: Club;
  players: Record<string, Player>;
  freeAgentIds: string[];
  scoutPoolIds: string[];
  onScoutPlayer: (playerId: string) => void;
  onSignPlayer: (playerId: string, replaceStarterRole?: Role) => void;
}

export default function ScoutMarketPanel({
  club,
  players,
  freeAgentIds,
  scoutPoolIds,
  onScoutPlayer,
  onSignPlayer,
}: ScoutMarketPanelProps) {
  const [tab, setTab] = useState<'SCOUT' | 'FA'>('SCOUT');

  const maxScoutSlots = 2 + Math.floor((club.facilities.SCOUT_NETWORK - 1) * (10 / 7));

  const renderPlayerRow = (p: Player, isAmateur: boolean) => {
    const signingCost = Math.round(p.salaryPerYear * 0.25);

    return (
      <div
        key={p.id}
        className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 text-xs font-mono font-bold rounded bg-slate-800 text-amber-300">
              {p.primaryRole}
            </span>
            <span className="font-bold text-white">{p.name}</span>
            <span className="text-xs text-slate-400">
              ({p.age}歳 / {p.nationalityRegionId})
            </span>
          </div>

          {p.isScouted ? (
            <div className="space-y-1">
              <p className="text-xs text-slate-300 font-mono">
                OVR: <strong className="text-amber-300">{p.overall}</strong> / ポテンシャル:{' '}
                <strong className="text-emerald-300">{p.potential}</strong> / 年俸:{' '}
                {p.salaryPerYear.toLocaleString()} Cr
              </p>
              <div className="flex flex-wrap gap-1">
                {p.traits.blueTraits.map((t) => (
                  <span key={t} className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/15 text-sky-300">
                    🔷 {t}
                  </span>
                ))}
                {p.traits.redTraits.map((t) => (
                  <span key={t} className="px-1.5 py-0.5 text-[10px] rounded bg-rose-500/15 text-rose-300">
                    🟥 {t}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 italic">
              【未調査の霧】スカウト調査（500 Cr）で正確な能力値・ポテンシャル・隠れ赤特が判明します。
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAmateur && !p.isScouted ? (
            <button
              type="button"
              onClick={() => onScoutPlayer(p.id)}
              className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              調査する (500 Cr)
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onSignPlayer(p.id, p.primaryRole)}
                className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                スタメン契約 ({signingCost.toLocaleString()} Cr)
              </button>
              <button
                type="button"
                onClick={() => onSignPlayer(p.id, undefined)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium cursor-pointer"
              >
                控え加入
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('SCOUT')}
            className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer ${
              tab === 'SCOUT'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            アマチュア・原石発掘 ({Math.min(maxScoutSlots, scoutPoolIds.length)}名表示)
          </button>
          <button
            type="button"
            onClick={() => setTab('FA')}
            className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer ${
              tab === 'FA'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            国内FA市場 ({freeAgentIds.length}名)
          </button>
        </div>
        <span className="text-xs text-slate-400">
          スカウトネットワーク Lv.{club.facilities.SCOUT_NETWORK}（発掘枠: {maxScoutSlots}名）
        </span>
      </div>

      <div className="space-y-3">
        {tab === 'SCOUT'
          ? scoutPoolIds
              .slice(0, maxScoutSlots)
              .map((id) => players[id])
              .filter(Boolean)
              .map((p) => renderPlayerRow(p, true))
          : freeAgentIds
              .map((id) => players[id])
              .filter(Boolean)
              .map((p) => renderPlayerRow(p, false))}
      </div>
    </div>
  );
}
