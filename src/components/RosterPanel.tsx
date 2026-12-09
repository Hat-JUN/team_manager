'use client';

import React, { useState } from 'react';
import { CHAMPION_MAP, getChampionsForRole } from '@/data/champions';
import { ITEMS } from '@/data/items';
import {
  BLUE_TRAITS,
  MAX_BLUE_TRAITS,
  MAX_GOLD_TRAITS,
  TRAIT_BY_NAME,
  TRAIT_EVOLUTION_MAP,
} from '@/data/traits';
import {
  getPotentialCap,
  getStatCap,
  GOLD_AWAKEN_MIN_OVR,
  MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR,
} from '@/engine/weeklyEngine';
import { Club, ItemId, Player, PotentialRank, Role, SeasonPhase, StaffMember } from '@/types/game';

interface RosterPanelProps {
  club: Club;
  players: Record<string, Player>;
  staffMap?: Record<string, StaffMember>;
  currentPhase?: SeasonPhase;
  traitCoachingsUsed?: number;
  blueCoachingCost?: number;
  goldAwakeningCost?: number;
  inventory?: Partial<Record<ItemId, number>>;
  onUseItem?: (
    itemId: ItemId,
    playerId: string,
    options?: { traitName?: string; sourceBlueTrait?: string; targetGoldTrait?: string; champId?: string }
  ) => void;
  onSwapStarter?: (subId: string, targetRole: Role) => void;
  selectedGrindPlayerId: string;
  onSelectGrindPlayer: (playerId: string) => void;
  selectedGrindChampId?: string;
  onSelectGrindChamp?: (champId: string) => void;
  onConvertToCoach?: (playerId: string) => void;
  onRetainPlayer?: (playerId: string) => void;
  onRenewContract?: (playerId: string, years: number) => void;
  onTeachTrait?: (coachId: string, targetPlayerId: string) => void;
  onTeachBlueTrait?: (playerId: string, traitName: string) => void;
  onAwakenGoldTrait?: (playerId: string, sourceBlueTrait: string, targetGoldTrait: string) => void;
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

function getGrowthHint(current: number, cap: number): { icon: string; cls: string; tip: string } {
  const rem = cap - current;
  if (rem <= 0) return { icon: 'MAX', cls: 'text-emerald-300 font-bold text-[8px]', tip: '上限到達' };
  if (rem >= 80) return { icon: '⏫', cls: 'text-cyan-300 text-[9px]', tip: '伸びしろ大（まだ大きく伸びる）' };
  if (rem >= 30) return { icon: '🔼', cls: 'text-sky-300 text-[9px]', tip: '伸びしろ有' };
  return { icon: '▫️', cls: 'text-slate-400 text-[9px]', tip: 'もうすぐ上限' };
}

function getPotentialHint(potential: PotentialRank): { label: string; cls: string; tip: string } {
  switch (potential) {
    case 'S':
      return {
        label: 'Pot 怪物?(A〜S)',
        cls: 'text-amber-300',
        tip: 'スカウト見立て: 非常に高い天井（A〜Sクラス相当）',
      };
    case 'A':
      return {
        label: 'Pot 逸材?(B〜S)',
        cls: 'text-sky-300',
        tip: 'スカウト見立て: 上位クラスの可能性（B〜Sクラス相当）',
      };
    case 'B':
      return {
        label: 'Pot 堅実?(C〜A)',
        cls: 'text-slate-300',
        tip: 'スカウト見立て: 標準〜やや上位（C〜Aクラス相当）',
      };
    case 'C':
      return {
        label: 'Pot 早熟?(C〜B)',
        cls: 'text-slate-400',
        tip: 'スカウト見立て: 伸び代は控えめ（C〜Bクラス相当）',
      };
  }
}

export default function RosterPanel({
  club,
  players,
  staffMap = {},
  currentPhase,
  traitCoachingsUsed = 0,
  blueCoachingCost = 15000,
  goldAwakeningCost = 35000,
  inventory = {},
  onUseItem,
  onSwapStarter,
  selectedGrindPlayerId,
  onSelectGrindPlayer,
  selectedGrindChampId,
  onSelectGrindChamp,
  onConvertToCoach,
  onRetainPlayer,
  onRenewContract,
  onTeachTrait,
  onTeachBlueTrait,
  onAwakenGoldTrait,
  onPromoteAcademyPlayer,
  onDemoteToAcademy,
}: RosterPanelProps) {
  const [renewYears, setRenewYears] = useState<number>(2);
  const [mobileRole, setMobileRole] = useState<Role>('TOP');
  const [tappedTrait, setTappedTrait] = useState<{ playerId: string; name: string } | null>(null);
  const [bluePickerPlayerId, setBluePickerPlayerId] = useState<string | null>(null);
  const [selectedBlueTrait, setSelectedBlueTrait] = useState<string>('');
  const [awakenPickerPlayerId, setAwakenPickerPlayerId] = useState<string | null>(null);
  const [selectedAwakenKey, setSelectedAwakenKey] = useState<string>('');
  const [itemOptionVal, setItemOptionVal] = useState<string>('');
  const [activeItemModalId, setActiveItemModalId] = useState<ItemId | null>(null);
  const ownedItems = ITEMS.filter((it) => (inventory[it.id] ?? 0) > 0);
  const selectedItemTarget = players[selectedGrindPlayerId];
  const teachCoaches = club.staffIds
    .map((id) => staffMap[id])
    .filter((s): s is StaffMember => Boolean(s && s.teachableTrait));
  const renderPlayerCard = (p: Player, label: string, isStarter: boolean) => {
    if (!p || !p.stats) return null;
    const rankBadge = getOvrRankBadge(p.overall ?? 700);
    const isGrindTarget = selectedGrindPlayerId === p.id;
    const masteryList = Object.values(p.masteries ?? {}).filter((m) => m.rank !== 'NONE');
    const pGoldTraits = p.traits?.goldTraits ?? [];
    const pBlueTraits = p.traits?.blueTraits ?? [];
    const pRedTraits = p.traits?.redTraits ?? [];
    const eligibleBlueTraits = BLUE_TRAITS.filter(
      (t) =>
        (!t.targetRoles || t.targetRoles.includes(p.primaryRole)) &&
        !pBlueTraits.includes(t.name)
    );
    const eligibleEvolutions: { source: string; target: string }[] = [];
    for (const bt of pBlueTraits) {
      for (const gt of TRAIT_EVOLUTION_MAP[bt] ?? []) {
        const gDef = TRAIT_BY_NAME[gt];
        if (
          !pGoldTraits.includes(gt) &&
          (!gDef?.targetRoles || gDef.targetRoles.includes(p.primaryRole))
        ) {
          eligibleEvolutions.push({ source: bt, target: gt });
        }
      }
    }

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
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              {(() => {
                const potHint = getPotentialHint(p.potential);
                return (
                  <span title={p.isCapRevealed ? '精密査定済み' : `${potHint.tip}（精密査定レポートで確定開示）`}>
                    {p.age}歳 /{' '}
                    {p.isCapRevealed ? (
                      <strong className="text-amber-300">Pot {p.potential}({getPotentialCap(p.potential)})</strong>
                    ) : (
                      <span className={potHint.cls}>{potHint.label}</span>
                    )}
                  </span>
                );
              })()}
              <span className={p.fatigue > 60 ? 'text-rose-400 font-bold' : 'text-emerald-300'}>
                疲{p.fatigue}%
              </span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>{(p.salaryPerYear ?? 0).toLocaleString()}Cr</span>
              <span>残{p.contractYearsLeft ?? 0}年</span>
            </div>
          </div>

          {/* 6能力値（ランク表示 + 伸びしろヒント / 精密査定時は上限表示） */}
          <div className="grid grid-cols-2 gap-1">
            {(['LAN', 'MEC', 'MOV', 'TMF', 'SUR', 'MAC'] as const).map((k) => {
              const cap = getStatCap(p, k);
              const isCapped = p.stats[k] >= cap;
              const statRank = getOvrRankBadge(p.stats[k]);
              const hint = getGrowthHint(p.stats[k], cap);
              return (
                <div
                  key={k}
                  title={p.isCapRevealed ? `上限: ${cap}` : hint.tip}
                  className="bg-slate-950/80 rounded px-1.5 py-0.5 border border-slate-800/80 flex justify-between items-center text-[10px] font-mono gap-1"
                >
                  <span className="flex items-center gap-1 shrink-0">
                    <span className="text-slate-500 text-[9px]">{k}</span>
                    <span className={`px-1 rounded text-[8px] font-bold border ${statRank.cls}`}>
                      {statRank.label}
                    </span>
                  </span>
                  <span className={`whitespace-nowrap ${isCapped ? 'text-emerald-300 font-bold' : 'text-slate-100 font-bold'}`}>
                    {p.stats[k]}
                    {p.isCapRevealed ? (
                      <span className="text-[9px] text-slate-400 font-normal">/{cap}</span>
                    ) : (
                      <span className={`ml-0.5 ${hint.cls}`}>{hint.icon}</span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 特殊能力（所持上限表示） */}
          <div className="flex items-center justify-between text-[9px] text-slate-400 pt-0.5">
            <span>特殊能力</span>
            <span className="font-mono">
              <span className="text-amber-300">金 {pGoldTraits.length}/{MAX_GOLD_TRAITS}</span>
              {' · '}
              <span className="text-sky-300">青 {pBlueTraits.length}/{MAX_BLUE_TRAITS}</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              ...pGoldTraits.map((t) => ({
                name: t,
                icon: '👑',
                cls: 'bg-amber-500/20 text-amber-300 border-amber-400/50 font-semibold',
              })),
              ...pBlueTraits.map((t) => ({
                name: t,
                icon: '🔷',
                cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
              })),
              ...pRedTraits.map((t) => ({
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
          {currentPhase === 'OFFSEASON' &&
            traitCoachingsUsed < MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR &&
            pBlueTraits.length < MAX_BLUE_TRAITS &&
            eligibleBlueTraits.length > 0 &&
            onTeachBlueTrait && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    if (bluePickerPlayerId === p.id) {
                      setBluePickerPlayerId(null);
                    } else {
                      setBluePickerPlayerId(p.id);
                      setSelectedBlueTrait(eligibleBlueTraits[0].name);
                    }
                  }}
                  className="w-full px-2 py-1 rounded text-[10px] font-medium bg-sky-700 hover:bg-sky-600 text-white cursor-pointer"
                >
                  📘 青特指導 (残{MAX_SPECIAL_TRAIT_COACHINGS_PER_YEAR - traitCoachingsUsed}回 / {blueCoachingCost.toLocaleString()}Cr)
                </button>
                {bluePickerPlayerId === p.id && (
                  <div className="flex items-center gap-1">
                    <select
                      value={selectedBlueTrait}
                      onChange={(e) => setSelectedBlueTrait(e.target.value)}
                      className="flex-1 min-w-0 px-1 py-0.5 rounded text-[10px] bg-slate-950 border border-sky-500/50 text-sky-200"
                    >
                      {eligibleBlueTraits.map((t) => (
                        <option key={t.id} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        onTeachBlueTrait(p.id, selectedBlueTrait || eligibleBlueTraits[0].name);
                        setBluePickerPlayerId(null);
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer shrink-0"
                    >
                      習得
                    </button>
                  </div>
                )}
              </div>
            )}
          {eligibleEvolutions.length > 0 &&
            pGoldTraits.length < MAX_GOLD_TRAITS &&
            onAwakenGoldTrait && (
              p.overall >= GOLD_AWAKEN_MIN_OVR ? (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (eligibleEvolutions.length === 1) {
                        onAwakenGoldTrait(p.id, eligibleEvolutions[0].source, eligibleEvolutions[0].target);
                      } else if (awakenPickerPlayerId === p.id) {
                        setAwakenPickerPlayerId(null);
                      } else {
                        setAwakenPickerPlayerId(p.id);
                        setSelectedAwakenKey(`${eligibleEvolutions[0].source}::${eligibleEvolutions[0].target}`);
                      }
                    }}
                    className="w-full px-2 py-1 rounded text-[10px] font-bold bg-amber-600 hover:bg-amber-500 text-slate-950 cursor-pointer"
                  >
                    👑 金特覚醒 ({goldAwakeningCost.toLocaleString()}Cr)
                  </button>
                  {awakenPickerPlayerId === p.id && eligibleEvolutions.length > 1 && (
                    <div className="flex items-center gap-1">
                      <select
                        value={selectedAwakenKey}
                        onChange={(e) => setSelectedAwakenKey(e.target.value)}
                        className="flex-1 min-w-0 px-1 py-0.5 rounded text-[10px] bg-slate-950 border border-amber-500/50 text-amber-200"
                      >
                        {eligibleEvolutions.map((ev) => (
                          <option key={`${ev.source}::${ev.target}`} value={`${ev.source}::${ev.target}`}>
                            {ev.source} → {ev.target}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const [src, tgt] = (selectedAwakenKey || `${eligibleEvolutions[0].source}::${eligibleEvolutions[0].target}`).split('::');
                          onAwakenGoldTrait(p.id, src, tgt);
                          setAwakenPickerPlayerId(null);
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer shrink-0"
                      >
                        覚醒
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[9px] text-amber-400/70 text-center">
                  👑 金特覚醒候補あり (OVR {GOLD_AWAKEN_MIN_OVR}〜)
                </p>
              )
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
          外国人枠: 最大2名 / ⏫大 🔼有 ▫️微 MAX限界（精密査定で上限開示）
        </span>
      </div>
      {onUseItem && (
        <div className="p-2.5 rounded-xl border border-indigo-500/30 bg-slate-900/90 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-indigo-300">
              🎒 所持アイテム
              <span className="ml-2 text-[11px] font-normal text-slate-400">
                使用対象: <strong className="text-amber-300">{selectedItemTarget?.name ?? '未選択'}</strong>（カードの「特訓対象にする」で切替）
              </span>
            </span>
          </div>
          {ownedItems.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              アイテムを所持していません（施設タブのクラブショップで購入、または国際大会の報酬で獲得できます）。
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {ownedItems.map((it) => {
                const cnt = inventory[it.id] ?? 0;
                const needsOption =
                  it.id === 'BLUE_TRAIT_BOOK' ||
                  it.id === 'GOLD_AWAKEN_SCROLL' ||
                  it.id === 'MASTERY_BOOST_BOOK' ||
                  (it.id === 'MENTAL_MANUAL' && (selectedItemTarget?.traits.redTraits.length ?? 0) > 1);
                return (
                  <button
                    key={it.id}
                    type="button"
                    disabled={!selectedItemTarget}
                    title={it.description}
                    onClick={() => {
                      if (!selectedItemTarget) return;
                      if (!needsOption) {
                        onUseItem(it.id, selectedItemTarget.id);
                        setActiveItemModalId(null);
                      } else if (activeItemModalId === it.id) {
                        setActiveItemModalId(null);
                      } else {
                        setActiveItemModalId(it.id);
                        setItemOptionVal('');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                      activeItemModalId === it.id
                        ? 'bg-indigo-500 text-white border-indigo-400'
                        : 'bg-slate-950 text-slate-200 border-slate-700 hover:border-indigo-400'
                    }`}
                  >
                    {it.icon} {it.name} <span className="text-amber-300 font-mono">×{cnt}</span>
                  </button>
                );
              })}
            </div>
          )}
          {activeItemModalId && selectedItemTarget && (() => {
            const p = selectedItemTarget;
            if (activeItemModalId === 'BLUE_TRAIT_BOOK') {
              const opts = BLUE_TRAITS.filter(
                (t) => (!t.targetRoles || t.targetRoles.includes(p.primaryRole)) && !p.traits.blueTraits.includes(t.name)
              );
              const val = itemOptionVal || opts[0]?.name || '';
              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800 text-xs">
                  <span className="text-sky-300 font-bold">📘 青特を選択:</span>
                  <select
                    value={val}
                    onChange={(e) => setItemOptionVal(e.target.value)}
                    className="px-2 py-1 rounded bg-slate-950 border border-sky-500/50 text-sky-200 text-xs"
                  >
                    {opts.map((t) => (
                      <option key={t.id} value={t.name}>{t.name} ({t.timing})</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!val}
                    onClick={() => {
                      onUseItem('BLUE_TRAIT_BOOK', p.id, { traitName: val });
                      setActiveItemModalId(null);
                    }}
                    className="px-3 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    使用する
                  </button>
                </div>
              );
            }
            if (activeItemModalId === 'GOLD_AWAKEN_SCROLL') {
              const evs: { source: string; target: string }[] = [];
              for (const bt of p.traits.blueTraits) {
                for (const gt of TRAIT_EVOLUTION_MAP[bt] ?? []) {
                  const gDef = TRAIT_BY_NAME[gt];
                  if (!p.traits.goldTraits.includes(gt) && (!gDef?.targetRoles || gDef.targetRoles.includes(p.primaryRole))) {
                    evs.push({ source: bt, target: gt });
                  }
                }
              }
              const defKey = evs[0] ? `${evs[0].source}::${evs[0].target}` : '';
              const val = itemOptionVal || defKey;
              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800 text-xs">
                  <span className="text-amber-300 font-bold">👑 覚醒ルートを選択:</span>
                  {evs.length === 0 ? (
                    <span className="text-rose-300">進化可能な青特がありません</span>
                  ) : (
                    <>
                      <select
                        value={val}
                        onChange={(e) => setItemOptionVal(e.target.value)}
                        className="px-2 py-1 rounded bg-slate-950 border border-amber-500/50 text-amber-200 text-xs"
                      >
                        {evs.map((ev) => (
                          <option key={`${ev.source}::${ev.target}`} value={`${ev.source}::${ev.target}`}>
                            {ev.source} → {ev.target}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const [src, tgt] = val.split('::');
                          onUseItem('GOLD_AWAKEN_SCROLL', p.id, { sourceBlueTrait: src, targetGoldTrait: tgt });
                          setActiveItemModalId(null);
                        }}
                        className="px-3 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        覚醒する
                      </button>
                    </>
                  )}
                </div>
              );
            }
            if (activeItemModalId === 'MASTERY_BOOST_BOOK') {
              const champs = getChampionsForRole(p.primaryRole).filter((c) => (p.masteries[c.id]?.rank ?? 'NONE') !== 'GOD');
              const val = itemOptionVal || champs[0]?.id || '';
              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800 text-xs">
                  <span className="text-emerald-300 font-bold">🎮 チャンプを選択:</span>
                  <select
                    value={val}
                    onChange={(e) => setItemOptionVal(e.target.value)}
                    className="px-2 py-1 rounded bg-slate-950 border border-emerald-500/50 text-emerald-200 text-xs"
                  >
                    {champs.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!val}
                    onClick={() => {
                      onUseItem('MASTERY_BOOST_BOOK', p.id, { champId: val });
                      setActiveItemModalId(null);
                    }}
                    className="px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    熟練度UP
                  </button>
                </div>
              );
            }
            if (activeItemModalId === 'MENTAL_MANUAL') {
              const val = itemOptionVal || p.traits.redTraits[0] || '';
              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800 text-xs">
                  <span className="text-rose-300 font-bold">🧠 消去する赤特:</span>
                  <select
                    value={val}
                    onChange={(e) => setItemOptionVal(e.target.value)}
                    className="px-2 py-1 rounded bg-slate-950 border border-rose-500/50 text-rose-200 text-xs"
                  >
                    {p.traits.redTraits.map((rt) => (
                      <option key={rt} value={rt}>{rt}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!val}
                    onClick={() => {
                      onUseItem('MENTAL_MANUAL', p.id, { traitName: val });
                      setActiveItemModalId(null);
                    }}
                    className="px-3 py-1 rounded bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer"
                  >
                    消去する
                  </button>
                </div>
              );
            }
            return null;
          })()}
        </div>
      )}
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
                    {(() => {
                      const apPotHint = getPotentialHint(ap.potential);
                      return (
                        <p
                          className="text-[10px] text-slate-400"
                          title={ap.isCapRevealed ? '精密査定済み' : `${apPotHint.tip}（精密査定レポートで確定開示）`}
                        >
                          {ap.age}歳 /{' '}
                          {ap.isCapRevealed ? (
                            <>Pot <strong className="text-amber-300">{ap.potential}({getPotentialCap(ap.potential)})</strong></>
                          ) : (
                            <span className={apPotHint.cls}>{apPotHint.label}</span>
                          )}{' '}
                          / {(ap.salaryPerYear ?? 0).toLocaleString()}Cr
                        </p>
                      );
                    })()}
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
