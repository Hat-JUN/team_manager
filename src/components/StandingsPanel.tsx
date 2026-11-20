'use client';

import React, { useState } from 'react';
import { REGIONS } from '@/data/regions';
import { Club, RegionId, ScheduledMatch, TournamentRecord } from '@/types/game';

interface StandingsPanelProps {
  clubs: Record<string, Club>;
  playerClubId: string;
  playerRegionId: RegionId;
  schedule?: ScheduledMatch[];
  tournamentHistory?: TournamentRecord[];
}

export default function StandingsPanel({
  clubs,
  playerClubId,
  playerRegionId,
  schedule = [],
  tournamentHistory = [],
}: StandingsPanelProps) {
  const playerClub = clubs[playerClubId];
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(playerRegionId);
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3>(playerClub.tier);

  const filteredClubs = Object.values(clubs)
    .filter((c) => c.regionId === selectedRegion && c.tier === selectedTier)
    .sort((a, b) => {
      if (b.splitWins !== a.splitWins) return b.splitWins - a.splitWins;
      if (b.splitGameDiff !== a.splitGameDiff) return b.splitGameDiff - a.splitGameDiff;
      return b.championshipPoints - a.championshipPoints;
    });

  // プレイオフ / シーズンファイナル / プロモーション / 国際大会マッチ抽出
  const bracketMatches = schedule.filter(
    (m) =>
      m.competitionName.includes('プレイオフ') ||
      m.competitionName.includes('シーズンファイナル') ||
      m.competitionName.includes('プロモーション') ||
      m.competitionName.includes('Spring Clash') ||
      m.competitionName.includes('MSI') ||
      m.competitionName.includes('Worlds')
  );

  const seasonFinalsMatches = bracketMatches.filter((m) =>
    m.competitionName.includes('シーズンファイナル')
  );
  const otherPlayoffMatches = bracketMatches.filter(
    (m) => !m.competitionName.includes('シーズンファイナル')
  );

  const renderMatchCard = (m: ScheduledMatch) => {
    const home = clubs[m.homeClubId];
    const away = clubs[m.awayClubId];
    if (!home || !away) return null;
    const homeWon = m.isCompleted && m.winnerClubId === home.id;
    const awayWon = m.isCompleted && m.winnerClubId === away.id;

    return (
      <div
        key={m.id}
        className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1.5"
      >
        <div className="flex justify-between text-[10px] font-mono text-amber-400">
          <span className="truncate">{m.competitionName}</span>
          <span>W{m.week} ({m.format})</span>
        </div>
        <div
          className={`flex justify-between items-center px-2 py-1 rounded ${
            homeWon ? 'bg-emerald-500/15 text-emerald-300 font-bold' : 'text-slate-200'
          }`}
        >
          <span>
            [{home.shortName}] {home.name}
          </span>
          <span className="font-mono">{m.isCompleted ? m.homeScore : '-'}</span>
        </div>
        <div
          className={`flex justify-between items-center px-2 py-1 rounded ${
            awayWon ? 'bg-emerald-500/15 text-emerald-300 font-bold' : 'text-slate-200'
          }`}
        >
          <span>
            [{away.shortName}] {away.name}
          </span>
          <span className="font-mono">{m.isCompleted ? m.awayScore : '-'}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* プレイオフ / シーズンファイナル トーナメント表 */}
      {bracketMatches.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-slate-900 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-amber-300 text-sm">
              🏆 トーナメント表（プレイオフ / シーズンファイナル / 大会ブラケット）
            </h3>
            <span className="text-[11px] text-slate-400">進行中・確定済カード</span>
          </div>

          {seasonFinalsMatches.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-200">
                シーズンファイナル（4チーム・ダブルエリミネーション Bo5）
              </p>
              <div className="grid md:grid-cols-3 gap-3">
                <div className="space-y-2">
                  <p className="text-[11px] font-mono text-sky-300">Round 1 (M1 / M2)</p>
                  {seasonFinalsMatches
                    .filter((m) => m.competitionName.includes('M1') || m.competitionName.includes('M2'))
                    .map(renderMatchCard)}
                </div>
                <div className="space-y-2">
                  <p className="text-[11px] font-mono text-amber-300">Upper決勝(M3) / Lower(M4)</p>
                  {seasonFinalsMatches
                    .filter((m) => m.competitionName.includes('M3') || m.competitionName.includes('M4'))
                    .map(renderMatchCard)}
                </div>
                <div className="space-y-2">
                  <p className="text-[11px] font-mono text-emerald-300">最終進出決定戦 (M5)</p>
                  {seasonFinalsMatches
                    .filter((m) => m.competitionName.includes('M5'))
                    .map(renderMatchCard)}
                </div>
              </div>
            </div>
          )}

          {otherPlayoffMatches.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {otherPlayoffMatches.map(renderMatchCard)}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(REGIONS) as RegionId[]).map((rid) => (
            <button
              key={rid}
              type="button"
              onClick={() => setSelectedRegion(rid)}
              className={`px-2.5 py-1 rounded text-xs font-mono font-bold cursor-pointer ${
                selectedRegion === rid
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-600'
              }`}
            >
              {rid}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          {([1, 2, 3] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setSelectedTier(tier)}
              className={`px-3 py-1 rounded text-xs font-bold cursor-pointer ${
                selectedTier === tier
                  ? 'bg-indigo-500 text-white'
                  : 'bg-slate-900 text-slate-300 border border-slate-800'
              }`}
            >
              Tier {tier}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="font-bold text-white text-sm">
            {REGIONS[selectedRegion].fullName} — Tier {selectedTier}
          </h3>
          {REGIONS[selectedRegion].isAlwaysHardFearless && (
            <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
              常時ハードフィアレス
            </span>
          )}
        </div>

        {filteredClubs.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">
            このリージョンの Tier {selectedTier} クラブデータはありません。
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 font-mono">
              <tr>
                <th className="py-2.5 px-4">#</th>
                <th className="py-2.5 px-4">クラブ</th>
                <th className="py-2.5 px-4 text-right">勝</th>
                <th className="py-2.5 px-4 text-right">敗</th>
                <th className="py-2.5 px-4 text-right">得失</th>
                <th className="py-2.5 px-4 text-right text-amber-300">CP</th>
                <th className="py-2.5 px-4 text-right">クラブ格</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredClubs.map((c, idx) => (
                <tr
                  key={c.id}
                  className={
                    c.id === playerClubId
                      ? 'bg-amber-500/10 text-amber-200 font-semibold'
                      : 'hover:bg-slate-800/40 text-slate-200'
                  }
                >
                  <td className="py-2.5 px-4 font-mono">{idx + 1}</td>
                  <td className="py-2.5 px-4">
                    <span className="font-mono text-slate-400 mr-2">[{c.shortName}]</span>
                    {c.name}
                    {c.isAcademyTeam && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                        Academy
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.splitWins}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.splitLosses}</td>
                  <td className="py-2.5 px-4 text-right font-mono">
                    {c.splitGameDiff > 0 ? `+${c.splitGameDiff}` : c.splitGameDiff}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-amber-300">
                    {c.championshipPoints}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono">{c.clubPrestige}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {tournamentHistory.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
          <h3 className="font-bold text-white text-sm">国際大会・年間王者履歴</h3>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {tournamentHistory.map((rec) => (
              <div
                key={rec.id}
                className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1"
              >
                <div className="flex justify-between font-bold text-amber-300">
                  <span>{rec.year}年 {rec.name}</span>
                  <span>🏆 {rec.championName}</span>
                </div>
                <p className="text-slate-400">準優勝: {rec.runnerUpName}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
