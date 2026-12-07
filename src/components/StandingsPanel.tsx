'use client';

import React, { useState } from 'react';
import { REGIONS } from '@/data/regions';
import {
  ActiveInternationalTournament,
  Club,
  RegionId,
  ScheduledMatch,
  SeasonPhase,
  TournamentRecord,
} from '@/types/game';

interface StandingsPanelProps {
  clubs: Record<string, Club>;
  playerClubId: string;
  playerRegionId: RegionId;
  currentWeek: number;
  currentPhase?: SeasonPhase;
  schedule?: ScheduledMatch[];
  tournamentHistory?: TournamentRecord[];
  activeInternational?: ActiveInternationalTournament | null;
}

export default function StandingsPanel({
  clubs,
  playerClubId,
  playerRegionId,
  currentWeek,
  currentPhase = 'OFFSEASON',
  schedule = [],
  tournamentHistory = [],
  activeInternational,
}: StandingsPanelProps) {
  const playerClub = clubs[playerClubId];
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(playerRegionId);
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3>(playerClub.tier);
  const [showFormatGuide, setShowFormatGuide] = useState(false);

  const rawTierClubs = Object.values(clubs).filter(
    (c) => c.regionId === selectedRegion && c.tier === selectedTier
  );

  const sortClubs = (list: Club[]) =>
    [...list].sort((a, b) => {
      if (b.splitWins !== a.splitWins) return b.splitWins - a.splitWins;
      if (b.splitGameDiff !== a.splitGameDiff) return b.splitGameDiff - a.splitGameDiff;
      return b.championshipPoints - a.championshipPoints;
    });

  const regionCfg = REGIONS[selectedRegion];
  const activeFormat =
    currentWeek <= 16
      ? regionCfg.splitFormats.split1
      : currentWeek <= 32
      ? regionCfg.splitFormats.split2
      : regionCfg.splitFormats.split3;

  // フォーマットに応じたグループ分割（Group A/B、North/South、登竜門/涅槃、スイスなど）
  const standingGroups: { title: string; list: Club[]; isSwiss?: boolean }[] = (() => {
    if (rawTierClubs.length === 0) return [];
    const mid = Math.ceil(rawTierClubs.length / 2);

    if (
      activeFormat === 'BO3_2GROUP_SINGLE_RR' ||
      activeFormat === 'BO3_2GROUP_DOUBLE_RR' ||
      activeFormat === 'BO3_GSL'
    ) {
      const labelA = selectedRegion === 'VCL' ? 'Group Valoria' : 'Group A';
      const labelB = selectedRegion === 'VCL' ? 'Group Imperium' : 'Group B';
      return [
        { title: labelA, list: sortClubs(rawTierClubs.slice(0, mid)) },
        { title: labelB, list: sortClubs(rawTierClubs.slice(mid)) },
      ];
    }

    if (activeFormat === 'BO3_2DIV_INTERLEAGUE') {
      return [
        { title: 'North Division', list: sortClubs(rawTierClubs.slice(0, mid)) },
        { title: 'South Division', list: sortClubs(rawTierClubs.slice(mid)) },
      ];
    }

    if (activeFormat === 'BO3_2STAGE_UPPER_LOWER') {
      const isStage2 = schedule.some((m) => m.competitionName.includes('登竜門グループ'));
      if (isStage2) {
        const sortedAll = sortClubs(rawTierClubs);
        const upperCut = Math.max(2, Math.ceil(sortedAll.length * 0.57));
        return [
          { title: '登竜門グループ（上位組）', list: sortedAll.slice(0, upperCut) },
          { title: '涅槃グループ（下位組）', list: sortedAll.slice(upperCut) },
        ];
      }
      return [
        { title: 'Stage 1 — Group A', list: sortClubs(rawTierClubs.slice(0, mid)) },
        { title: 'Stage 1 — Group B', list: sortClubs(rawTierClubs.slice(mid)) },
      ];
    }

    if (activeFormat === 'BO3_SWISS') {
      return [{ title: 'スイスステージ（3勝突破 / 3敗脱落）', list: sortClubs(rawTierClubs), isSwiss: true }];
    }

    return [{ title: '総合順位表', list: sortClubs(rawTierClubs) }];
  })();

  // 現在進行中のフェーズに属するトーナメント試合のみ抽出（終了したら消える）
  const activeBracketMatches = schedule.filter((m) => {
    if (currentPhase === 'KICKOFF') return m.competitionName.includes('キックオフ');
    if (currentPhase === 'BLOCK_CUP') return m.competitionName.includes('ブロック杯');
    if (currentPhase === 'SPLIT_1') return m.competitionName.includes('Split 1 プレイオフ');
    if (currentPhase === 'SPLIT_2') return m.competitionName.includes('Split 2 プレイオフ');
    if (currentPhase === 'SPLIT_3') return m.competitionName.includes('Split 3 プレイオフ');
    if (currentPhase === 'SPRING_CLASH') return m.competitionName.includes('Spring Clash');
    if (currentPhase === 'MSI') {
      return m.competitionName.includes('MSI') || m.competitionName.includes('Tier 2 Cup');
    }
    if (currentPhase === 'PROMOTION') {
      return (
        m.competitionName.includes('シーズンファイナル') ||
        m.competitionName.includes('昇格入れ替え戦') ||
        m.competitionName.includes('プロモーション')
      );
    }
    if (currentPhase === 'NATIONS_FESTIVAL') return m.competitionName.includes('Nations Festival');
    if (currentPhase === 'WORLDS') return m.competitionName.includes('Worlds');
    return false;
  });

  const seasonFinalsMatches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('シーズンファイナル')
  );
  const domesticPlayoffMatches = activeBracketMatches.filter(
    (m) =>
      m.competitionName.includes('プレイオフ') &&
      !m.competitionName.includes('Spring Clash') &&
      !m.competitionName.includes('MSI') &&
      !m.competitionName.includes('Worlds')
  );
  const springClashPlayoffMatches = activeBracketMatches.filter(
    (m) =>
      m.competitionName.includes('Spring Clash STEP3') ||
      m.competitionName.includes('Spring Clash 決勝')
  );
  const msiKnockoutMatches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('MSI STEP3')
  );
  const tier2Step1Matches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('Tier 2 Cup STEP1')
  );
  const tier2Step3Matches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('Tier 2 Cup STEP3')
  );
  const kickoffBracketMatches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('キックオフ')
  );
  const blockCupBracketMatches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('ブロック杯 STEP2')
  );
  const worldsStep3Matches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('Worlds STEP3')
  );
  const worldsFinal8Matches = activeBracketMatches.filter((m) =>
    m.competitionName.includes('Worlds STEP4')
  );
  const otherMatches = activeBracketMatches.filter(
    (m) =>
      !m.competitionName.includes('シーズンファイナル') &&
      !m.competitionName.includes('プレイオフ') &&
      !m.competitionName.includes('Spring Clash STEP3') &&
      !m.competitionName.includes('Spring Clash 決勝') &&
      !m.competitionName.includes('MSI STEP3') &&
      !m.competitionName.includes('Tier 2 Cup STEP1') &&
      !m.competitionName.includes('Tier 2 Cup STEP3') &&
      !m.competitionName.includes('キックオフ') &&
      !m.competitionName.includes('ブロック杯 STEP2') &&
      !m.competitionName.includes('Worlds STEP3') &&
      !m.competitionName.includes('Worlds STEP4')
  );

  const renderBracketBox = (m?: ScheduledMatch, placeholderTitle?: string) => {
    if (!m) {
      return (
        <div className="p-3 rounded-lg bg-slate-950/60 border border-dashed border-slate-800 text-xs text-slate-500 flex items-center justify-center min-h-[76px]">
          {placeholderTitle ?? '対戦未定 (TBD)'}
        </div>
      );
    }
    const home = clubs[m.homeClubId];
    const away = clubs[m.awayClubId];
    if (!home || !away) return null;
    const homeWon = m.isCompleted && m.winnerClubId === home.id;
    const awayWon = m.isCompleted && m.winnerClubId === away.id;

    return (
      <div className="rounded-lg bg-slate-950 border border-slate-700/80 overflow-hidden text-xs shadow-md">
        <div className="px-2.5 py-1 bg-slate-900/90 border-b border-slate-800 flex justify-between text-[10px] font-mono text-amber-400">
          <span className="truncate">{m.competitionName.replace(/\(Bo\d\)/, '').trim()}</span>
          <span>W{m.week}</span>
        </div>
        <div
          className={`flex justify-between items-center px-2.5 py-1.5 border-b border-slate-800/60 ${
            homeWon
              ? 'bg-emerald-500/15 text-emerald-300 font-bold'
              : home.id === playerClubId
              ? 'text-amber-200 font-semibold'
              : 'text-slate-200'
          }`}
        >
          <span className="truncate">[{home.shortName}] {home.name}</span>
          <span className="font-mono ml-2">{m.isCompleted ? m.homeScore : '-'}</span>
        </div>
        <div
          className={`flex justify-between items-center px-2.5 py-1.5 ${
            awayWon
              ? 'bg-emerald-500/15 text-emerald-300 font-bold'
              : away.id === playerClubId
              ? 'text-amber-200 font-semibold'
              : 'text-slate-200'
          }`}
        >
          <span className="truncate">[{away.shortName}] {away.name}</span>
          <span className="font-mono ml-2">{m.isCompleted ? m.awayScore : '-'}</span>
        </div>
      </div>
    );
  };

  // 国内プレイオフ トーナメント表 (VCL 6チーム制 / 汎用4チーム制)
  const renderDomesticBracket = () => {
    const isVclStepladder = domesticPlayoffMatches.some((m) => m.competitionName.includes('シード決定戦'));
    const isVclDe = domesticPlayoffMatches.some((m) => m.competitionName.includes('勝者側SF1'));
    const isDe4 = !isVclDe && domesticPlayoffMatches.some((m) => m.competitionName.includes('勝者側R1-A')) && !domesticPlayoffMatches.some((m) => m.competitionName.includes('1回戦-A'));
    const isSe6 = domesticPlayoffMatches.some((m) => m.competitionName.includes('準々決勝 QF1'));
    const isLadderSeq = domesticPlayoffMatches.some((m) => m.competitionName.includes('ステップ1'));
    const isAslSpecial = domesticPlayoffMatches.some((m) => m.competitionName.includes('勝者側1回戦-A') || m.competitionName.includes('ベスト4決定戦-A'));

    if (isDe4) {
      const ubA = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側R1-A'));
      const ubB = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側R1-B'));
      const ubF = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側決勝'));
      const lb1 = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側R1'));
      const lbF = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側決勝'));
      const gf = domesticPlayoffMatches.find((m) => m.competitionName.includes('グランドファイナル'));
      return (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
          <div className="space-y-2.5">
            <p className="text-[11px] font-mono text-sky-300 font-bold">勝者側1回戦 (Bo5)</p>
            {renderBracketBox(ubA, '勝者側R1-A')}
            {renderBracketBox(ubB, '勝者側R1-B')}
          </div>
          <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-amber-300 font-bold">勝者側決勝 & 敗者側R1</p>
            {renderBracketBox(ubF, '勝者側決勝')}
            {renderBracketBox(lb1, '敗者側R1')}
          </div>
          <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-amber-300 font-bold">敗者側決勝</p>
            {renderBracketBox(lbF, '敗者側決勝')}
          </div>
          <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-emerald-700/60">
            <p className="text-[11px] font-mono text-emerald-300 font-bold">グランドファイナル</p>
            {renderBracketBox(gf, 'グランドファイナル (Bo5)')}
          </div>
        </div>
      );
    }

    if (isSe6) {
      const qf1 = domesticPlayoffMatches.find((m) => m.competitionName.includes('QF1'));
      const qf2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('QF2'));
      const sf1 = domesticPlayoffMatches.find((m) => m.competitionName.includes('SF1'));
      const sf2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('SF2'));
      const fin = domesticPlayoffMatches.find((m) => m.competitionName.includes('決勝') && !m.competitionName.includes('準決勝') && !m.competitionName.includes('準々'));
      return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <div className="space-y-2.5">
            <p className="text-[11px] font-mono text-sky-300 font-bold">準々決勝 (Bo5)</p>
            {renderBracketBox(qf1, 'QF1')}
            {renderBracketBox(qf2, 'QF2')}
          </div>
          <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-amber-300 font-bold">準決勝 (1・2位シード)</p>
            {renderBracketBox(sf1, 'SF1')}
            {renderBracketBox(sf2, 'SF2')}
          </div>
          <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-emerald-700/60">
            <p className="text-[11px] font-mono text-emerald-300 font-bold">決勝戦 (Bo5)</p>
            {renderBracketBox(fin, '決勝戦')}
          </div>
        </div>
      );
    }

    if (isLadderSeq || isAslSpecial) {
      return (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {domesticPlayoffMatches.map((m) => (
            <div key={m.id}>{renderBracketBox(m)}</div>
          ))}
        </div>
      );
    }

    if (isVclStepladder) {
      const seed = domesticPlayoffMatches.find((m) => m.competitionName.includes('シード決定戦'));
      const r1a = domesticPlayoffMatches.find((m) => m.competitionName.includes('R1-A'));
      const r1b = domesticPlayoffMatches.find((m) => m.competitionName.includes('R1-B'));
      const r2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('プレイオフ R2'));
      const sf = domesticPlayoffMatches.find((m) => m.competitionName.includes('準決勝'));
      const final = domesticPlayoffMatches.find((m) => m.competitionName.includes('決勝') && !m.competitionName.includes('準決勝'));
      const champ = final?.isCompleted && final.winnerClubId ? clubs[final.winnerClubId] : null;
      return (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
          <div className="space-y-2.5">
            <p className="text-[11px] font-mono text-sky-300 font-bold">シード戦 & R1 (Bo5)</p>
            {renderBracketBox(seed, 'シード決定戦 (A1 vs B1)')}
            {renderBracketBox(r1a, 'R1-A (A2 vs B3)')}
            {renderBracketBox(r1b, 'R1-B (B2 vs A3)')}
          </div>
          <div className="space-y-3 md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-indigo-300 font-bold">R2 & 準決勝 (Bo5)</p>
            {renderBracketBox(r2, 'R2 (R1-A勝者 vs R1-B勝者)')}
            {renderBracketBox(sf, '準決勝 (シード敗者 vs R2勝者)')}
          </div>
          <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-amber-300 font-bold">決勝戦 (Bo5)</p>
            {renderBracketBox(final, '決勝 (シード勝者 vs 準決勝勝者)')}
          </div>
          <div className="md:pl-3 md:border-l-2 md:border-slate-700">
            <p className="text-[11px] font-mono text-emerald-300 font-bold mb-2">優勝</p>
            <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 text-center min-h-[76px] flex flex-col justify-center">
              {champ ? (
                <>
                  <span className="text-xs text-amber-400 font-bold">🏆 CHAMPION</span>
                  <span className="text-sm font-bold text-white mt-0.5">[{champ.shortName}] {champ.name}</span>
                </>
              ) : (
                <span className="text-xs text-slate-500">決勝勝者待ち</span>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (isVclDe) {
      const r1a = domesticPlayoffMatches.find((m) => m.competitionName.includes('プレイオフ R1-A'));
      const r1b = domesticPlayoffMatches.find((m) => m.competitionName.includes('プレイオフ R1-B'));
      const ubSf1 = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側SF1'));
      const ubSf2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側SF2'));
      const ubFin = domesticPlayoffMatches.find((m) => m.competitionName.includes('勝者側決勝'));
      const lbR1a = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側R1-A'));
      const lbR1b = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側R1-B'));
      const lbR2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側R2'));
      const lbFin = domesticPlayoffMatches.find((m) => m.competitionName.includes('敗者側決勝'));
      const gf = domesticPlayoffMatches.find((m) => m.competitionName.includes('グランドファイナル'));
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
            <div className="space-y-2.5">
              <p className="text-[11px] font-mono text-sky-300 font-bold">R1 (3〜6位)</p>
              {renderBracketBox(r1a, 'R1-A (3位 vs 6位)')}
              {renderBracketBox(r1b, 'R1-B (4位 vs 5位)')}
            </div>
            <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-slate-700">
              <p className="text-[11px] font-mono text-sky-300 font-bold">勝者側SF (1・2位合流)</p>
              {renderBracketBox(ubSf1, '勝者側SF1 (1位 vs R1-B勝者)')}
              {renderBracketBox(ubSf2, '勝者側SF2 (2位 vs R1-A勝者)')}
            </div>
            <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-slate-700">
              <p className="text-[11px] font-mono text-amber-300 font-bold">勝者側決勝 & 敗者側</p>
              {renderBracketBox(ubFin, '勝者側決勝')}
              {renderBracketBox(lbFin, '敗者側決勝')}
            </div>
            <div className="space-y-2.5 md:pl-3 md:border-l-2 md:border-amber-600/60">
              <p className="text-[11px] font-mono text-emerald-300 font-bold">グランドファイナル</p>
              {renderBracketBox(gf, 'グランドファイナル (Bo5)')}
            </div>
          </div>
          {(lbR1a || lbR1b || lbR2) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-800">
              {renderBracketBox(lbR1a, '敗者側R1-A')}
              {renderBracketBox(lbR1b, '敗者側R1-B')}
              {renderBracketBox(lbR2, '敗者側R2')}
            </div>
          )}
        </div>
      );
    }

    const sf1 = domesticPlayoffMatches.find((m) => m.competitionName.includes('SF1'));
    const sf2 = domesticPlayoffMatches.find((m) => m.competitionName.includes('SF2'));
    const final = domesticPlayoffMatches.find(
      (m) => m.competitionName.includes('決勝') && !m.competitionName.includes('準決勝')
    );
    const champ = final?.isCompleted && final.winnerClubId ? clubs[final.winnerClubId] : null;

    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
        {/* 左列: 準決勝 2試合 */}
        <div className="space-y-4">
          <p className="text-[11px] font-mono text-sky-300 font-bold">準決勝 (Bo5)</p>
          {renderBracketBox(sf1, '準決勝 SF1 (1位 vs 4位)')}
          {renderBracketBox(sf2, '準決勝 SF2 (2位 vs 3位)')}
        </div>

        {/* 中央列: 決勝（コネクタ線付き） */}
        <div className="relative flex flex-col justify-center space-y-2 md:pl-4 md:border-l-2 md:border-slate-700">
          <p className="text-[11px] font-mono text-amber-300 font-bold">決勝戦 (Bo5)</p>
          {renderBracketBox(final, '決勝 (SF1勝者 vs SF2勝者)')}
        </div>

        {/* 右列: 優勝クラブ */}
        <div className="md:pl-4 md:border-l-2 md:border-slate-700">
          <p className="text-[11px] font-mono text-emerald-300 font-bold mb-2">優勝</p>
          <div className="p-4 rounded-xl bg-slate-950 border border-amber-500/40 text-center min-h-[76px] flex flex-col justify-center">
            {champ ? (
              <>
                <span className="text-xs text-amber-400 font-bold">🏆 CHAMPION</span>
                <span className="text-sm font-bold text-white mt-0.5">
                  [{champ.shortName}] {champ.name}
                </span>
              </>
            ) : (
              <span className="text-xs text-slate-500">決勝勝者待ち</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  // シーズンファイナル 4チームDE トーナメント表
  const renderSeasonFinalsBracket = () => {
    const m1 = seasonFinalsMatches.find((m) => m.competitionName.includes('M1'));
    const m2 = seasonFinalsMatches.find((m) => m.competitionName.includes('M2'));
    const m3 = seasonFinalsMatches.find((m) => m.competitionName.includes('M3'));
    const m4 = seasonFinalsMatches.find((m) => m.competitionName.includes('M4'));
    const m5 = seasonFinalsMatches.find((m) => m.competitionName.includes('M5'));
    const m6 = seasonFinalsMatches.find((m) => m.competitionName.includes('M6'));

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
          <div className="space-y-3">
            <p className="text-[11px] font-mono text-sky-300 font-bold">勝者側1回戦</p>
            {renderBracketBox(m1, 'M1 (#1 vs #4)')}
            {renderBracketBox(m2, 'M2 (#2 vs #3)')}
          </div>
          <div className="space-y-3 md:pl-4 md:border-l-2 md:border-sky-800/70">
            <p className="text-[11px] font-mono text-amber-300 font-bold">勝者側決勝(M3) / 敗者側1回戦(M4)</p>
            {renderBracketBox(m3, 'M3 勝者側決勝')}
            {renderBracketBox(m4, 'M4 敗者側1回戦')}
          </div>
          <div className="space-y-3 md:pl-4 md:border-l-2 md:border-rose-800/70">
            <p className="text-[11px] font-mono text-rose-300 font-bold">敗者側決勝 (M5)</p>
            {renderBracketBox(m5, 'M5 (M3敗者 vs M4勝者)')}
          </div>
          <div className="space-y-3 md:pl-4 md:border-l-2 md:border-emerald-700/70">
            <p className="text-[11px] font-mono text-emerald-300 font-bold">決勝 / 昇格戦進出決定 (M6)</p>
            {renderBracketBox(m6, 'M6 (M3勝者 vs M5勝者)')}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* 🌍 開催中国際大会（Spring Clash / MSI / Worlds）全チームグループ・スイス順位表 */}
      {activeInternational && (
        <div className="rounded-xl border border-indigo-500/40 bg-slate-900 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-indigo-300 text-sm">
                🌍 国際大会：{activeInternational.name}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">{activeInternational.stepLabel}</p>
            </div>
            <span
              className={`text-[11px] px-2.5 py-1 rounded font-bold border ${
                activeInternational.isHardFearless
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
              }`}
            >
              {activeInternational.isHardFearless ? 'ハードフィアレス適用' : '通常ドラフト'}
            </span>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {Array.from(new Set(activeInternational.standings.map((s) => s.group))).map((grpName) => {
              const entries = activeInternational.standings
                .filter((s) => s.group === grpName)
                .sort((a, b) => (b.wins - b.losses) - (a.wins - a.losses) || b.wins - a.wins);
              return (
                <div key={grpName} className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-900 text-xs font-bold text-amber-300 border-b border-slate-800">
                    {grpName}
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 font-mono border-b border-slate-800/80">
                      <tr>
                        <th className="py-1.5 px-3">チーム</th>
                        <th className="py-1.5 px-3 text-right">勝-敗</th>
                        <th className="py-1.5 px-3 text-right">状況</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {entries.map((e) => {
                        const c = clubs[e.clubId];
                        if (!c) return null;
                        return (
                          <tr
                            key={e.clubId}
                            className={
                              c.id === playerClubId
                                ? 'bg-amber-500/15 text-amber-200 font-bold'
                                : 'text-slate-200'
                            }
                          >
                            <td className="py-1.5 px-3">
                              <span className="font-mono text-slate-400 mr-1.5">[{c.regionId}]</span>
                              {c.name}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono">
                              {e.wins}-{e.losses}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                  e.status === 'QUALIFIED'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : e.status === 'ELIMINATED'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-sky-500/20 text-sky-300'
                                }`}
                              >
                                {e.status === 'QUALIFIED'
                                  ? '突破'
                                  : e.status === 'ELIMINATED'
                                  ? '敗退'
                                  : '進行中'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 進行中のプレイオフ / シーズンファイナル / 大会トーナメント表 */}
      {activeBracketMatches.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-slate-900 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-amber-300 text-sm">
              🏆 開催中トーナメント表（第{currentWeek}ターン）
            </h3>
            <span className="text-[11px] text-slate-400">
              ※現在のスプリット／大会終了後に自動で非表示になります
            </span>
          </div>

          {domesticPlayoffMatches.length > 0 && renderDomesticBracket()}
          {springClashPlayoffMatches.length > 0 && (() => {
            const sf1 = springClashPlayoffMatches.find((m) => m.competitionName.includes('SF1')) ?? springClashPlayoffMatches[0];
            const sf2 = springClashPlayoffMatches.find((m) => m.competitionName.includes('SF2'));
            const final = springClashPlayoffMatches.find((m) => m.competitionName.includes('Spring Clash 決勝'));
            const champ = final?.isCompleted && final.winnerClubId ? clubs[final.winnerClubId] : null;
            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                <div className="space-y-4">
                  <p className="text-[11px] font-mono text-sky-300 font-bold">準決勝 (Bo5)</p>
                  {renderBracketBox(sf1, '準決勝 SF1 (A1位 vs B2位)')}
                  {renderBracketBox(sf2, '準決勝 SF2 (B1位 vs A2位)')}
                </div>
                <div className="relative flex flex-col justify-center space-y-2 md:pl-4 md:border-l-2 md:border-slate-700">
                  <p className="text-[11px] font-mono text-amber-300 font-bold">決勝戦 (Bo5)</p>
                  {renderBracketBox(final, '決勝 (SF1勝者 vs SF2勝者)')}
                </div>
                <div className="md:pl-4 md:border-l-2 md:border-slate-700">
                  <p className="text-[11px] font-mono text-emerald-300 font-bold mb-2">優勝</p>
                  <div className="p-4 rounded-xl bg-slate-950 border border-amber-500/40 text-center min-h-[76px] flex flex-col justify-center">
                    {champ ? (
                      <>
                        <span className="text-xs text-amber-400 font-bold">🏆 CHAMPION</span>
                        <span className="text-sm font-bold text-white mt-0.5">
                          [{champ.shortName}] {champ.name}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-slate-500">決勝勝者待ち</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
          {msiKnockoutMatches.length > 0 && (() => {
            const fm = (tag: string) => msiKnockoutMatches.find((m) => m.competitionName.includes(tag));
            const gf = fm('グランドファイナル');
            const champ = gf?.isCompleted && gf.winnerClubId ? clubs[gf.winnerClubId] : null;
            return (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-sky-300">▲ Upper Bracket（勝者側）& グランドファイナル</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">UB 準々決勝 (Bo5)</p>
                      {renderBracketBox(fm('QF1'), 'QF1')}
                      {renderBracketBox(fm('QF2'), 'QF2')}
                      {renderBracketBox(fm('QF3'), 'QF3')}
                      {renderBracketBox(fm('QF4'), 'QF4')}
                    </div>
                    <div className="space-y-4 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">UB 準決勝 (Bo5)</p>
                      {renderBracketBox(fm('UB準決勝 SF1'), 'UB SF1')}
                      {renderBracketBox(fm('UB準決勝 SF2'), 'UB SF2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-amber-300">UB 決勝 (Bo5)</p>
                      {renderBracketBox(fm('UB決勝'), 'UB Final')}
                    </div>
                    <div className="space-y-3 md:pl-3 md:border-l-2 md:border-amber-500/60">
                      <p className="text-[10px] font-mono text-emerald-300 font-bold">グランドファイナル (Bo5)</p>
                      {renderBracketBox(gf, 'Grand Final')}
                      <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 text-center">
                        {champ ? (
                          <>
                            <span className="text-[10px] text-amber-400 font-bold block">🏆 MSI CHAMPION</span>
                            <span className="text-xs font-bold text-white">[{champ.shortName}] {champ.name}</span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-500">王者決定待ち</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <p className="text-xs font-bold text-rose-300">▼ Lower Bracket（敗者側）</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">LB 1回戦 (Bo5)</p>
                      {renderBracketBox(fm('R1-A'), 'LB R1-A')}
                      {renderBracketBox(fm('R1-B'), 'LB R1-B')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 2回戦 (Bo5)</p>
                      {renderBracketBox(fm('R2-A'), 'LB R2-A')}
                      {renderBracketBox(fm('R2-B'), 'LB R2-B')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 準決勝 (Bo5)</p>
                      {renderBracketBox(fm('LB準決勝'), 'LB SF')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-rose-700/60">
                      <p className="text-[10px] font-mono text-amber-300">LB 決勝 (Bo5)</p>
                      {renderBracketBox(fm('LB決勝'), 'LB Final')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
          {tier2Step1Matches.length > 0 && (() => {
            const ft1 = (tag: string) => tier2Step1Matches.find((m) => m.competitionName.includes(tag));
            const wb = ft1('WB決勝');
            const dec = ft1('敗者復活');
            const q1 = wb?.isCompleted && wb.winnerClubId ? clubs[wb.winnerClubId] : null;
            const q2 = dec?.isCompleted && dec.winnerClubId ? clubs[dec.winnerClubId] : null;
            return (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-sky-300">▲ Tier 2 Cup STEP1 グループ GSL (Upper Bracket)</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">1回戦 (Bo3)</p>
                      {renderBracketBox(ft1('R1-A'), 'R1-A')}
                      {renderBracketBox(ft1('R1-B'), 'R1-B')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-amber-300">WB決勝 / 1位通過戦 (Bo3)</p>
                      {renderBracketBox(wb, 'WB Final')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-emerald-500/60">
                      <p className="text-[10px] font-mono text-emerald-300 font-bold">STEP2 進出枠</p>
                      <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-1.5 text-center">
                        <div className="text-[11px]">
                          <span className="text-emerald-400 font-bold mr-1">1位通過:</span>
                          <span className="text-white font-bold">
                            {q1 ? `[${q1.shortName}] ${q1.name}` : '未定'}
                          </span>
                        </div>
                        <div className="text-[11px]">
                          <span className="text-sky-400 font-bold mr-1">2位通過:</span>
                          <span className="text-white font-bold">
                            {q2 ? `[${q2.shortName}] ${q2.name}` : '未定'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <p className="text-xs font-bold text-rose-300">▼ Tier 2 Cup STEP1 Lower Bracket（敗者復活）</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">LB 1回戦 (Bo3)</p>
                      {renderBracketBox(ft1('LB1'), 'LB 1回戦')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-rose-700/60">
                      <p className="text-[10px] font-mono text-amber-300">敗者復活戦 / 2位通過戦 (Bo3)</p>
                      {renderBracketBox(dec, 'Decider Match')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
          {[
            { list: kickoffBracketMatches, title: '国内キックオフ (DE)', champTag: '🏆 KICKOFF CHAMPION' },
            { list: blockCupBracketMatches, title: '4地域ブロック杯 STEP2 (8強DE)', champTag: '🏆 REGIONAL CUP CHAMPION' },
          ].map(({ list, title, champTag }) => {
            if (list.length === 0) return null;
            const fm = (tag: string) => list.find((m) => m.competitionName.includes(tag));
            const gf = fm('グランドファイナル');
            const champ = gf?.isCompleted && gf.winnerClubId ? clubs[gf.winnerClubId] : null;
            return (
              <div key={title} className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-sky-300">▲ {title} Upper Bracket & グランドファイナル</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">UB 準々決勝 (Bo3)</p>
                      {renderBracketBox(fm('UB1'), 'UB1')}
                      {renderBracketBox(fm('UB2'), 'UB2')}
                      {renderBracketBox(fm('UB3'), 'UB3')}
                      {renderBracketBox(fm('UB4'), 'UB4')}
                    </div>
                    <div className="space-y-4 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">UB 準決勝 (Bo3)</p>
                      {renderBracketBox(fm('UB準決勝 SF1'), 'UB SF1')}
                      {renderBracketBox(fm('UB準決勝 SF2'), 'UB SF2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-amber-300">UB 決勝 (Bo3)</p>
                      {renderBracketBox(fm('UB決勝'), 'UB Final')}
                    </div>
                    <div className="space-y-3 md:pl-3 md:border-l-2 md:border-amber-500/60">
                      <p className="text-[10px] font-mono text-emerald-300 font-bold">グランドファイナル (Bo5)</p>
                      {renderBracketBox(gf, 'Grand Final')}
                      <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 text-center">
                        {champ ? (
                          <>
                            <span className="text-[10px] text-amber-400 font-bold block">{champTag}</span>
                            <span className="text-xs font-bold text-white">[{champ.shortName}] {champ.name}</span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-500">王者決定待ち</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <p className="text-xs font-bold text-rose-300">▼ {title} Lower Bracket</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">LB 1回戦 (Bo3)</p>
                      {renderBracketBox(fm('LB R1-1'), 'LB R1-1')}
                      {renderBracketBox(fm('LB R1-2'), 'LB R1-2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 2回戦 (Bo3)</p>
                      {renderBracketBox(fm('LB R2-1'), 'LB R2-1')}
                      {renderBracketBox(fm('LB R2-2'), 'LB R2-2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 準決勝 (Bo3)</p>
                      {renderBracketBox(fm('LB準決勝'), 'LB SF')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-rose-700/60">
                      <p className="text-[10px] font-mono text-amber-300">LB 決勝 (Bo3)</p>
                      {renderBracketBox(fm('LB決勝'), 'LB Final')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {tier2Step3Matches.length > 0 && (() => {
            const ft3 = (tag: string) => tier2Step3Matches.find((m) => m.competitionName.includes(tag));
            const gf = ft3('グランドファイナル');
            const champ = gf?.isCompleted && gf.winnerClubId ? clubs[gf.winnerClubId] : null;
            return (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-bold text-sky-300">▲ Tier 2 Cup STEP3 Upper Bracket（勝者側）& グランドファイナル</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">UB 準々決勝 (Bo3)</p>
                      {renderBracketBox(ft3('UB1'), 'UB1')}
                      {renderBracketBox(ft3('UB2'), 'UB2')}
                      {renderBracketBox(ft3('UB3'), 'UB3')}
                      {renderBracketBox(ft3('UB4'), 'UB4')}
                    </div>
                    <div className="space-y-4 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">UB 準決勝 (Bo3)</p>
                      {renderBracketBox(ft3('UB準決勝 SF1'), 'UB SF1')}
                      {renderBracketBox(ft3('UB準決勝 SF2'), 'UB SF2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-amber-300">UB 決勝 (Bo3)</p>
                      {renderBracketBox(ft3('UB決勝'), 'UB Final')}
                    </div>
                    <div className="space-y-3 md:pl-3 md:border-l-2 md:border-amber-500/60">
                      <p className="text-[10px] font-mono text-emerald-300 font-bold">グランドファイナル (Bo5)</p>
                      {renderBracketBox(gf, 'Grand Final')}
                      <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 text-center">
                        {champ ? (
                          <>
                            <span className="text-[10px] text-amber-400 font-bold block">🏆 TIER 2 CUP CHAMPION</span>
                            <span className="text-xs font-bold text-white">[{champ.shortName}] {champ.name}</span>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-500">王者決定待ち</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <p className="text-xs font-bold text-rose-300">▼ Tier 2 Cup STEP3 Lower Bracket（敗者側）</p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                    <div className="space-y-2">
                      <p className="text-[10px] font-mono text-slate-400">LB 1回戦 (Bo3)</p>
                      {renderBracketBox(ft3('LB R1-1'), 'LB R1-1')}
                      {renderBracketBox(ft3('LB R1-2'), 'LB R1-2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 2回戦 (Bo3)</p>
                      {renderBracketBox(ft3('LB R2-1'), 'LB R2-1')}
                      {renderBracketBox(ft3('LB R2-2'), 'LB R2-2')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                      <p className="text-[10px] font-mono text-slate-400">LB 準決勝 (Bo3)</p>
                      {renderBracketBox(ft3('LB準決勝'), 'LB SF')}
                    </div>
                    <div className="space-y-2 md:pl-3 md:border-l-2 md:border-rose-700/60">
                      <p className="text-[10px] font-mono text-amber-300">LB 決勝 (Bo3)</p>
                      {renderBracketBox(ft3('LB決勝'), 'LB Final')}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
          {worldsStep3Matches.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-sky-300">⚔️ Worlds STEP 3: 2段階ステップラダー (Bo5)</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <p className="text-[10px] font-mono text-slate-400">Round 1 (3位 vs 4位)</p>
                  {worldsStep3Matches.filter((m) => m.competitionName.includes('R1-')).map((m) => (
                    <div key={m.id}>{renderBracketBox(m)}</div>
                  ))}
                </div>
                <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                  <p className="text-[10px] font-mono text-amber-300">Round 2 (2位 vs R1勝者)</p>
                  {worldsStep3Matches.filter((m) => m.competitionName.includes('R2-')).map((m) => (
                    <div key={m.id}>{renderBracketBox(m)}</div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {worldsFinal8Matches.length > 0 && (() => {
            const fw = (tag: string) => worldsFinal8Matches.find((m) => m.competitionName.includes(tag));
            const gf = fw('決勝 (Bo7');
            const champ = gf?.isCompleted && gf.winnerClubId ? clubs[gf.winnerClubId] : null;
            return (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <p className="text-xs font-bold text-amber-300">👑 Worlds STEP 4: ファイナル8（決勝トーナメント）</p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                  <div className="space-y-2">
                    <p className="text-[10px] font-mono text-slate-400">準々決勝 (Bo5)</p>
                    {renderBracketBox(fw('QF1'), 'QF1')}
                    {renderBracketBox(fw('QF2'), 'QF2')}
                    {renderBracketBox(fw('QF3'), 'QF3')}
                    {renderBracketBox(fw('QF4'), 'QF4')}
                  </div>
                  <div className="space-y-4 md:pl-3 md:border-l-2 md:border-slate-700">
                    <p className="text-[10px] font-mono text-slate-400">準決勝 (Bo5)</p>
                    {renderBracketBox(fw('SF1'), 'SF1')}
                    {renderBracketBox(fw('SF2'), 'SF2')}
                  </div>
                  <div className="space-y-2 md:pl-3 md:border-l-2 md:border-slate-700">
                    <p className="text-[10px] font-mono text-amber-300">グランドファイナル (Bo7)</p>
                    {renderBracketBox(gf, 'Grand Final')}
                  </div>
                  <div className="md:pl-3 md:border-l-2 md:border-amber-500/60">
                    <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/40 text-center">
                      {champ ? (
                        <>
                          <span className="text-[10px] text-amber-400 font-bold block">👑 WORLD CHAMPION</span>
                          <span className="text-xs font-bold text-white">[{champ.shortName}] {champ.name}</span>
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-500">世界王者決定待ち</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
          {seasonFinalsMatches.length > 0 && renderSeasonFinalsBracket()}
          {otherMatches.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {otherMatches.map((m) => (
                <div key={m.id}>{renderBracketBox(m)}</div>
              ))}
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

        <div className="flex flex-wrap items-center gap-1.5">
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
          <button
            type="button"
            onClick={() => setShowFormatGuide(true)}
            className="px-3 py-1 rounded text-xs font-bold cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 transition-colors"
          >
            📖 各地域フォーマット説明書
          </button>
        </div>
      </div>

      {showFormatGuide && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white text-base">📖 全12リージョン フォーマット＆大会説明書</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Tier 1 は各リージョン固有のプレイオフ形式（Bo5）、Tier 2 / 3 は汎用4チームSE（Bo5）を採用しています。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormatGuide(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                閉じる ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              <div className="p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-500/40 space-y-1.5">
                <p className="font-bold text-indigo-300">
                  選択中のリージョン：{regionCfg.fullName} ({regionCfg.name} / {regionCfg.category === 'MAJOR' ? '6大メジャー' : '6マイナー'})
                </p>
                <p className="text-slate-300">{regionCfg.description}</p>
                <p className="text-[11px] font-mono text-amber-300">
                  Split 1: {regionCfg.splitFormats.split1} / Split 2: {regionCfg.splitFormats.split2} / Split 3: {regionCfg.splitFormats.split3}
                  {regionCfg.isAlwaysHardFearless ? ' ｜ 常時ハードフィアレス適用' : ''}
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-950 text-slate-400 font-mono">
                    <tr>
                      <th className="py-2 px-3">地域</th>
                      <th className="py-2 px-3">区分</th>
                      <th className="py-2 px-3">規模</th>
                      <th className="py-2 px-3">Split 1 / 2 / 3 レギュラー</th>
                      <th className="py-2 px-3">Tier 1 プレイオフ (Bo5)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-slate-200">
                    <tr><td className="py-2 px-3 font-bold text-amber-300">VCL</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">10T</td><td className="py-2 px-3">S1: 2組Bo3 2回 / S2・3: Bo3 2回</td><td className="py-2 px-3">S1: 6T変則ステップラダー / S2・3: 6T DE</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-amber-300">ASL</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">14T</td><td className="py-2 px-3">S1: 2組Bo3 1回 / S2・3: 2段階(登竜門/涅槃)</td><td className="py-2 px-3">S1: 8T変則DE / S2・3: 10Tハイブリッド</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-amber-300">FPL</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">10T</td><td className="py-2 px-3">S1: Bo1 2回 / S2: Bo1 3回 / S3: Bo3 1回</td><td className="py-2 px-3">S1: 6T SE / S2: 6T DE / S3: 8Tステップラダー</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-amber-300">ECL</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">10T</td><td className="py-2 px-3">全Split: Bo1 1回総当り</td><td className="py-2 px-3">S1・2: 4T DE / S3: 6T DE</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-amber-300">UPG</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">10T</td><td className="py-2 px-3">S1: 2組Bo3 1回 / S2・3: 2地区交流戦(Bo3)</td><td className="py-2 px-3">S1: 6TクロスオーバーSE / S2・3: 6T DE</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-rose-300">NEC ★HF</td><td className="py-2 px-3">MAJOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">S1: Bo3 1回 / S2・3: Bo3 2回</td><td className="py-2 px-3">S1: 4T DE / S2・3: 6T DE</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-sky-300">HGL</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">全Split: Bo3 2回総当り</td><td className="py-2 px-3">5T ステップラダー</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-sky-300">KCL</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">全Split: 2組 GSL (Bo3)</td><td className="py-2 px-3">4T ダブルエリミ</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-sky-300">SBL</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">全Split: スイス 3勝/3敗 (Bo3)</td><td className="py-2 px-3">4T シングルエリミ</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-sky-300">ZPL</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">6T</td><td className="py-2 px-3">全Split: Bo3 3回総当り</td><td className="py-2 px-3">3T キングオブザヒル</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-rose-300">MBL ★HF</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">S1・2: Bo3 1回 / S3: Bo3 2回</td><td className="py-2 px-3">6T ダブルエリミ</td></tr>
                    <tr><td className="py-2 px-3 font-bold text-sky-300">RPL</td><td className="py-2 px-3">MINOR</td><td className="py-2 px-3">8T</td><td className="py-2 px-3">全Split: Bo1 2回総当り</td><td className="py-2 px-3">6T シングルエリミ</td></tr>
                  </tbody>
                </table>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-slate-300">
                <p className="font-bold text-amber-300">🌍 四大国際大会・昇降格ルール</p>
                <p>• <strong>国内キックオフ & 4地域ブロック杯</strong>: Tier 1開幕の地域DE戦。メジャー上位3＋マイナー上位2の計10チームで4地域ブロック杯（DE）を開催。</p>
                <p>• <strong>Spring Clash (12T)</strong>: Split 1各地域王者が出場。上位地域にMSIプレイイン免除権。</p>
                <p>• <strong>MSI (18T)</strong>: プレイイン → 16Tスイス(3勝突破/3敗敗退) → 8Tダブルエリミ(Bo5・HF)。上位地域にWorlds追加枠。</p>
                <p>• <strong>プロモーションシリーズ</strong>: Tier 2/3シーズンファイナル勝者 vs 上位Tier最下位のBo5入れ替え戦。</p>
                <p>• <strong>Worlds (28T・全試合HF)</strong>: 12T GSLプレイイン → 20T(5×4組) → 12Tステップラダー → ファイナル8(決勝Bo7・Game7ブラインドピック)。</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-white text-sm">
              {regionCfg.fullName} — Tier {selectedTier}
            </h3>
            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
              {activeFormat}
            </span>
          </div>
          {regionCfg.isAlwaysHardFearless && (
            <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
              常時ハードフィアレス
            </span>
          )}
        </div>

        {rawTierClubs.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">
            このリージョンの Tier {selectedTier} クラブデータはありません。
          </p>
        ) : (
          <div className="divide-y divide-slate-800">
            {standingGroups.map((grp) => (
              <div key={grp.title}>
                {standingGroups.length > 1 || grp.isSwiss ? (
                  <div className="px-4 py-2 bg-slate-950/60 text-xs font-bold text-amber-300 border-b border-slate-800/80">
                    {grp.title}
                  </div>
                ) : null}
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
                    {grp.list.map((c, idx) => (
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
                          {grp.isSwiss && (
                            <span
                              className={`ml-2 text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                c.splitWins >= 3
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : c.splitLosses >= 3
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {c.splitWins >= 3 ? '突破' : c.splitLosses >= 3 ? '脱落' : '進行中'}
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
              </div>
            ))}
          </div>
        )}

        {selectedTier === 1 && (() => {
          const acadClubs = Object.values(clubs)
            .filter((c) => c.regionId === selectedRegion && c.tier === 1)
            .sort((a, b) => (b.academyWins ?? 0) - (a.academyWins ?? 0) || (a.academyLosses ?? 0) - (b.academyLosses ?? 0));
          return (
            <div className="rounded-xl border border-emerald-500/30 bg-slate-900 overflow-hidden mt-4">
              <div className="px-4 py-2 bg-slate-950/70 border-b border-slate-800 flex justify-between items-center text-xs">
                <span className="font-bold text-emerald-300">{selectedRegion} U-20 アカデミーリーグ順位表</span>
                <span className="text-slate-400">Tier 1 全クラブ参加（20歳以下限定）</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/40 text-slate-400">
                  <tr>
                    <th className="py-2 px-4 w-12">順位</th>
                    <th className="py-2 px-4">クラブ</th>
                    <th className="py-2 px-4 text-right">勝</th>
                    <th className="py-2 px-4 text-right">敗</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {acadClubs.map((c, idx) => (
                    <tr
                      key={c.id}
                      className={c.id === playerClubId ? 'bg-emerald-500/10 text-emerald-200 font-semibold' : 'text-slate-200'}
                    >
                      <td className="py-2 px-4 font-mono">{idx + 1}</td>
                      <td className="py-2 px-4">
                        <span className="font-mono text-slate-400 mr-2">[{c.shortName}A]</span>
                        {c.name} Academy
                      </td>
                      <td className="py-2 px-4 text-right font-mono">{c.academyWins ?? 0}</td>
                      <td className="py-2 px-4 text-right font-mono">{c.academyLosses ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()}
      </div>

      {tournamentHistory.length > 0 && (() => {
        const years = Array.from(new Set(tournamentHistory.map((r) => r.year))).sort((a, b) => b - a);
        const hasT2 = tournamentHistory.some((r) => r.name === 'Tier 2 Cup');
        const tournNames: TournamentRecord['name'][] = hasT2
          ? ['Spring Clash', 'MSI', 'Tier 2 Cup', 'Worlds']
          : ['Spring Clash', 'MSI', 'Worlds'];
        return (
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
            <h3 className="font-bold text-white text-sm">国際大会・年間王者履歴</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 px-3 w-20">年</th>
                    {tournNames.map((tName) => (
                      <th key={tName} className="py-2 px-3">{tName}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {years.map((yr) => (
                    <tr key={yr} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-200 align-top">
                        {yr}
                      </td>
                      {tournNames.map((tName) => {
                        const rec = tournamentHistory.find((r) => r.year === yr && r.name === tName);
                        const isPlayer = rec?.championClubId === playerClubId;
                        return (
                          <td key={tName} className="py-2.5 px-3 align-top">
                            {rec ? (
                              <div className={`space-y-0.5 ${isPlayer ? 'text-amber-300 font-bold' : 'text-slate-200'}`}>
                                <p>
                                  🏆 {rec.championName}
                                  {isPlayer && (
                                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200">
                                      自チーム
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-400 font-normal">
                                  準優勝: {rec.runnerUpName}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
