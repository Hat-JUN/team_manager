'use client';

import React, { useMemo } from 'react';
import { ITEMS } from '@/data/items';
import {
  FACILITY_DESCRIPTIONS,
  FACILITY_LABELS,
  generateSponsorOffers,
  getFacilityUpgradeCost,
  getMaxSponsorSlots,
  getStaffSlotLimit,
} from '@/engine/weeklyEngine';
import {
  Club,
  FacilityType,
  ItemId,
  SponsorContract,
  SponsorRank,
  StaffMember,
  StaffRole,
} from '@/types/game';

const SPONSOR_RANK_BADGE: Record<SponsorRank, { label: string; cls: string }> = {
  BRONZE: { label: 'BRONZE', cls: 'bg-amber-900/40 text-amber-300 border-amber-700/60' },
  SILVER: { label: 'SILVER', cls: 'bg-slate-700/50 text-slate-200 border-slate-500/60' },
  GOLD: { label: 'GOLD', cls: 'bg-yellow-500/20 text-yellow-300 border-yellow-400/60' },
  PLATINUM: { label: 'PLATINUM', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/60' },
};

interface ManagementPanelProps {
  mode?: 'FACILITY' | 'STAFF' | 'SPONSOR';
  club: Club;
  currentWeek: number;
  staffMap: Record<string, StaffMember>;
  availableStaffIds: string[];
  availableSponsorOffers?: SponsorContract[];
  inventory?: Partial<Record<ItemId, number>>;
  shopPurchasesThisYear?: Partial<Record<ItemId, number>>;
  onBuyItem?: (itemId: ItemId) => void;
  onUpgradeFacility: (type: FacilityType) => void;
  onHireStaff: (staffId: string) => void;
  onFireStaff?: (staffId: string) => void;
  onAcceptSponsor: (offer: SponsorContract) => void;
  onCancelSponsor?: (sponsorId: string) => void;
}

function getFacilityLevelDetail(ft: FacilityType, lv: number): string {
  switch (ft) {
    case 'PRACTICE_ROOM':
      return `成長効率 ${(1 + (lv - 1) * (1.2 / 7)).toFixed(2)}倍 / ポジションコーチ上限 ${Math.min(3, Math.ceil(lv / 3))}枠`;
    case 'TACTICAL_LAB':
      return `ドラフト予測 ${Math.round(15 + (lv - 1) * (83 / 7))}% / 習得速度 +${Math.round((lv - 1) * (120 / 7))}%`;
    case 'MEDICAL_CARE':
      return `疲労軽減 -${Math.round((lv - 1) * (60 / 7))}% / トレーナー上限 ${Math.min(2, Math.ceil(lv / 4))}枠`;
    case 'MENTAL_TRAINING':
      return `赤特消去率 +${(lv - 1) * 8}% / 大舞台バフ +${lv * 2}`;
    case 'ACADEMY_WING':
      return `U19成長 ${(1 + (lv - 1) * (1.5 / 7)).toFixed(2)}倍 / S発見率 +${(lv - 1) * 5}%`;
    case 'SCOUT_NETWORK':
      return `発掘枠 ${2 + Math.floor(((lv - 1) * 10) / 7)}名 / 海外調査 ${lv >= 4 ? '解禁済' : 'Lv.4で解禁'}`;
    case 'MEDIA_STUDIO':
      return `ファン収益 ${(1 + (lv - 1) * (1.0 / 7)).toFixed(2)}倍 / 広報効率 +${Math.round((lv - 1) * (80 / 7))}%`;
  }
}

const FACILITY_ORDER: FacilityType[] = [
  'PRACTICE_ROOM',
  'TACTICAL_LAB',
  'MEDICAL_CARE',
  'MENTAL_TRAINING',
  'ACADEMY_WING',
  'SCOUT_NETWORK',
  'MEDIA_STUDIO',
];

const STAFF_ROLES: { role: StaffRole; label: string }[] = [
  { role: 'ASSISTANT_COACH', label: 'アシスタントコーチ' },
  { role: 'POSITION_COACH', label: 'ポジションコーチ' },
  { role: 'DATA_ANALYST', label: 'データアナリスト' },
  { role: 'TRAINER', label: 'メンタル＆フィジカルトレーナー' },
  { role: 'PR_INTERPRETER', label: '通訳・広報マネージャー' },
];

export default function ManagementPanel({
  mode = 'FACILITY',
  club,
  currentWeek,
  staffMap,
  availableStaffIds,
  availableSponsorOffers,
  inventory = {},
  shopPurchasesThisYear = {},
  onBuyItem,
  onUpgradeFacility,
  onHireStaff,
  onFireStaff,
  onAcceptSponsor,
  onCancelSponsor,
}: ManagementPanelProps) {
  const sponsorOffers = useMemo(
    () => availableSponsorOffers ?? generateSponsorOffers(club, currentWeek),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableSponsorOffers, club.id]
  );

  return (
    <div className="space-y-8">
      {mode === 'FACILITY' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">クラブ施設アップグレード (最大 Lv.8)</h2>
              <span className="text-xs text-slate-400">
                保有資金: <strong className="text-amber-300 font-mono">{club.funds.toLocaleString()} Cr</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {FACILITY_ORDER.map((ft) => {
                const lv = club.facilities[ft];
                const cost = getFacilityUpgradeCost(lv);
                const isMax = lv >= 8;
                const canAfford = club.funds >= cost;

                return (
                  <div
                    key={ft}
                    className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">{FACILITY_LABELS[ft]}</span>
                        <span className="px-2 py-0.5 text-xs font-mono rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          Lv.{lv} / 8
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{FACILITY_DESCRIPTIONS[ft]}</p>
                      <div className="pt-1 space-y-0.5 text-[11px] font-mono">
                        <p className="text-emerald-300">
                          現在 (Lv.{lv}): {getFacilityLevelDetail(ft, lv)}
                        </p>
                        <p className={isMax ? 'text-slate-500' : 'text-sky-300'}>
                          {isMax ? '次: 最大レベル到達' : `次 (Lv.${lv + 1}): ${getFacilityLevelDetail(ft, lv + 1)}`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isMax || !canAfford}
                      onClick={() => onUpgradeFacility(ft)}
                      className={`px-3 py-2 rounded-lg text-xs font-bold shrink-0 cursor-pointer transition-all ${
                        isMax
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          : canAfford
                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {isMax ? 'MAX' : `強化 (${cost.toLocaleString()} Cr)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
      )}

      {/* 1.5 クラブショップ（アイテム購入） */}
      {mode === 'FACILITY' && onBuyItem && (
        <section className="space-y-3 pt-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">🛒 クラブショップ（アイテム購入）</h2>
            <span className="text-xs text-slate-400">
              購入したアイテムは「ロスター & 特殊能力」タブでコマンド消費なしで使用できます
            </span>
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            {ITEMS.map((item) => {
              const owned = inventory[item.id] ?? 0;
              const bought = shopPurchasesThisYear[item.id] ?? 0;
              const limitReached = item.annualLimit !== undefined && bought >= item.annualLimit;
              const canBuy = item.shopPrice !== undefined && !limitReached && club.funds >= item.shopPrice;
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white text-sm">
                        {item.icon} {item.name}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-amber-300">
                        所持 {owned}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                  </div>
                  {item.shopPrice !== undefined ? (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                      <span className="text-[11px] font-mono text-slate-400">
                        年間残: {Math.max(0, (item.annualLimit ?? 0) - bought)}/{item.annualLimit}回
                      </span>
                      <button
                        type="button"
                        disabled={!canBuy}
                        onClick={() => onBuyItem(item.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                      >
                        {limitReached ? '年間上限' : `${item.shopPrice.toLocaleString()} Cr 購入`}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-400/80 font-semibold pt-1 border-t border-slate-800/70">
                      🏆 国際大会・イベント報酬限定
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2. スタッフシステム */}
      {mode === 'STAFF' && (
          <section className="space-y-3">
        <h2 className="text-lg font-bold text-white">スタッフ雇用状況（最大14枠）</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {STAFF_ROLES.map(({ role, label }) => {
            const current = club.staffIds
              .map((id) => staffMap[id])
              .filter((m) => m && m.role === role).length;
            const limit = getStaffSlotLimit(club.facilities, role);
            return (
              <div
                key={role}
                className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-center"
              >
                <p className="text-[11px] text-slate-400">{label}</p>
                <p className="text-base font-mono font-bold text-white mt-1">
                  {current} / {limit} 枠
                </p>
              </div>
            );
          })}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <h3 className="text-sm font-bold text-slate-200">雇用中スタッフ</h3>
            {club.staffIds.length === 0 ? (
              <p className="text-xs text-slate-500">雇用中のスタッフはいません。</p>
            ) : (
              club.staffIds.map((id) => {
                const s = staffMap[id];
                if (!s) return null;
                return (
                  <div key={id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex justify-between items-center text-xs">
                    <div>
                      <p className="font-semibold text-white">{s.name}</p>
                      <p className="text-slate-400">{s.specialtyDescription}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-300">{s.salaryPerYear.toLocaleString()} Cr/年</span>
                      {onFireStaff && (
                        <button
                          type="button"
                          onClick={() => onFireStaff(id)}
                          className="px-2 py-1 rounded bg-rose-950 hover:bg-rose-800 text-rose-200 border border-rose-800 cursor-pointer"
                        >
                          解雇
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <h3 className="text-sm font-bold text-slate-200">雇用可能候補</h3>
            {availableStaffIds.map((id) => {
              const s = staffMap[id];
              if (!s) return null;
              const hireCost = Math.round(s.salaryPerYear * 0.3);
              return (
                <div key={id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex justify-between items-center gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-white">{s.name}</p>
                    <p className="text-slate-400">
                      {s.specialtyDescription} / 年俸 {s.salaryPerYear.toLocaleString()} Cr
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onHireStaff(id)}
                    className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shrink-0 cursor-pointer"
                  >
                    雇用 ({hireCost.toLocaleString()} Cr)
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      )}

      {/* 3. スポンサー契約 */}
      {mode === 'SPONSOR' && (() => {
        const maxSlots = getMaxSponsorSlots(club);
        const activeCount = club.sponsors.filter((s) => !s.isResolved).length;
        const isFull = activeCount >= maxSlots;
        return (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">
                スポンサー契約（契約枠：{activeCount} / {maxSlots} 社）
              </h2>
              <span className="text-xs text-slate-400">
                メディアスタジオ Lv.3で3枠 / Lv.6で4枠（人気度が高いほど高ランク案件が出現）
              </span>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                <h3 className="text-sm font-bold text-slate-200">
                  契約中スポンサー ({club.sponsors.length}社)
                </h3>
                {club.sponsors.length === 0 ? (
                  <p className="text-xs text-slate-500">契約中のスポンサーはありません。</p>
                ) : (
                  club.sponsors.map((sp) => {
                    const rBadge = SPONSOR_RANK_BADGE[sp.rank ?? 'BRONZE'];
                    return (
                      <div key={sp.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1">
                        <div className="flex justify-between items-center gap-2 font-bold text-white">
                          <span className="flex items-center gap-1.5">
                            <span className={`text-[9px] px-1.5 py-0.5 rounded border ${rBadge.cls}`}>
                              {rBadge.label}
                            </span>
                            {sp.name}
                          </span>
                          <span className={sp.isResolved ? 'text-emerald-400' : 'text-amber-300'}>
                            {sp.isResolved ? '精算済' : `〜通算${sp.expiresWeek}T`}
                          </span>
                        </div>
                        <p className="text-slate-400">{sp.targetLabel}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="space-y-0.5">
                            {(sp.weeklyIncome ?? 0) > 0 && (
                              <p className="text-emerald-300 font-mono">
                                毎ターン支援: +{(sp.weeklyIncome ?? 0).toLocaleString()} Cr
                              </p>
                            )}
                            {sp.type === 'PR_COOP' && !sp.isResolved && (
                              <p className="text-sky-300 font-mono">
                                PR進捗: {sp.completedPrCommands ?? 0} / {sp.requiredPrCommands} 回
                              </p>
                            )}
                            {sp.type === 'YOUTH_SUPPORT' && !sp.isResolved && (
                              <p className="text-sky-300 font-mono">
                                若手特訓進捗: {sp.completedYouthDrills ?? 0} / {sp.requiredYouthDrills ?? 2} 回
                              </p>
                            )}
                            {sp.type === 'POPULARITY' && !sp.isResolved && (
                              <p className={`font-mono ${club.fanPopularity >= (sp.minPopularity ?? 0) ? 'text-emerald-300' : 'text-rose-400'}`}>
                                人気度: {club.fanPopularity} / {sp.minPopularity ?? 0}
                              </p>
                            )}
                          </div>
                          {onCancelSponsor && (
                            <button
                              type="button"
                              onClick={() => onCancelSponsor(sp.id)}
                              className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-800/70 text-[10px] text-rose-200 cursor-pointer"
                            >
                              {sp.isResolved ? '削除' : `解約 (-${Math.round(sp.signingBonus * 0.5).toLocaleString()}Cr)`}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                <h3 className="text-sm font-bold text-slate-200">新規スポンサーオファー</h3>
                {sponsorOffers.map((offer) => {
                  const rBadge = SPONSOR_RANK_BADGE[offer.rank ?? 'BRONZE'];
                  return (
                    <div key={offer.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs flex justify-between items-center gap-3">
                      <div className="space-y-1">
                        <p className="font-bold text-white flex items-center gap-1.5">
                          <span className={`text-[9px] px-1.5 py-0.5 rounded border ${rBadge.cls}`}>
                            {rBadge.label}
                          </span>
                          {offer.name}
                        </p>
                        <p className="text-slate-400">{offer.targetLabel}</p>
                        <p className="text-emerald-300 font-mono">
                          契約金: +{offer.signingBonus.toLocaleString()} Cr
                          {(offer.weeklyIncome ?? 0) > 0 && ` / 毎週 +${(offer.weeklyIncome ?? 0).toLocaleString()} Cr`}
                          {offer.successReward > 0 && ` / 達成 +${offer.successReward.toLocaleString()} Cr`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isFull}
                        onClick={() => onAcceptSponsor(offer)}
                        className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {isFull ? '枠上限' : '契約する'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );
      })()}
    </div>
  );
}
