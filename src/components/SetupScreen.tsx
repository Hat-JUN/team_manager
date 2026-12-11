'use client';

import React, { useState } from 'react';
import { REGIONS } from '@/data/regions';
import { ClubTier, RegionId } from '@/types/game';

interface SetupScreenProps {
  onStartNewGame: (
    clubName: string,
    shortName: string,
    regionId: RegionId,
    startingTier: ClubTier
  ) => void;
  onImportJson: (json: string) => void;
}

const TIER_OPTIONS: {
  tier: ClubTier;
  badge: string;
  title: string;
  subtitle: string;
  funds: string;
  popularity: string;
  facilities: string;
  ovrRange: string;
}[] = [
  {
    tier: 3,
    badge: 'HARD / 成り上がり',
    title: 'Tier 3（オープン）',
    subtitle: '弱小クラブから2部・1部昇格を経て世界王者を目指す標準ルート。',
    funds: '15,000 Cr',
    popularity: '10',
    facilities: 'Lv.1',
    ovrRange: '625〜710',
  },
  {
    tier: 2,
    badge: 'NORMAL / 2部スタート',
    title: 'Tier 2（チャレンジャーズ）',
    subtitle: '2部リーグから1部昇格を狙う中堅クラブ。施設はLv.2〜3がランダム設定。',
    funds: '35,000 Cr',
    popularity: '70',
    facilities: 'Lv.2〜3 (ランダム)',
    ovrRange: '715〜775',
  },
  {
    tier: 1,
    badge: 'MAJOR / 1部参戦',
    title: 'Tier 1（トップリーグ）',
    subtitle: '1部最下位枠と入れ替わりで参戦する新興クラブ。ポテンシャルSのエース候補1名付き。',
    funds: '80,000 Cr',
    popularity: '350',
    facilities: 'Lv.4',
    ovrRange: '760〜820 + Ace(810〜845)',
  },
];

export default function SetupScreen({
  onStartNewGame,
  onImportJson,
}: SetupScreenProps) {
  const [clubName, setClubName] = useState('Valoria Rising');
  const [shortName, setShortName] = useState('VLR');
  const [selectedRegion, setSelectedRegion] = useState<RegionId>('VCL');
  const [startingTier, setStartingTier] = useState<ClubTier>(3);
  const [importError, setImportError] = useState<string | null>(null);

  const regionList = Object.values(REGIONS);
  const selectedTierInfo = TIER_OPTIONS.find((t) => t.tier === startingTier) ?? TIER_OPTIONS[0];

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const text = ev.target?.result as string;
        onImportJson(text);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : '読み込みに失敗しました');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-5xl w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-8 space-y-8">
        <div className="border-b border-slate-800 pb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <p className="text-xs font-mono uppercase tracking-widest text-amber-400">
              2027 SEASON OFFICIAL SIMULATION
            </p>
            <h1 className="text-3xl font-bold tracking-tight mt-1">
              LoL eSports クラブ経営＆ドラフトシミュレーション
            </h1>
            <p className="text-slate-400 text-sm mt-2">
              開始ディビジョン（Tier 1〜3）と参戦リージョンを選び、世界王者『World Championship』を目指せ。
            </p>
          </div>
          <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-medium shrink-0">
            <span>JSONセーブ読み込み</span>
            <input
              type="file"
              accept=".json"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>

        {importError && (
          <div className="p-3 rounded-lg bg-red-950/60 border border-red-700 text-red-200 text-sm">
            {importError}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">
              クラブ名
            </label>
            <input
              type="text"
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
              maxLength={28}
              className="w-full px-4 py-2.5 rounded-lg bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none text-slate-100"
              placeholder="例: Tokyo Vanguard"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">
              略称（3〜5文字）
            </label>
            <input
              type="text"
              value={shortName}
              onChange={(e) => setShortName(e.target.value.toUpperCase())}
              maxLength={5}
              className="w-full px-4 py-2.5 rounded-lg bg-slate-950 border border-slate-700 focus:border-amber-400 focus:outline-none font-mono text-slate-100"
              placeholder="例: TKV"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-400 uppercase mb-3">
            参戦リージョン選択（全12リージョン）
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
            {regionList.map((reg) => {
              const isSelected = selectedRegion === reg.id;
              return (
                <button
                  key={reg.id}
                  type="button"
                  onClick={() => setSelectedRegion(reg.id)}
                  className={`text-left p-3.5 rounded-xl border transition-all ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-base text-white">
                      {reg.name}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        reg.category === 'MAJOR'
                          ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {reg.category === 'MAJOR' ? '6大メジャー' : 'マイナー'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 font-medium mt-0.5">
                    {reg.fullName}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1.5 line-clamp-2">
                    {reg.description}
                  </p>
                  {reg.isAlwaysHardFearless && (
                    <span className="inline-block mt-2 text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                      常時ハードフィアレス適用
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-400 uppercase mb-3">
            開始ディビジョン選択
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {TIER_OPTIONS.map((opt) => {
              const isSelected = startingTier === opt.tier;
              return (
                <button
                  key={opt.tier}
                  type="button"
                  onClick={() => setStartingTier(opt.tier)}
                  className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-white">{opt.title}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-slate-800 text-amber-300 border border-slate-700">
                      {opt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5">{opt.subtitle}</p>
                  <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-300 space-y-0.5 font-mono">
                    <p>選手OVR: {opt.ovrRange}</p>
                    <p>資金: {opt.funds} / 施設: {opt.facilities}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="text-xs text-slate-400 space-y-0.5">
            <p>
              初期資金: <span className="text-amber-300 font-mono font-bold">{selectedTierInfo.funds}</span> / 初期人気度:{' '}
              <span className="text-white font-mono">{selectedTierInfo.popularity}</span> / 施設:{' '}
              <span className="text-white font-mono">{selectedTierInfo.facilities}</span>
            </p>
            <p>所属リーグ: {REGIONS[selectedRegion].fullName} ({selectedTierInfo.title})</p>
          </div>
          <button
            type="button"
            onClick={() => onStartNewGame(clubName, shortName, selectedRegion, startingTier)}
            className="px-8 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
          >
            クラブを設立して開幕する
          </button>
        </div>
      </div>
    </div>
  );
}
