'use client';

import React, { useMemo } from 'react';
import {
  FACILITY_DESCRIPTIONS,
  FACILITY_LABELS,
  generateSponsorOffers,
  getFacilityUpgradeCost,
  getStaffSlotLimit,
} from '@/engine/weeklyEngine';
import {
  Club,
  FacilityType,
  SponsorContract,
  StaffMember,
  StaffRole,
} from '@/types/game';

interface ManagementPanelProps {
  club: Club;
  currentWeek: number;
  staffMap: Record<string, StaffMember>;
  availableStaffIds: string[];
  availableSponsorOffers?: SponsorContract[];
  onUpgradeFacility: (type: FacilityType) => void;
  onHireStaff: (staffId: string) => void;
  onFireStaff?: (staffId: string) => void;
  onAcceptSponsor: (offer: SponsorContract) => void;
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
  club,
  currentWeek,
  staffMap,
  availableStaffIds,
  availableSponsorOffers,
  onUpgradeFacility,
  onHireStaff,
  onFireStaff,
  onAcceptSponsor,
}: ManagementPanelProps) {
  const sponsorOffers = useMemo(
    () => availableSponsorOffers ?? generateSponsorOffers(club, currentWeek),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [availableSponsorOffers, club.id]
  );

  return (
    <div className="space-y-8">
      {/* 1. クラブ施設アップグレード */}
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
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{FACILITY_LABELS[ft]}</span>
                    <span className="px-2 py-0.5 text-xs font-mono rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                      Lv.{lv} / 8
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{FACILITY_DESCRIPTIONS[ft]}</p>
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

      {/* 2. スタッフシステム */}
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

      {/* 3. スポンサー契約 */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-white">スポンサー契約（契約社数：無制限）</h2>
        <div className="grid md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <h3 className="text-sm font-bold text-slate-200">契約中スポンサー ({club.sponsors.length}社)</h3>
            {club.sponsors.length === 0 ? (
              <p className="text-xs text-slate-500">契約中のスポンサーはありません。</p>
            ) : (
              club.sponsors.map((sp) => (
                <div key={sp.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between font-bold text-white">
                    <span>{sp.name}</span>
                    <span className={sp.isResolved ? 'text-emerald-400' : 'text-amber-300'}>
                      {sp.isResolved ? '精算済' : `〜第${sp.expiresWeek}週`}
                    </span>
                  </div>
                  <p className="text-slate-400">{sp.targetLabel}</p>
                  {sp.type === 'PR_COOP' && !sp.isResolved && (
                    <p className="text-sky-300 font-mono">
                      PRコマンド進捗: {sp.completedPrCommands ?? 0} / {sp.requiredPrCommands} 回
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <h3 className="text-sm font-bold text-slate-200">新規スポンサーオファー</h3>
            {sponsorOffers.map((offer) => (
              <div key={offer.id} className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs flex justify-between items-center gap-3">
                <div className="space-y-1">
                  <p className="font-bold text-white">{offer.name}</p>
                  <p className="text-slate-400">{offer.targetLabel}</p>
                  <p className="text-emerald-300 font-mono">
                    契約金: +{offer.signingBonus.toLocaleString()} Cr / 成功報酬: +{offer.successReward.toLocaleString()} Cr
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAcceptSponsor(offer)}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold shrink-0 cursor-pointer"
                >
                  契約する
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
