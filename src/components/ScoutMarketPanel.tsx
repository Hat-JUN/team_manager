'use client';

import React, { useMemo, useState } from 'react';
import { REGIONS } from '@/data/regions';
import { Club, Player, RegionId, Role, SeasonPhase } from '@/types/game';

interface ScoutMarketPanelProps {
  club: Club;
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  freeAgentIds: string[];
  scoutPoolIds: string[];
  currentPhase?: SeasonPhase;
  onScoutPlayer: (playerId: string) => void;
  onSignPlayer: (playerId: string, replaceStarterRole?: Role, contractYears?: number) => void;
  onPoachPlayer: (
    playerId: string,
    offerSalary: number,
    replaceStarterRole?: Role,
    contractYears?: number
  ) => void;
}

const STAT_KEYS = ['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const;
type StatKey = (typeof STAT_KEYS)[number];

function getTopStats(p: Player): { key: StatKey; val: number }[] {
  return [...STAT_KEYS]
    .map((key) => ({ key, val: p.stats[key] }))
    .sort((a, b) => b.val - a.val);
}

export default function ScoutMarketPanel({
  club,
  clubs,
  players,
  freeAgentIds,
  scoutPoolIds,
  currentPhase = 'OFFSEASON',
  onScoutPlayer,
  onSignPlayer,
  onPoachPlayer,
}: ScoutMarketPanelProps) {
  const [tab, setTab] = useState<'SCOUT' | 'FA' | 'POACH'>('SCOUT');
  const [poachRegion, setPoachRegion] = useState<RegionId>(club.regionId);
  const [poachRole, setPoachRole] = useState<Role | 'ALL'>('ALL');
  const [poachSort, setPoachSort] = useState<'OVR' | StatKey>('OVR');
  const [contractYears, setContractYears] = useState<number>(2);

  const maxScoutSlots = 2 + Math.floor((club.facilities.SCOUT_NETWORK - 1) * (10 / 7));
  const overseasUnlocked = club.facilities.SCOUT_NETWORK >= 4;

  const poachCandidates = useMemo(() => {
    return Object.values(players)
      .filter((p) => {
        if (!p.clubId || p.clubId === club.id) return false;
        if (p.nationalityRegionId !== poachRegion) return false;
        if (poachRole !== 'ALL' && p.primaryRole !== poachRole) return false;
        return true;
      })
      .sort((a, b) =>
        poachSort === 'OVR' ? b.overall - a.overall : b.stats[poachSort] - a.stats[poachSort]
      )
      .slice(0, 30);
  }, [players, club.id, poachRegion, poachRole, poachSort]);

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

          {p.isScouted || !isAmateur ? (
            <div className="space-y-1">
              {(() => {
                const topStats = getTopStats(p);
                const top1 = topStats[0];
                const top2 = topStats[1];
                return (
                  <p className="text-xs text-slate-300 font-mono flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      OVR: <strong className="text-amber-300">{p.overall}</strong>
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 text-[11px]">
                      最高: <strong>{top1.key} {top1.val}</strong> (次点: {top2.key} {top2.val})
                    </span>
                    {p.isScouted && (
                      <span>
                        ポテンシャル: <strong className="text-emerald-300">{p.potential}</strong>
                      </span>
                    )}
                    <span>年俸: {(p.salaryPerYear ?? 0).toLocaleString()} Cr</span>
                  </p>
                );
              })()}
              <div className="flex flex-wrap gap-1">
                {(p.traits?.blueTraits ?? []).map((t) => (
                  <span key={t} className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/15 text-sky-300">
                    🔷 {t}
                  </span>
                ))}
                {(p.traits?.redTraits ?? []).map((t) => (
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
                onClick={() => onSignPlayer(p.id, p.primaryRole, contractYears)}
                className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                スタメン{contractYears}年契約 ({signingCost.toLocaleString()} Cr)
              </button>
              <button
                type="button"
                onClick={() => onSignPlayer(p.id, undefined, contractYears)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium cursor-pointer"
              >
                控え加入({contractYears}年)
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
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('SCOUT')}
            className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer ${
              tab === 'SCOUT'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            アマチュア発掘 ({Math.min(maxScoutSlots, scoutPoolIds.length)}名)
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
          <button
            type="button"
            onClick={() => setTab('POACH')}
            className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer ${
              tab === 'POACH'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            他クラブ引き抜き移籍
          </button>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <label className="flex items-center gap-1.5 text-slate-200">
            <span>契約年数:</span>
            <select
              value={contractYears}
              onChange={(e) => setContractYears(Number(e.target.value))}
              className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-amber-300 font-bold"
            >
              <option value={1}>1年</option>
              <option value={2}>2年</option>
              <option value={3}>3年</option>
            </select>
          </label>
          <span>
            スカウトネットワーク Lv.{club.facilities.SCOUT_NETWORK}（発掘枠: {maxScoutSlots}名 / 海外:{' '}
            {overseasUnlocked ? '解禁済' : 'Lv.4〜'}）
          </span>
        </div>
      </div>

      {tab === 'POACH' && (
        <div className="space-y-3">
          {currentPhase !== 'OFFSEASON' && (
            <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-700/60 text-xs text-rose-200">
              ⚠️ <strong>シーズン中の強行引き抜きペナルティ適用中</strong>：オフシーズン以外の引き抜きは<strong>違約金2倍（3.0〜4.0倍）・年俸1.30倍要求・ファン人気 -25・チーム疲労 +10</strong> が発生します。
            </div>
          )}
          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(REGIONS) as RegionId[]).map((rid) => {
                const locked = rid !== club.regionId && !overseasUnlocked;
                return (
                  <button
                    key={rid}
                    type="button"
                    disabled={locked}
                    onClick={() => setPoachRegion(rid)}
                    className={`px-2.5 py-1 rounded text-xs font-mono font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      poachRegion === rid
                        ? 'bg-indigo-500 text-white'
                        : 'bg-slate-950 text-slate-300 border border-slate-800'
                    }`}
                  >
                    {rid}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(['ALL', 'TOP', 'JG', 'MID', 'ADC', 'SUP'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setPoachRole(r)}
                  className={`px-2 py-1 rounded text-xs font-mono cursor-pointer ${
                    poachRole === r
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-slate-950 text-slate-400 border border-slate-800'
                  }`}
                >
                  {r}
                </button>
              ))}
              <select
                value={poachSort}
                onChange={(e) => setPoachSort(e.target.value as 'OVR' | StatKey)}
                className="ml-auto px-2 py-1 rounded text-xs font-mono bg-slate-950 text-cyan-300 border border-slate-700 cursor-pointer"
                aria-label="並び替え基準"
              >
                <option value="OVR">並び替え: OVR順</option>
                {STAT_KEYS.map((k) => (
                  <option key={k} value={k}>
                    並び替え: {k} 高い順
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            {poachCandidates.map((p) => {
              const seller = clubs[p.clubId!];
              const isOffseason = currentPhase === 'OFFSEASON';
              const baseMult = club.clubPrestige >= (seller?.clubPrestige ?? 50) ? 1.5 : 2.0;
              const mult = isOffseason ? baseMult : baseMult * 2.0;
              const buyout = Math.round(Math.max(1, p.contractYearsLeft) * p.salaryPerYear * mult);
              const offerSalary = Math.round(p.salaryPerYear * (isOffseason ? 1.2 : 1.3));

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
                      {p.isStarPlayer && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          STAR
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        [{seller?.shortName}] Tier {seller?.tier} / {p.age}歳
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 font-mono flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        OVR: <strong className="text-amber-300">{p.overall}</strong>
                      </span>
                      {(() => {
                        const topStats = getTopStats(p);
                        const top1 = topStats[0];
                        const top2 = topStats[1];
                        return (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 text-[11px]">
                            最高: <strong>{top1.key} {top1.val}</strong> (次点: {top2.key} {top2.val})
                          </span>
                        );
                      })()}
                      <span>
                        現年俸: {p.salaryPerYear.toLocaleString()} Cr (残{p.contractYearsLeft}年)
                      </span>
                      <span>
                        違約金目安: <strong className="text-rose-300">{buyout.toLocaleString()} Cr</strong>
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPoachPlayer(p.id, offerSalary, p.primaryRole, contractYears)}
                    className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    引き抜きオファー ({contractYears}年 / 年俸 {offerSalary.toLocaleString()} Cr)
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab !== 'POACH' && (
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
      )}
    </div>
  );
}
