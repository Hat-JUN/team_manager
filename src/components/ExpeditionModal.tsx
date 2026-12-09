'use client';

import React, { useState } from 'react';
import { CONTINENT_LABELS, REGION_CONTINENT, REGIONS } from '@/data/regions';
import { getExpeditionCosts } from '@/engine/weeklyEngine';
import {
  ExpeditionBootcampTier,
  ExpeditionHotelTier,
  ExpeditionState,
  RegionId,
} from '@/types/game';

interface ExpeditionModalProps {
  expedition: ExpeditionState;
  playerRegionId: RegionId;
  clubFunds: number;
  onConfirm: (hotelTier: ExpeditionHotelTier, bootcampTier: ExpeditionBootcampTier) => void;
}

const HOTEL_OPTIONS: {
  tier: ExpeditionHotelTier;
  title: string;
  effect: string;
}[] = [
  {
    tier: 'ECONOMY',
    title: 'エコノミー手配',
    effect: '移動疲労100%発生・追加疲労回復なし',
  },
  {
    tier: 'BUSINESS',
    title: 'ビジネスクラス＆4つ星ホテル',
    effect: '移動疲労50%軽減・毎ターン疲労回復 +5',
  },
  {
    tier: 'CHARTER',
    title: 'チャーター機＆最高級スイート',
    effect: '移動疲労ゼロ・全選手調子UP・毎ターン疲労回復 +10',
  },
];

const BOOTCAMP_OPTIONS: {
  tier: ExpeditionBootcampTier;
  title: string;
  effect: string;
}[] = [
  {
    tier: 'CAFE',
    title: '現地ネットカフェ利用',
    effect: '大会中の練習効率 ×0.8',
  },
  {
    tier: 'GAMING_HOUSE',
    title: 'ゲーミングハウス借上',
    effect: '大会中の練習効率 ×1.0（標準）',
  },
  {
    tier: 'PRO_BOOTCAMP',
    title: '専属ブートキャンプ施設設営',
    effect: '大会中の練習効率 ×1.4・試合チームバフ +4',
  },
];

export default function ExpeditionModal({
  expedition,
  playerRegionId,
  clubFunds,
  onConfirm,
}: ExpeditionModalProps) {
  const [hotelTier, setHotelTier] = useState<ExpeditionHotelTier>('BUSINESS');
  const [bootcampTier, setBootcampTier] = useState<ExpeditionBootcampTier>('GAMING_HOUSE');

  const costs = getExpeditionCosts(expedition);
  const totalCost = costs.hotel[hotelTier] + costs.bootcamp[bootcampTier];
  const canAfford = totalCost <= clubFunds;

  const fromRegion = REGIONS[playerRegionId];
  const hostRegion = REGIONS[expedition.hostRegionId];
  const fromCont = CONTINENT_LABELS[REGION_CONTINENT[playerRegionId]];
  const hostCont = CONTINENT_LABELS[REGION_CONTINENT[expedition.hostRegionId]];

  const distanceInfo =
    expedition.distanceTier === 'LONG_HAUL'
      ? { label: '大陸横断遠征（時差疲労 +20 / 費用×1.5）', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' }
      : expedition.distanceTier === 'NEAR'
      ? { label: '同大陸遠征（移動疲労 +8 / 費用×1.0）', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
      : { label: '自国開催（移動疲労なし）', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-indigo-500/50 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl my-auto">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/70">
          <div className="flex items-center gap-2.5">
            <span className="px-2 py-0.5 rounded text-[10px] font-bold border bg-indigo-500/20 text-indigo-300 border-indigo-500/40">
              国際大会遠征
            </span>
            <h3 className="font-bold text-white text-base">
              ✈️ {expedition.tournamentName} 遠征プラン設定
            </h3>
          </div>
          <span className="text-xs font-mono text-amber-300 shrink-0">
            保有資金: {clubFunds.toLocaleString()} Cr
          </span>
        </div>

        <div className="p-5 space-y-5">
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-200 font-bold">
                移動ルート: {fromRegion?.name ?? playerRegionId} ({fromCont}) →{' '}
                <span className="text-indigo-300">
                  {hostRegion?.name ?? expedition.hostRegionId} ({hostCont})
                </span>
              </p>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${distanceInfo.cls}`}>
                {distanceInfo.label}
              </span>
            </div>
            {expedition.isTier2Scale && (
              <p className="text-[11px] text-emerald-300">
                ※ Tier 2 Cup 遠征補助金適用：遠征費用が通常の 0.5倍 に割引されています。
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-300">1. 渡航＆宿泊グレード</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {HOTEL_OPTIONS.map((opt) => {
                const cost = costs.hotel[opt.tier];
                const selected = hotelTier === opt.tier;
                return (
                  <button
                    key={opt.tier}
                    type="button"
                    onClick={() => setHotelTier(opt.tier)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-indigo-400 bg-indigo-950/50 ring-1 ring-indigo-400/50'
                        : 'border-slate-700 bg-slate-950/50 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-xs font-bold text-white">{opt.title}</span>
                    </div>
                    <p className="text-[11px] font-mono text-amber-300 mb-1.5">
                      {cost.toLocaleString()} Cr
                    </p>
                    <p className="text-[10px] text-slate-400 leading-relaxed">{opt.effect}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-300">2. 現地練習環境（ブートキャンプ）</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {BOOTCAMP_OPTIONS.map((opt) => {
                const cost = costs.bootcamp[opt.tier];
                const selected = bootcampTier === opt.tier;
                return (
                  <button
                    key={opt.tier}
                    type="button"
                    onClick={() => setBootcampTier(opt.tier)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-emerald-400 bg-emerald-950/40 ring-1 ring-emerald-400/50'
                        : 'border-slate-700 bg-slate-950/50 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-xs font-bold text-white">{opt.title}</span>
                    </div>
                    <p className="text-[11px] font-mono text-amber-300 mb-1.5">
                      {cost.toLocaleString()} Cr
                    </p>
                    <p className="text-[10px] text-slate-400 leading-relaxed">{opt.effect}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-400">遠征合計費用</p>
              <p
                className={`text-lg font-black font-mono ${
                  canAfford ? 'text-amber-300' : 'text-rose-400'
                }`}
              >
                {totalCost.toLocaleString()} Cr
              </p>
              {!canAfford && (
                <p className="text-[11px] text-rose-400 mt-0.5">
                  資金不足です（エコノミー＆ネットカフェは 0 Cr で手配できます）
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={!canAfford}
              onClick={() => onConfirm(hotelTier, bootcampTier)}
              className={`px-5 py-2.5 rounded-xl font-bold text-sm transition-all ${
                canAfford
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer shadow-lg shadow-indigo-600/20'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              遠征プランを確定して出発
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
