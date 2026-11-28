'use client';

import React, { useState } from 'react';
import { CHAMPION_MAP, getChampionsForRole } from '@/data/champions';
import { TRAIT_BY_NAME } from '@/data/traits';
import { getPotentialCap, getStatCap } from '@/engine/weeklyEngine';
import { Club, Player, Role, StaffMember } from '@/types/game';

interface RosterPanelProps {
  club: Club;
  players: Record<string, Player>;
  staffMap?: Record<string, StaffMember>;
  onSwapStarter?: (subId: string, targetRole: Role) => void;
  selectedGrindPlayerId: string;
  onSelectGrindPlayer: (playerId: string) => void;
  selectedGrindChampId?: string;
  onSelectGrindChamp?: (champId: string) => void;
  onConvertToCoach?: (playerId: string) => void;
  onRetainPlayer?: (playerId: string) => void;
  onRenewContract?: (playerId: string, years: number) => void;
  onTeachTrait?: (coachId: string, targetPlayerId: string) => void;
  onPromoteAcademyPlayer?: (role: Role) => void;
  onDemoteToAcademy?: (subId: string) => void;
}

const ROLES: Role[] = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

const OVR_TIER_BANDS: {
  min: number;
  letter: string;
  subDivs?: [number, number];
  cls: string;
}[] = [
  { min: 950, letter: 'SS', cls: 'bg-amber-500/20 text-amber-300 border-amber-400' },
  { min: 900, letter: 'S', subDivs: [934, 917], cls: 'bg-rose-500/20 text-rose-300 border-rose-400' },
  { min: 850, letter: 'A', subDivs: [884, 867], cls: 'bg-purple-500/20 text-purple-300 border-purple-400' },
  { min: 800, letter: 'B', subDivs: [834, 817], cls: 'bg-sky-500/20 text-sky-300 border-sky-400' },
  { min: 0, letter: 'C', subDivs: [775, 750], cls: 'bg-slate-700/60 text-slate-300 border-slate-600' },
];

export function getOvrRankBadge(ovr: number): { label: string; cls: string } {
  for (const band of OVR_TIER_BANDS) {
    if (ovr >= band.min) {
      if (!band.subDivs) return { label: band.letter, cls: band.cls };
      const [t1, t2] = band.subDivs;
      const tier = ovr >= t1 ? '1' : ovr >= t2 ? '2' : '3';
      return { label: `${band.letter}${tier}`, cls: band.cls };
    }
  }
  return { label: 'C3', cls: 'bg-slate-700/60 text-slate-300 border-slate-600' };
}

function getMasteryBadge(rank: string): { label: string; cls: string } {
  switch (rank) {
    case 'GOD':
      return { label: '神域', cls: 'bg-amber-500/25 text-amber-300 border-amber-400/60' };
    case 'DOUBLE_O':
      return { label: '◎', cls: 'bg-sky-500/20 text-sky-300 border-sky-400/50' };
    case 'SINGLE_O':
      return { label: '○', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
    case 'CROSS':
      return { label: '×', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/50' };
    default:
      return { label: '無', cls: 'bg-slate-800 text-slate-400 border-slate-700' };
  }
}

export default function RosterPanel({
  club,
  players,
  staffMap = {},
  onSwapStarter,
  selectedGrindPlayerId,
  onSelectGrindPlayer,
  selectedGrindChampId,
  onSelectGrindChamp,
  onConvertToCoach,
  onRetainPlayer,
  onRenewContract,
  onTeachTrait,
  onPromoteAcademyPlayer,
  onDemoteToAcademy,
}: RosterPanelProps) {
  const [renewYears, setRenewYears] = useState<number>(2);
  const [mobileRole, setMobileRole] = useState<Role>('TOP');
  const [tappedTrait, setTappedTrait] = useState<{ playerId: string; name: string } | null>(null);
  const teachCoaches = club.staffIds
    .map((id) => staffMap[id])
    .filter((s): s is StaffMember => Boolean(s && s.teachableTrait));
  const renderPlayerCard = (p: Player, label: string, isStarter: boolean) => {
    const rankBadge = getOvrRankBadge(p.overall);
    const isGrindTarget = selectedGrindPlayerId === p.id;
    const masteryList = Object.values(p.masteries).filter((m) => m.rank !== 'NONE');

    return (
      <div
        key={p.id}
        className={`p-2.5 rounded-xl border bg-slate-900/90 flex flex-col justify-between gap-2 transition-all ${
          isGrindTarget ? 'border-amber-400/80 ring-1 ring-amber-400/40' : 'border-slate-800'
        }`}
      >
        <div className="space-y-1.5">
          {/* ヘッダー: ロール・名前・ランク */}
          <div>
            <div className="flex items-center justify-between gap-1">
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-800 text-amber-300">
                {label}
              </span>
              <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${rankBadge.cls}`}>
                {rankBadge.label} {p.overall}
              </span>
            </div>
            <div className="flex items-center gap-1 mt-1">
              <h3 className="text-sm font-bold text-white truncate">{p.name}</h3>
              {p.isFranchisePlayer && (
                <span className="px-1 py-0.5 text-[9px] rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 shrink-0">
                  生え抜
                </span>
              )}
              {p.importPenaltyWeeks > 0 && (
                <span className="px-1 py-0.5 text-[9px] rounded bg-orange-500/20 text-orange-300 border border-orange-400/40 shrink-0">
                  外{p.importPenaltyWeeks}w
                </span>
              )}
            </div>
          </div>

          {/* 基本情報（数値のみ・コンパクト） */}
          <div className="text-[10px] text-slate-400 space-y-0.5 bg-slate-950/60 p-1.5 rounded border border-slate-800/70 font-mono">
            <div className="flex justify-between">
              <span>{p.age}歳 / {p.potential}({getPotentialCap(p.potential)})</span>
              <span className={p.fatigue > 60 ? 'text-rose-400 font-bold' : 'text-emerald-300'}>
                疲{p.fatigue}%
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>{p.salaryPerYear.toLocaleString()}Cr</span>
              <span>残{p.contractYearsLeft}年</span>
            </div>
          </div>

          {/* 6能力値（ゲージなし・3x2コンパクト） */}
          <div className="grid grid-cols-3 gap-1">
            {(['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const).map((k) => {
              const cap = getStatCap(p, k);
              const isCapped = p.stats[k] >= cap;
              return (
                <div
                  key={k}
                  title={`上限: ${cap}`}
                  className="bg-slate-950/80 rounded px-1.5 py-0.5 border border-slate-800/80 flex justify-between items-center text-[10px] font-mono"
                >
                  <span className="text-slate-500">{k}</span>
                  <span className={isCapped ? 'text-emerald-300 font-bold' : 'text-slate-100 font-bold'}>
                    {p.stats[k]}
                    <span className="text-[8px] text-slate-500 font-normal">/{cap}</span>
                  </span>
                </div>
              );
            })}
          </div>

          {/* 特殊能力 */}
          <div className="flex flex-wrap gap-1">
            {[
              ...p.traits.goldTraits.map((t) => ({
                name: t,
                icon: '👑',
                cls: 'bg-amber-500/20 text-amber-300 border-amber-400/50 font-semibold',
              })),
              ...p.traits.blueTraits.map((t) => ({
                name: t,
                icon: '🔷',
                cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
              })),
              ...p.traits.redTraits.map((t) => ({
                name: t,
                icon: '🟥',
                cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
              })),
            ].map(({ name, icon, cls }) => {
              const def = TRAIT_BY_NAME[name];
              const tooltipText = def ? `【${def.timing}】${def.description}` : `${name}（固有プレイスタイル特性）`;
              const isTapped = tappedTrait?.playerId === p.id && tappedTrait?.name === name;
              return (
                <button
                  key={name}
                  type="button"
                  title={tooltipText}
                  onClick={() => setTappedTrait(isTapped ? null : { playerId: p.id, name })}
                  className={`group relative px-1 py-0.5 text-[9px] rounded border cursor-pointer ${cls} ${
                    isTapped ? 'ring-1 ring-amber-400' : ''
                  }`}
                >
                  {icon}{name}
                  <span className="hidden group-hover:block absolute left-0 bottom-full mb-1.5 z-30 w-56 p-2 rounded-lg bg-slate-950 border border-slate-700 shadow-xl text-[10px] text-slate-200 font-normal leading-relaxed pointer-events-none whitespace-normal text-left">
                    <span className="block font-bold text-white mb-0.5">
                      {icon} {def?.name ?? name}
                    </span>
                    <span className="block text-amber-300 text-[9px] mb-0.5">
                      発動: {def?.timing ?? '常時'}
                    </span>
                    <span className="block text-slate-300">
                      {def?.description ?? '選手のプレイスタイルを表す固有特性。'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {tappedTrait?.playerId === p.id && (() => {
            const def = TRAIT_BY_NAME[tappedTrait.name];
            return (
              <div className="p-2 rounded-lg bg-slate-950 border border-slate-700 text-[10px] space-y-0.5">
                <p className="font-bold text-white">
                  {def?.name ?? tappedTrait.name}
                  <span className="ml-1.5 text-amber-300 font-normal">({def?.timing ?? '常時'})</span>
                </p>
                <p className="text-slate-300">{def?.description ?? '選手のプレイスタイルを表す固有特性。'}</p>
              </div>
            );
          })()}

          {/* チャンピオン熟練度 */}
          {masteryList.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-800/70">
              {masteryList.map((m) => {
                const champ = CHAMPION_MAP[m.championId];
                if (!champ) return null;
                const mb = getMasteryBadge(m.rank);
                return (
                  <span
                    key={m.championId}
                    className={`px-1 py-0.5 text-[9px] rounded border ${mb.cls}`}
                  >
                    {champ.name}[{mb.label}]
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* アクションボタン群 */}
        <div className="flex flex-col gap-1 pt-1.5 border-t border-slate-800/70">
          <button
            type="button"
            onClick={() => onSelectGrindPlayer(p.id)}
            className={`w-full px-2 py-1 rounded text-[11px] font-medium border cursor-pointer ${
              isGrindTarget
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            {isGrindTarget ? '特訓対象中' : '特訓対象にする'}
          </button>
          {isGrindTarget && onSelectGrindChamp && (
            <select
              value={selectedGrindChampId ?? ''}
              onChange={(e) => onSelectGrindChamp(e.target.value)}
              className="w-full px-1.5 py-1 rounded text-[11px] bg-slate-950 border border-amber-400/50 text-amber-200"
            >
              <option value="">自動選択</option>
              {getChampionsForRole(p.primaryRole).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {!isStarter && onSwapStarter && (
            <button
              type="button"
              onClick={() => onSwapStarter(p.id, p.primaryRole)}
              className="w-full px-2 py-1 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
            >
              {p.primaryRole} 起用
            </button>
          )}
          {!isStarter && club.tier === 1 && p.age <= 20 && onDemoteToAcademy && (
            <button
              type="button"
              onClick={() => onDemoteToAcademy(p.id)}
              className="w-full px-2 py-1 rounded text-[10px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 cursor-pointer"
            >
              U-20 2軍へ降格
            </button>
          )}
          {(p.retiringThisYear || p.age >= 26) && onConvertToCoach && (
            <button
              type="button"
              onClick={() => onConvertToCoach(p.id)}
              className="w-full px-2 py-1 rounded text-[11px] font-medium bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
            >
              コーチ転身
            </button>
          )}
          {p.retiringThisYear && onRetainPlayer && (
            <button
              type="button"
              onClick={() => onRetainPlayer(p.id)}
              className="w-full px-2 py-1 rounded text-[11px] font-medium bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
            >
              引き留め
            </button>
          )}
          {p.contractYearsLeft <= 1 && onRenewContract && (
            <div className="flex items-center gap-1">
              <select
                value={renewYears}
                onChange={(e) => setRenewYears(Number(e.target.value))}
                className="px-1 py-0.5 rounded text-[10px] bg-slate-950 border border-teal-500/50 text-teal-200"
              >
                <option value={1}>1年</option>
                <option value={2}>2年</option>
                <option value={3}>3年</option>
              </select>
              <button
                type="button"
                onClick={() => onRenewContract(p.id, renewYears)}
                className="flex-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
              >
                契約更新
              </button>
            </div>
          )}
          {teachCoaches.length > 0 && onTeachTrait && (
            <button
              type="button"
              onClick={() => onTeachTrait(teachCoaches[0].id, p.id)}
              className="w-full px-2 py-1 rounded text-[10px] font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer truncate"
              title={`${teachCoaches[0].name} から【${teachCoaches[0].teachableTrait}】を伝授 (コマンド1消費)`}
            >
              伝授: {teachCoaches[0].teachableTrait}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h2 className="text-base font-bold text-white">スタメン ロスター (5名)</h2>
        <span className="text-[11px] sm:text-xs text-slate-400">
          外国人枠: 最大2名 / 緑文字 = 上限到達（特性タップで詳細）
        </span>
      </div>
      {/* スマホ用ロール切替タブ */}
      <div className="md:hidden space-y-2.5">
        <div className="grid grid-cols-5 gap-1">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setMobileRole(r)}
              className={`py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer ${
                mobileRole === r
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-900 text-slate-300 border-slate-800'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        {players[club.starterIds[mobileRole]] &&
          renderPlayerCard(players[club.starterIds[mobileRole]], mobileRole, true)}
      </div>
      {/* PC用5列表示 */}
      <div className="hidden md:grid md:grid-cols-5 gap-2.5">
        {ROLES.map((r) => {
          const p = players[club.starterIds[r]];
          return p ? renderPlayerCard(p, r, true) : null;
        })}
      </div>

      {club.subIds.length > 0 && (
        <div className="pt-2 space-y-2">
          <h2 className="text-base font-bold text-white">控えメンバー ({club.subIds.length}名)</h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            {club.subIds.map((id) => {
              const p = players[id];
              return p ? renderPlayerCard(p, `SUB(${p.primaryRole})`, false) : null;
            })}
          </div>
        </div>
      )}

      {club.tier === 1 && club.academyRosterIds && (
        <div className="pt-3 space-y-2 border-t border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-emerald-300">
              U-20 アカデミーロスター（2軍）
            </h2>
            <span className="text-xs font-mono text-slate-400">
              アカデミーリーグ戦績: <strong className="text-emerald-300">{club.academyWins ?? 0}勝 {club.academyLosses ?? 0}敗</strong>（21歳で卒業→FA市場へ）
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            {ROLES.map((r) => {
              const ap = club.academyRosterIds?.[r] ? players[club.academyRosterIds[r]!] : undefined;
              if (!ap) return null;
              const rb = getOvrRankBadge(ap.overall);
              return (
                <div key={ap.id} className="p-2.5 rounded-xl border border-emerald-500/30 bg-slate-900/80 flex flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-800 text-emerald-300">
                        {r}
                      </span>
                      <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${rb.cls}`}>
                        {rb.label} {ap.overall}
                      </span>
                    </div>
                    <p className="font-bold text-white text-xs truncate">{ap.name}</p>
                    <p className="text-[10px] text-slate-400">
                      {ap.age}歳 / Pot <strong className="text-amber-300">{ap.potential}</strong> / {ap.salaryPerYear.toLocaleString()}Cr
                    </p>
                  </div>
                  {onPromoteAcademyPlayer && (
                    <button
                      type="button"
                      onClick={() => onPromoteAcademyPlayer(r)}
                      className="w-full px-2 py-1 rounded text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      1軍サブへ昇格
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
