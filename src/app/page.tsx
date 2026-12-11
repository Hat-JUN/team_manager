'use client';

import React, { useEffect, useState } from 'react';
import EventModal from '@/components/EventModal';
import ExpeditionModal from '@/components/ExpeditionModal';
import ManagementPanel from '@/components/ManagementPanel';
import MatchModal from '@/components/MatchModal';
import MatchResultModal from '@/components/MatchResultModal';
import RosterPanel from '@/components/RosterPanel';
import ScoutMarketPanel from '@/components/ScoutMarketPanel';
import SetupScreen from '@/components/SetupScreen';
import StandingsPanel from '@/components/StandingsPanel';
import { CHAMPION_MAP } from '@/data/champions';
import { REGIONS } from '@/data/regions';
import { resolveGameEvent } from '@/engine/eventEngine';
import { clampFanPopularity, getFanPopularityCap, getFanRankInfo } from '@/engine/fanSystem';
import { SeriesSimulationResult, simulateSeries } from '@/engine/matchEngine';
import { isMatchInPhase } from '@/engine/tournamentEngine';
import {
  clearSavedGame,
  exportGameStateJson,
  importGameStateJson,
  loadGameFromLocalStorage,
  saveGameToLocalStorage,
} from '@/engine/storage';
import {
  acceptSponsorOffer,
  advanceWeek,
  applyPostMatchProgression,
  ARCHETYPE_LABELS,
  awakenGoldTrait,
  buyClubItem,
  cancelSponsorContract,
  confirmExpeditionPlan,
  convertPlayerToCoach,
  demoteSubToAcademy,
  executeWeekdayCommand,
  fireStaffMember,
  getBlueTraitCoachingCost,
  getGoldAwakeningCost,
  getMaxSponsorSlots,
  getPhaseLabel,
  hasUpperScrimOpponent,
  hireStaffMember,
  poachPlayerFromClub,
  promoteFromAcademy,
  renewPlayerContract,
  retainRetiringPlayer,
  scoutPlayer,
  signPlayerToClub,
  teachBlueTraitSpecial,
  teachTraitFromCoach,
  upgradeFacility,
  applyClubItem,
} from '@/engine/weeklyEngine';
import { generateInitialWorld } from '@/engine/worldGenerator';
import {
  Archetype,
  ClubTier,
  ExpeditionBootcampTier,
  ExpeditionHotelTier,
  FacilityType,
  GameState,
  ItemId,
  RegionId,
  Role,
  ScheduledMatch,
  SponsorContract,
  WeekdayCommandType,
} from '@/types/game';

type DashboardTab = 'WEEKLY' | 'ROSTER' | 'MANAGEMENT' | 'STAFF' | 'SPONSOR' | 'SCOUT' | 'STANDINGS';

const WEEKDAY_COMMANDS: {
  type: WeekdayCommandType;
  label: string;
  desc: string;
}[] = [
  { type: 'TEAM_SCRIM', label: 'チームスクリム', desc: 'TMF / MAC 上昇＆次戦連携+3 (疲労+12)' },
  { type: 'INDIVIDUAL_DRILL', label: '個人特訓', desc: '特訓対象1名の LAN / MEC / MOV 集中強化 (疲労+18)' },
  { type: 'CHAMPION_GRIND', label: 'チャンピオン特訓', desc: '特訓対象1名のチャンプ熟練度ポイント獲得 (疲労+8)' },
  { type: 'TACTICAL_STYLE', label: '戦術スタイル特訓', desc: '5戦術の練度UP＋対応能力微増 (疲労+10)' },
  { type: 'MENTAL_CARE', label: '休養＆メンタルケア', desc: '疲労大幅回復(-38)＆赤特克服チャンス' },
  { type: 'STREAM_PR', label: '配信・ファン交流', desc: 'ファン人気度UP＆広報スポンサーノルマ消化' },
];

export default function Home() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<DashboardTab>('WEEKLY');
  const [selectedGrindPlayerId, setSelectedGrindPlayerId] = useState<string>('');
  const [selectedGrindChampId, setSelectedGrindChampId] = useState<string>('');
  const [selectedTactic, setSelectedTactic] = useState<Archetype>('DIVE');
  const [seenSponsorOfferIds, setSeenSponsorOfferIds] = useState<Set<string>>(() => new Set());
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activeMatchModal, setActiveMatchModal] = useState<ScheduledMatch | null>(null);
  const [autoResultData, setAutoResultData] = useState<{
    match: ScheduledMatch;
    result: SeriesSimulationResult;
  } | null>(null);
  const [championBanner, setChampionBanner] = useState<{
    title: string;
    year: number;
    clubName: string;
    opponentName: string;
    scoreLabel: string;
    isInternational: boolean;
  } | null>(null);
  const [advanceConfirmModal, setAdvanceConfirmModal] = useState<{
    hasExpiring: boolean;
    hasEmptySponsor: boolean;
    reasons: string[];
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = loadGameFromLocalStorage();
        if (saved) {
          setGameState(saved);
          const club = saved.clubs?.[saved.playerClubId];
          if (club?.starterIds?.MID) setSelectedGrindPlayerId(club.starterIds.MID);
        }
      } catch (e) {
        console.error("Failed to load saved game:", e);
      } finally {
        setLoaded(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const updateAndSave = (next: GameState, msg?: string) => {
    setGameState(next);
    saveGameToLocalStorage(next);
    if (msg) setToastMsg(msg);
  };

  const handleStartNewGame = (
    clubName: string,
    shortName: string,
    regionId: RegionId,
    startingTier: ClubTier
  ) => {
    const initial = generateInitialWorld({
      playerClubName: clubName,
      playerShortName: shortName,
      playerRegionId: regionId,
      startingTier,
    });
    setSelectedGrindPlayerId(initial.clubs[initial.playerClubId].starterIds.MID);
    updateAndSave(initial, `${clubName} (Tier ${startingTier}) のシーズンが開幕しました！`);
  };

  const handleImportJson = (json: string) => {
    const imported = importGameStateJson(json);
    setSelectedGrindPlayerId(imported.clubs[imported.playerClubId].starterIds.MID);
    updateAndSave(imported, 'セーブデータを読み込みました。');
  };

  const handleExportJson = () => {
    if (!gameState) return;
    const blob = new Blob([exportGameStateJson(gameState)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lol_esports_save_y${gameState.year}_w${gameState.currentWeek}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetGame = () => {
    if (!confirm('現在のセーブデータを削除して最初からやり直しますか？')) return;
    clearSavedGame();
    setGameState(null);
  };

  if (!loaded) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        読み込み中...
      </div>
    );
  }

  if (!gameState) {
    return (
      <SetupScreen
        onStartNewGame={handleStartNewGame}
        onImportJson={handleImportJson}
      />
    );
  }

  const playerClub = gameState.clubs[gameState.playerClubId];
  const region = REGIONS[gameState.playerRegionId];
  const isNoMatchPhase =
    gameState.currentPhase === 'OFFSEASON' ||
    gameState.currentPhase === 'AWARDS_SETTLEMENT' ||
    gameState.phaseMaxTurns !== undefined;
  const maxCmdsThisTurn = isNoMatchPhase ? 2 : 1;
  const rawTurnMatches = isNoMatchPhase
    ? []
    : gameState.schedule.filter(
        (m) =>
          m.week === gameState.currentWeek &&
          isMatchInPhase(m, gameState.currentPhase) &&
          (m.homeClubId === playerClub.id || m.awayClubId === playerClub.id)
      );
  const thisWeekMatches = rawTurnMatches.slice(0, 1);
  const uncompletedPlayerMatches = thisWeekMatches.filter((m) => !m.isCompleted);

  const maxSponsorSlots = getMaxSponsorSlots(playerClub);
  const activeSponsorCount = playerClub.sponsors.length;
  const emptySponsorSlots = Math.max(0, maxSponsorSlots - activeSponsorCount);
  const sponsorOfferCount = gameState.availableSponsorOffers?.length ?? 0;
  const expiringRosterPlayers = Object.values(gameState.players).filter(
    (p) => p.clubId === playerClub.id && !p.retiringThisYear && p.contractYearsLeft <= 1
  );
  const expiringCount = expiringRosterPlayers.length;

  const handleCommand = (cmd: WeekdayCommandType) => {
    const res = executeWeekdayCommand(
      gameState,
      cmd,
      selectedGrindPlayerId,
      selectedGrindChampId,
      selectedTactic
    );
    updateAndSave(res.nextState, res.message);
  };

  const handleUpgradeFacility = (ft: FacilityType) => {
    const res = upgradeFacility(gameState, ft);
    updateAndSave(res.nextState, res.message);
  };

  const handleHireStaff = (staffId: string) => {
    const res = hireStaffMember(gameState, staffId);
    updateAndSave(res.nextState, res.message);
  };

  const handleFireStaff = (staffId: string) => {
    const res = fireStaffMember(gameState, staffId);
    updateAndSave(res.nextState, res.message);
  };

  const handleRetainPlayer = (playerId: string) => {
    const res = retainRetiringPlayer(gameState, playerId);
    updateAndSave(res.nextState, res.message);
  };

  const handleRenewContract = (playerId: string, years: number) => {
    const res = renewPlayerContract(gameState, playerId, years);
    updateAndSave(res.nextState, res.message);
  };

  const handleAcceptSponsor = (offer: SponsorContract) => {
    const activeCount = playerClub.sponsors.filter((s) => !s.isResolved).length;
    const maxSlots = getMaxSponsorSlots(playerClub);
    if (activeCount >= maxSlots) {
      setToastMsg(`スポンサー契約枠（最大 ${maxSlots} 社）がいっぱいです。`);
      return;
    }
    const next = acceptSponsorOffer(gameState, offer);
    updateAndSave(next, `${offer.name} と契約しました！`);
  };

  const handleCancelSponsor = (sponsorId: string) => {
    const res = cancelSponsorContract(gameState, sponsorId);
    updateAndSave(res.nextState, res.message);
  };

  const handleScoutPlayer = (playerId: string) => {
    const res = scoutPlayer(gameState, playerId);
    updateAndSave(res.nextState, res.message);
  };

  const handleSignPlayer = (
    playerId: string,
    replaceRole?: Role,
    contractYears: number = 2
  ) => {
    const res = signPlayerToClub(gameState, playerId, contractYears, replaceRole);
    updateAndSave(res.nextState, res.message);
  };

  const handlePoachPlayer = (
    playerId: string,
    offerSalary: number,
    replaceRole?: Role,
    contractYears: number = 2
  ) => {
    const res = poachPlayerFromClub(
      gameState,
      playerId,
      offerSalary,
      replaceRole,
      contractYears
    );
    updateAndSave(res.nextState, res.message);
  };

  const handleConvertToCoach = (playerId: string) => {
    const res = convertPlayerToCoach(gameState, playerId);
    updateAndSave(res.nextState, res.message);
  };

  const handleTeachTrait = (coachId: string, targetPlayerId: string) => {
    const res = teachTraitFromCoach(gameState, coachId, targetPlayerId);
    updateAndSave(res.nextState, res.message);
  };

  const handleTeachBlueTrait = (playerId: string, traitName: string) => {
    const res = teachBlueTraitSpecial(gameState, playerId, traitName);
    updateAndSave(res.nextState, res.message);
  };

  const handleAwakenGoldTrait = (
    playerId: string,
    sourceBlueTrait: string,
    targetGoldTrait: string
  ) => {
    const res = awakenGoldTrait(gameState, playerId, sourceBlueTrait, targetGoldTrait);
    updateAndSave(res.nextState, res.message);
  };

  const handleBuyItem = (itemId: ItemId) => {
    const res = buyClubItem(gameState, itemId);
    updateAndSave(res.nextState, res.message);
  };

  const handleUseItem = (
    itemId: ItemId,
    playerId: string,
    options?: { traitName?: string; sourceBlueTrait?: string; targetGoldTrait?: string; champId?: string }
  ) => {
    const res = applyClubItem(gameState, itemId, playerId, options);
    updateAndSave(res.nextState, res.message);
  };

  const handlePromoteAcademyPlayer = (role: Role) => {
    const res = promoteFromAcademy(gameState, role);
    updateAndSave(res.nextState, res.message);
  };

  const handleDemoteToAcademy = (subId: string) => {
    const res = demoteSubToAcademy(gameState, subId);
    updateAndSave(res.nextState, res.message);
  };

  const handleSwapStarter = (subId: string, targetRole: Role) => {
    const oldStarterId = playerClub.starterIds[targetRole];
    const nextClub = {
      ...playerClub,
      starterIds: { ...playerClub.starterIds, [targetRole]: subId },
      subIds: [
        ...playerClub.subIds.filter((id) => id !== subId),
        oldStarterId,
      ],
    };
    updateAndSave(
      {
        ...gameState,
        clubs: { ...gameState.clubs, [playerClub.id]: nextClub },
      },
      `${gameState.players[subId].name} を ${targetRole} のスタメンに設定しました。`
    );
  };

  const handleCompleteSeries = (
    matchId: string,
    winnerClubId: string,
    homeScore: number,
    awayScore: number,
    lastPlayerPicks: Partial<Record<Role, string>>
  ) => {
    const nextSchedule = gameState.schedule.map((m) =>
      m.id === matchId
        ? { ...m, isCompleted: true, winnerClubId, homeScore, awayScore }
        : m
    );
    const m = gameState.schedule.find((x) => x.id === matchId)!;
    const loserId = winnerClubId === m.homeClubId ? m.awayClubId : m.homeClubId;
    const nextClubs = { ...gameState.clubs };

    const isRegularSeason =
      !m.competitionName.includes('プレイオフ') &&
      !m.competitionName.includes('プロモーション') &&
      !m.competitionName.includes('シーズンファイナル') &&
      !m.competitionName.includes('Spring Clash') &&
      !m.competitionName.includes('MSI') &&
      !m.competitionName.includes('Worlds');

    nextClubs[winnerClubId] = {
      ...nextClubs[winnerClubId],
      splitWins: isRegularSeason
        ? nextClubs[winnerClubId].splitWins + 1
        : nextClubs[winnerClubId].splitWins,
      splitGameDiff: isRegularSeason
        ? nextClubs[winnerClubId].splitGameDiff + Math.abs(homeScore - awayScore)
        : nextClubs[winnerClubId].splitGameDiff,
      fanPopularity: clampFanPopularity(
        nextClubs[winnerClubId],
        nextClubs[winnerClubId].fanPopularity + 6
      ),
    };
    const fanLoss = isRegularSeason ? 4 : 8;
    nextClubs[loserId] = {
      ...nextClubs[loserId],
      splitLosses: isRegularSeason
        ? nextClubs[loserId].splitLosses + 1
        : nextClubs[loserId].splitLosses,
      splitGameDiff: isRegularSeason
        ? nextClubs[loserId].splitGameDiff - Math.abs(homeScore - awayScore)
        : nextClubs[loserId].splitGameDiff,
      fanPopularity: clampFanPopularity(
        nextClubs[loserId],
        nextClubs[loserId].fanPopularity - fanLoss
      ),
    };

    let nextActiveIntl = gameState.activeInternational ?? null;
    if (
      nextActiveIntl &&
      (m.competitionName.includes('Spring Clash') ||
        m.competitionName.includes('MSI') ||
        m.competitionName.includes('Tier 2 Cup') ||
        m.competitionName.includes('Nations Festival') ||
        m.competitionName.includes('Worlds')) &&
      !m.competitionName.includes('決勝') &&
      !m.competitionName.includes('準決勝') &&
      !m.competitionName.includes('準々決勝')
    ) {
      nextActiveIntl = {
        ...nextActiveIntl,
        standings: nextActiveIntl.standings.map((entry) => {
          if (entry.status !== 'PLAYING') return entry;
          if (entry.clubId === winnerClubId) {
            return { ...entry, wins: entry.wins + 1 };
          }
          if (entry.clubId === loserId) {
            return { ...entry, losses: entry.losses + 1 };
          }
          return entry;
        }),
      };
    }

    const rawNextState: GameState = {
      ...gameState,
      clubs: nextClubs,
      schedule: nextSchedule,
      activeInternational: nextActiveIntl,
      newsLog: [
        {
          week: gameState.currentWeek,
          year: gameState.year,
          message: `試合終了: ${nextClubs[m.homeClubId].shortName} ${homeScore} - ${awayScore} ${nextClubs[m.awayClubId].shortName}`,
          type: 'MATCH',
        },
        ...gameState.newsLog,
      ],
    };

    const isBigStage =
      m.format === 'Bo5' ||
      m.format === 'Bo7' ||
      m.competitionName.includes('プレイオフ') ||
      m.competitionName.includes('Worlds') ||
      m.competitionName.includes('MSI');

    const progressedState = applyPostMatchProgression(
      rawNextState,
      lastPlayerPicks,
      winnerClubId === playerClub.id,
      isBigStage,
      m.format
    );

    setActiveMatchModal(null);
    updateAndSave(progressedState, '試合結果を記録しました！');

    const isIntlFinal =
      m.competitionName.includes('Spring Clash 決勝') ||
      m.competitionName.includes('MSI STEP3 グランドファイナル') ||
      m.competitionName.includes('Tier 2 Cup STEP3 グランドファイナル') ||
      m.competitionName.includes('Nations Festival 決勝') ||
      m.competitionName.includes('Worlds STEP4 決勝');
    const isDomesticFinal =
      (m.competitionName.includes('プレイオフ決勝') ||
        m.competitionName.includes('プレイオフ グランドファイナル')) &&
      !m.competitionName.includes('勝者側') &&
      !m.competitionName.includes('敗者側');

    if (winnerClubId === playerClub.id && (isIntlFinal || isDomesticFinal)) {
      const oppClub = nextClubs[loserId];
      const title = m.competitionName.includes('Worlds')
        ? 'World Championship'
        : m.competitionName.includes('Nations Festival')
        ? 'Nations Festival'
        : m.competitionName.includes('Tier 2 Cup')
        ? 'Tier 2 Cup'
        : m.competitionName.includes('MSI')
        ? 'MSI'
        : m.competitionName.includes('Spring Clash')
        ? 'Spring Clash'
        : m.competitionName.replace(/\s*\(Bo\d+\)$/, '');
      setChampionBanner({
        title,
        year: gameState.year,
        clubName: playerClub.name,
        opponentName: oppClub?.name ?? '相手チーム',
        scoreLabel: `${Math.max(homeScore, awayScore)} - ${Math.min(homeScore, awayScore)}`,
        isInternational: isIntlFinal,
      });
    }
  };

  const handleAutoDraftMatch = (m: ScheduledMatch) => {
    const home = gameState.clubs[m.homeClubId];
    const away = gameState.clubs[m.awayClubId];
    if (!home || !away) return;

    const isBigStage =
      m.format === 'Bo5' ||
      m.format === 'Bo7' ||
      m.competitionName.includes('プレイオフ') ||
      m.competitionName.includes('Worlds') ||
      m.competitionName.includes('MSI');

    const res = simulateSeries({
      homeClub: home,
      awayClub: away,
      players: gameState.players,
      format: m.format,
      isHardFearless: m.isHardFearless,
      staffMap: gameState.staff,
      currentPatch: gameState.currentPatch,
      isPlayoffOrInternational: isBigStage,
      isBlindPickGame7: m.isBlindPickGame7,
      homeExpeditionBuff:
        home.id === playerClub.id && gameState.expedition?.isConfigured && gameState.expedition.bootcampTier === 'PRO_BOOTCAMP'
          ? 4
          : 0,
      awayExpeditionBuff:
        away.id === playerClub.id && gameState.expedition?.isConfigured && gameState.expedition.bootcampTier === 'PRO_BOOTCAMP'
          ? 4
          : 0,
    });

    const lastGame = res.games[res.games.length - 1];
    const playerIsHome = home.id === playerClub.id;
    const lastPlayerPicks = lastGame
      ? playerIsHome
        ? lastGame.bluePicks
        : lastGame.redPicks
      : {};

    handleCompleteSeries(
      m.id,
      res.winnerClubId,
      res.homeScore,
      res.awayScore,
      lastPlayerPicks
    );
    setAutoResultData({ match: m, result: res });
  };

  const proceedAdvanceWeek = () => {
    setAdvanceConfirmModal(null);
    const next = advanceWeek(gameState);
    updateAndSave(next, `第${next.currentWeek}ターン（${getPhaseLabel(next.currentPhase)}）へ進みました。`);
  };

  const handleAdvanceWeek = () => {
    const reasons: string[] = [];
    const isSettlement = gameState.currentPhase === 'AWARDS_SETTLEMENT';
    const isOffseasonEnd = gameState.currentPhase === 'OFFSEASON' && gameState.currentWeek >= 5;

    const warnExpiring = isSettlement && expiringCount > 0;
    const warnSponsor = (isSettlement || isOffseasonEnd) && emptySponsorSlots > 0 && sponsorOfferCount > 0;

    if (warnExpiring) {
      const names = expiringRosterPlayers.map((p) => p.name).join('、');
      reasons.push(
        `契約残り1年以下の選手（${names}）がいます。期末決算を終えて次へ進むと契約満了で退団（FA）になります。`
      );
    }
    if (warnSponsor) {
      reasons.push(
        `スポンサー契約枠に空きがあります（${activeSponsorCount}/${maxSponsorSlots}社・オファー${sponsorOfferCount}件）。`
      );
    }

    if (reasons.length > 0) {
      setAdvanceConfirmModal({
        hasExpiring: warnExpiring,
        hasEmptySponsor: warnSponsor,
        reasons,
      });
      return;
    }

    proceedAdvanceWeek();
  };

  const handleResolveEvent = (choiceId: string) => {
    const res = resolveGameEvent(gameState, choiceId);
    updateAndSave(res.nextState, res.message);
  };

  const handleConfirmExpedition = (
    hotelTier: ExpeditionHotelTier,
    bootcampTier: ExpeditionBootcampTier
  ) => {
    const res = confirmExpeditionPlan(gameState, hotelTier, bootcampTier);
    if (res.success) {
      updateAndSave(res.nextState, res.message);
    }
  };

  const playerExpeditionBuff =
    gameState.expedition?.isConfigured && gameState.expedition.bootcampTier === 'PRO_BOOTCAMP' ? 4 : 0;

  const hasNewSponsorOffers = (gameState.availableSponsorOffers ?? []).some(
    (offer) => !seenSponsorOfferIds.has(offer.id)
  );

  const handleSelectTab = (tabId: DashboardTab) => {
    setActiveTab(tabId);
    if (tabId === 'SPONSOR' && (gameState.availableSponsorOffers?.length ?? 0) > 0) {
      setSeenSponsorOfferIds((prev) => {
        const next = new Set(prev);
        for (const o of gameState.availableSponsorOffers ?? []) {
          next.add(o.id);
        }
        return next;
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* 上部ステータスバー */}
      <header className="bg-slate-900 border-b border-slate-800 px-3 sm:px-5 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
              <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-mono font-bold text-xs">
                {playerClub.shortName}
              </span>
              <h1 className="text-base sm:text-xl font-bold text-white">{playerClub.name}</h1>
              <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-[11px] sm:text-xs font-semibold">
                {region.name} Tier {playerClub.tier}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-1">
              {gameState.year}年{' '}
              <strong className="text-white">
                {gameState.phaseMaxTurns
                  ? `第${gameState.currentWeek}/${gameState.phaseMaxTurns}ターン`
                  : `第${gameState.currentWeek}ターン`}
              </strong>{' '}
              —{' '}
              <span className="text-amber-300 font-semibold">
                {getPhaseLabel(gameState.currentPhase)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-5 w-full sm:w-auto justify-between sm:justify-end">
            <div className="text-right">
              <p className="text-[11px] text-slate-400">クラブ資金</p>
              <p
                className={`text-base font-mono font-bold ${
                  playerClub.funds < 0 ? 'text-rose-400' : 'text-amber-300'
                }`}
              >
                {(playerClub.funds ?? 0).toLocaleString()} Cr
              </p>
            </div>
            {(() => {
              const fanCap = getFanPopularityCap(playerClub.tier);
              const fanRank = getFanRankInfo(playerClub.fanPopularity);
              return (
                <div
                  className="text-right"
                  title={`ファンランク: ${fanRank.label} / PO・国際戦声援バフ +${fanRank.cheerBonus} / 引き抜き必要年俸倍率 ×${fanRank.poachMultFactor}`}
                >
                  <p className="text-[11px] text-slate-400 flex items-center justify-end gap-1">
                    ファン人気
                    <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${fanRank.cls}`}>
                      {fanRank.label}
                    </span>
                  </p>
                  <p className="text-base font-mono font-bold text-emerald-300">
                    {playerClub.fanPopularity} / {fanCap}
                  </p>
                </div>
              );
            })()}
            <div className="text-right">
              <p className="text-[11px] text-slate-400">平日コマンド残</p>
              <p className="text-base font-mono font-bold text-sky-300">
                {gameState.commandsRemainingThisWeek} / {maxCmdsThisTurn}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs cursor-pointer"
              >
                JSON出力
              </button>
              <label className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs cursor-pointer">
                JSON読込
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      try {
                        handleImportJson(String(reader.result ?? ''));
                      } catch (err) {
                        setToastMsg(err instanceof Error ? err.message : 'JSON読み込みに失敗しました。');
                      }
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={handleResetGame}
                className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-200 text-xs cursor-pointer"
              >
                リセット
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ゲームオーバーバナー */}
      {gameState.isGameOver && (
        <div className="bg-rose-950 border-b border-rose-700 px-6 py-4 text-center">
          <p className="text-rose-200 font-bold">
            💀 クラブ破産によりゲームオーバーとなりました。右上の「リセット」からやり直してください。
          </p>
        </div>
      )}

      {/* 通知トースト */}
      {toastMsg && (
        <div className="bg-amber-500/15 border-b border-amber-500/40 px-6 py-2 text-center text-xs text-amber-200 flex items-center justify-center gap-4">
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-amber-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ナビゲーションタブ */}
      <nav className="bg-slate-900/60 border-b border-slate-800 px-3 sm:px-5">
        <div className="max-w-7xl mx-auto flex flex-nowrap sm:flex-wrap gap-1.5 py-1.5 overflow-x-auto">
          {(
            [
              { id: 'WEEKLY', label: 'ターン進行 & 平日コマンド' },
              { id: 'ROSTER', label: 'ロスター & 特殊能力' },
              { id: 'MANAGEMENT', label: '施設' },
              { id: 'STAFF', label: 'スタッフ' },
              { id: 'SPONSOR', label: 'スポンサー' },
              { id: 'SCOUT', label: 'スカウト & FA市場' },
              { id: 'STANDINGS', label: '順位表 & 全12リージョン' },
            ] as { id: DashboardTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTab(t.id)}
              className={`relative shrink-0 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 border border-slate-800 hover:border-slate-600'
              }`}
            >
              {t.label}
              {t.id === 'ROSTER' && expiringCount > 0 && (
                <span
                  title={`契約残り1年以下の選手が${expiringCount}名います`}
                  className={`ml-1.5 inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    activeTab === t.id
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  残1年 {expiringCount}
                </span>
              )}
              {t.id === 'SPONSOR' && emptySponsorSlots > 0 && (
                <span
                  title={`スポンサー枠に空きが${emptySponsorSlots}社あります`}
                  className={`ml-1.5 inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    activeTab === t.id
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  }`}
                >
                  空{emptySponsorSlots}
                </span>
              )}
              {t.id === 'SPONSOR' && hasNewSponsorOffers && (
                <span
                  aria-label="新規スポンサーあり"
                  className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-slate-900 animate-pulse"
                />
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* メインエリア */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-4">
        {activeTab === 'WEEKLY' && (
          <div className="grid lg:grid-cols-12 gap-4">
            {/* 左9カラム: リマインダー + スタメン疲労 + パッチ + 試合/ターン進行 + 平日コマンド */}
            <div className="lg:col-span-9 space-y-3">
              {/* スポンサー空き枠 & 契約更新リマインダー */}
              {(emptySponsorSlots > 0 || expiringCount > 0) && (
                <div className="flex flex-col sm:flex-row gap-2">
                  {expiringCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectTab('ROSTER')}
                      className={`flex-1 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                        gameState.currentPhase === 'AWARDS_SETTLEMENT'
                          ? 'bg-rose-950/70 border-rose-500/60 text-rose-200 hover:bg-rose-900/70'
                          : 'bg-amber-950/40 border-amber-500/40 text-amber-200 hover:bg-amber-950/60'
                      }`}
                    >
                      <span className="truncate">
                        📝{' '}
                        {gameState.currentPhase === 'AWARDS_SETTLEMENT'
                          ? '【期末決算】次へ進むと契約満了で退団: '
                          : '契約残り1年以下: '}
                        <strong>
                          {expiringRosterPlayers
                            .slice(0, 3)
                            .map((p) => p.name)
                            .join('・')}
                          {expiringCount > 3 ? ` 他${expiringCount - 3}名` : ''}
                        </strong>
                      </span>
                      <span className="shrink-0 font-bold underline">ロスターへ →</span>
                    </button>
                  )}
                  {emptySponsorSlots > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectTab('SPONSOR')}
                      className="flex-1 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-emerald-950/40 border-emerald-500/40 text-emerald-200 hover:bg-emerald-950/60 text-left text-xs transition-colors cursor-pointer"
                    >
                      <span className="truncate">
                        🤝 スポンサー空き枠あり（{activeSponsorCount}/{maxSponsorSlots}社
                        {sponsorOfferCount > 0 ? `・オファー${sponsorOfferCount}件` : ''}）
                      </span>
                      <span className="shrink-0 font-bold underline">スポンサーへ →</span>
                    </button>
                  )}
                </div>
              )}

              {/* スタメン疲労度サマリー & 現在パッチ */}
              <section className="grid sm:grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                  <div className="flex justify-between items-center text-[11px]">
                    <span className="font-bold text-slate-200">スタメン疲労度・体調</span>
                    <span className="text-[10px] text-slate-400">60超でデバフ / 80超でスランプ</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {(['TOP', 'JG', 'MID', 'ADC', 'SUP'] as Role[]).map((r) => {
                      const p = gameState.players[playerClub.starterIds[r]];
                      if (!p) return null;
                      return (
                        <div key={r} className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-center">
                          <p className="text-[9px] font-mono text-slate-400">{r}</p>
                          <p className="text-[10px] font-bold text-white truncate">{p.name}</p>
                          <div className="w-full h-1 bg-slate-800 rounded-full mt-0.5 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                p.fatigue > 80 ? 'bg-rose-500' : p.fatigue > 60 ? 'bg-amber-400' : 'bg-emerald-400'
                              }`}
                              style={{ width: `${Math.min(100, p.fatigue)}%` }}
                            />
                          </div>
                          <p className="text-[9px] font-mono text-slate-300 mt-0.5">{p.fatigue}%</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {gameState.currentPatch && (
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="font-bold text-amber-300">
                        🔧 Patch {gameState.currentPatch.version} ({gameState.currentPatch.label})
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        {gameState.currentPatch.favoredArchetype}環境
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-300 line-clamp-2">
                      <span className="px-1 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[9px] mr-1">
                        S (+16)
                      </span>
                      {gameState.currentPatch.buffedChampionIds
                        .slice(0, 6)
                        .map((id) => CHAMPION_MAP[id]?.name)
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    <p className="text-[10px] text-slate-400 line-clamp-1">
                      <span className="px-1 py-0.5 rounded bg-rose-500/25 text-rose-300 font-bold text-[9px] mr-1">
                        D (-16)
                      </span>
                      {gameState.currentPatch.nerfedChampionIds
                        .slice(-4)
                        .map((id) => CHAMPION_MAP[id]?.name)
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  </div>
                )}
              </section>

                {gameState.expedition && gameState.expedition.isConfigured && (
                  <div className="p-2.5 rounded-xl bg-indigo-950/35 border border-indigo-500/35 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-indigo-300">
                      ✈️ 遠征中: {gameState.expedition.tournamentName}（開催地:{' '}
                      {REGIONS[gameState.expedition.hostRegionId]?.name ?? gameState.expedition.hostRegionId}）
                    </span>
                    <span className="text-slate-300">
                      宿泊:{' '}
                      {gameState.expedition.hotelTier === 'CHARTER'
                        ? 'チャーター＆最高級'
                        : gameState.expedition.hotelTier === 'BUSINESS'
                        ? 'ビジネス＆4つ星'
                        : 'エコノミー'}{' '}
                      / 練習:{' '}
                      {gameState.expedition.bootcampTier === 'PRO_BOOTCAMP'
                        ? '専属ブートキャンプ (×1.4 / 試合+4)'
                        : gameState.expedition.bootcampTier === 'GAMING_HOUSE'
                        ? 'ゲーミングハウス (×1.0)'
                        : 'ネットカフェ (×0.8)'}
                    </span>
                  </div>
                )}

              {/* 試合フェーズ & ターン進行バー（スクロール不要で即操作可能） */}
              <section className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[260px]">
                  <p className="text-[11px] font-bold text-slate-400 mb-1">試合フェーズ・公式戦</p>
                  {thisWeekMatches.length === 0 ? (
                    <p className="text-xs text-slate-300">
                      このターンの公式戦はありません。コマンド消化後に次ターンへ進行できます。
                    </p>
                  ) : (
                    thisWeekMatches.map((m) => {
                      const home = gameState.clubs[m.homeClubId];
                      const away = gameState.clubs[m.awayClubId];
                      return (
                        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[10px] font-mono text-amber-400">
                              {m.competitionName} ({m.format}
                              {m.isHardFearless ? ' / ハードフィアレス' : ''})
                            </p>
                            <p className="text-sm font-bold text-white">
                              {home.name} vs {away.name}
                            </p>
                          </div>
                          {m.isCompleted ? (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-emerald-300 font-mono text-xs font-bold">
                              終了 ({m.homeScore} - {m.awayScore})
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                disabled={
                                  gameState.isGameOver ||
                                  gameState.commandsRemainingThisWeek > 0
                                }
                                onClick={() => setActiveMatchModal(m)}
                                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                              >
                                ドラフト＆試合へ
                              </button>
                              <button
                                type="button"
                                disabled={
                                  gameState.isGameOver ||
                                  gameState.commandsRemainingThisWeek > 0
                                }
                                onClick={() => handleAutoDraftMatch(m)}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                              >
                                お任せドラフトで結果を見る
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    gameState.isGameOver ||
                    gameState.commandsRemainingThisWeek > 0 ||
                    uncompletedPlayerMatches.length > 0
                  }
                  onClick={handleAdvanceWeek}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs shrink-0 cursor-pointer disabled:cursor-not-allowed shadow-lg shadow-indigo-600/20"
                >
                  {gameState.commandsRemainingThisWeek > 0
                    ? `コマンド残 ${gameState.commandsRemainingThisWeek} 回`
                    : uncompletedPlayerMatches.length > 0
                    ? `公式戦 残 ${uncompletedPlayerMatches.length} 試合`
                    : 'ターンを終えて次へ進む ▶'}
                </button>
              </section>

              {/* 平日フェーズ（コンパクト3列×2行グリッド） */}
              <section className="space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="text-sm font-bold text-white">
                    平日フェーズ（最大{maxCmdsThisTurn}コマンド実行可能）
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    特訓対象:{' '}
                    <strong className="text-slate-200">
                      {gameState.players[selectedGrindPlayerId]?.name}
                    </strong>
                    {(playerClub.nextMatchScrimBuff ?? 0) > 0 && (
                      <span className="ml-2 text-emerald-400">
                        / 次戦連携 +{playerClub.nextMatchScrimBuff}
                      </span>
                    )}
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
                  {WEEKDAY_COMMANDS.map((cmd) => {
                    const isDisabled =
                      gameState.commandsRemainingThisWeek <= 0 || gameState.isGameOver;
                    const upperReady =
                      playerClub.facilities.PRACTICE_ROOM >= 4 &&
                      (playerClub.upperScrimCooldown ?? 0) <= 0 &&
                      hasUpperScrimOpponent(gameState) &&
                      playerClub.funds >= 1000;
                    const upperReason =
                      playerClub.facilities.PRACTICE_ROOM < 4
                        ? '練習室Lv.4〜'
                        : (playerClub.upperScrimCooldown ?? 0) > 0
                        ? `CD残${playerClub.upperScrimCooldown}週`
                        : !hasUpperScrimOpponent(gameState)
                        ? '格上なし'
                        : playerClub.funds < 1000
                        ? '資金不足'
                        : '1,000Cr / 疲労+28';

                    return (
                      <div
                        key={cmd.type}
                        role="button"
                        tabIndex={isDisabled ? -1 : 0}
                        onClick={() => {
                          if (!isDisabled) handleCommand(cmd.type);
                        }}
                        onKeyDown={(e) => {
                          if (!isDisabled && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            handleCommand(cmd.type);
                          }
                        }}
                        className={`p-2.5 rounded-xl bg-slate-900 border border-slate-800 transition-all text-left ${
                          isDisabled
                            ? 'opacity-40 cursor-not-allowed'
                            : 'hover:border-amber-400/70 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="font-bold text-xs text-white">{cmd.label}</p>
                          {cmd.type === 'TEAM_SCRIM' && (
                            <button
                              type="button"
                              disabled={isDisabled || !upperReady}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isDisabled && upperReady) handleCommand('UPPER_SCRIM');
                              }}
                              title={`格上スクリム (${upperReason})`}
                              className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300 hover:bg-amber-500/30 disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                            >
                              格上 ({upperReason})
                            </button>
                          )}
                          {cmd.type === 'TACTICAL_STYLE' && (
                            <select
                              value={selectedTactic}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setSelectedTactic(e.target.value as Archetype)}
                              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-amber-300 font-semibold"
                            >
                              {(Object.keys(ARCHETYPE_LABELS) as Archetype[]).map((arch) => (
                                <option key={arch} value={arch}>
                                  {ARCHETYPE_LABELS[arch].name} ({playerClub.tacticalMastery?.[arch] ?? 0}%)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                          {cmd.type === 'TACTICAL_STYLE'
                            ? `${ARCHETYPE_LABELS[selectedTactic].focusLabel}微増＋構成練度UP (疲労+10)`
                            : cmd.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* 右3カラム: クラブニュース & ターンログ */}
            <aside className="lg:col-span-3 bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col max-h-[460px]">
              <h2 className="text-xs font-bold text-white mb-2 pb-1.5 border-b border-slate-800">
                クラブ活動ログ
              </h2>
              <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                {gameState.newsLog.map((n, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800/80 text-[11px]"
                  >
                    <span className="font-mono text-[10px] text-slate-500 mr-1">
                      [{n.year} T{n.week}]
                    </span>
                    <span className="text-slate-200">{n.message}</span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'ROSTER' && (
          <RosterPanel
            club={playerClub}
            players={gameState.players}
            staffMap={gameState.staff}
            currentPhase={gameState.currentPhase}
            traitCoachingsUsed={gameState.traitCoachingsUsedThisYear ?? 0}
            blueCoachingCost={getBlueTraitCoachingCost(gameState)}
            goldAwakeningCost={getGoldAwakeningCost(gameState)}
            inventory={gameState.inventory}
            onUseItem={handleUseItem}
            onSwapStarter={handleSwapStarter}
            selectedGrindPlayerId={selectedGrindPlayerId}
            onSelectGrindPlayer={setSelectedGrindPlayerId}
            selectedGrindChampId={selectedGrindChampId}
            onSelectGrindChamp={setSelectedGrindChampId}
            onConvertToCoach={handleConvertToCoach}
            onRetainPlayer={handleRetainPlayer}
            onRenewContract={handleRenewContract}
            onTeachTrait={handleTeachTrait}
            onTeachBlueTrait={handleTeachBlueTrait}
            onAwakenGoldTrait={handleAwakenGoldTrait}
            onPromoteAcademyPlayer={handlePromoteAcademyPlayer}
            onDemoteToAcademy={handleDemoteToAcademy}
          />
        )}

        {activeTab === 'MANAGEMENT' && (
          <ManagementPanel
            mode="FACILITY"
            club={playerClub}
            currentWeek={gameState.currentWeek}
            staffMap={gameState.staff}
            availableStaffIds={gameState.availableStaffIds}
            availableSponsorOffers={gameState.availableSponsorOffers}
            inventory={gameState.inventory}
            shopPurchasesThisYear={gameState.shopPurchasesThisYear}
            onBuyItem={handleBuyItem}
            onUpgradeFacility={handleUpgradeFacility}
            onHireStaff={handleHireStaff}
            onFireStaff={handleFireStaff}
            onAcceptSponsor={handleAcceptSponsor}
            onCancelSponsor={handleCancelSponsor}
          />
        )}

        {activeTab === 'STAFF' && (
          <ManagementPanel
            mode="STAFF"
            club={playerClub}
            currentWeek={gameState.currentWeek}
            staffMap={gameState.staff}
            availableStaffIds={gameState.availableStaffIds}
            availableSponsorOffers={gameState.availableSponsorOffers}
            inventory={gameState.inventory}
            shopPurchasesThisYear={gameState.shopPurchasesThisYear}
            onBuyItem={handleBuyItem}
            onUpgradeFacility={handleUpgradeFacility}
            onHireStaff={handleHireStaff}
            onFireStaff={handleFireStaff}
            onAcceptSponsor={handleAcceptSponsor}
            onCancelSponsor={handleCancelSponsor}
          />
        )}

        {activeTab === 'SPONSOR' && (
          <ManagementPanel
            mode="SPONSOR"
            club={playerClub}
            currentWeek={gameState.currentWeek}
            staffMap={gameState.staff}
            availableStaffIds={gameState.availableStaffIds}
            availableSponsorOffers={gameState.availableSponsorOffers}
            inventory={gameState.inventory}
            shopPurchasesThisYear={gameState.shopPurchasesThisYear}
            onBuyItem={handleBuyItem}
            onUpgradeFacility={handleUpgradeFacility}
            onHireStaff={handleHireStaff}
            onFireStaff={handleFireStaff}
            onAcceptSponsor={handleAcceptSponsor}
            onCancelSponsor={handleCancelSponsor}
          />
        )}

        {activeTab === 'SCOUT' && (
          <ScoutMarketPanel
            club={playerClub}
            clubs={gameState.clubs}
            players={gameState.players}
            freeAgentIds={gameState.freeAgentIds}
            scoutPoolIds={gameState.scoutPoolIds}
            currentPhase={gameState.currentPhase}
            onScoutPlayer={handleScoutPlayer}
            onSignPlayer={handleSignPlayer}
            onPoachPlayer={handlePoachPlayer}
          />
        )}

        {activeTab === 'STANDINGS' && (
          <StandingsPanel
            clubs={gameState.clubs}
            playerClubId={gameState.playerClubId}
            playerRegionId={gameState.playerRegionId}
            currentWeek={gameState.currentWeek}
            schedule={gameState.schedule}
            currentPhase={gameState.currentPhase}
            tournamentHistory={gameState.tournamentHistory}
            activeInternational={gameState.activeInternational}
          />
        )}
      </main>

      {activeMatchModal && (
        <MatchModal
          match={activeMatchModal}
          homeClub={gameState.clubs[activeMatchModal.homeClubId]}
          awayClub={gameState.clubs[activeMatchModal.awayClubId]}
          playerClubId={gameState.playerClubId}
          players={gameState.players}
          staffMap={gameState.staff}
          currentPatch={gameState.currentPatch}
          homeExpeditionBuff={
            activeMatchModal.homeClubId === gameState.playerClubId ? playerExpeditionBuff : 0
          }
          awayExpeditionBuff={
            activeMatchModal.awayClubId === gameState.playerClubId ? playerExpeditionBuff : 0
          }
          onCompleteSeries={handleCompleteSeries}
          onClose={() => setActiveMatchModal(null)}
        />
      )}

      {autoResultData && (
        <MatchResultModal
          match={autoResultData.match}
          homeClub={gameState.clubs[autoResultData.match.homeClubId]}
          awayClub={gameState.clubs[autoResultData.match.awayClubId]}
          result={autoResultData.result}
          onClose={() => setAutoResultData(null)}
        />
      )}

      {championBanner && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className={`max-w-lg w-full rounded-2xl p-6 text-center space-y-4 shadow-2xl border-2 ${
              championBanner.isInternational
                ? 'bg-gradient-to-b from-amber-950/90 via-slate-900 to-slate-950 border-amber-400 shadow-amber-500/30'
                : 'bg-gradient-to-b from-indigo-950/90 via-slate-900 to-slate-950 border-amber-400/70 shadow-indigo-500/20'
            }`}
          >
            <div className="text-5xl animate-bounce">🏆</div>
            <div className="space-y-1">
              <p className="text-xs font-mono tracking-widest uppercase text-amber-300">
                {championBanner.isInternational ? 'INTERNATIONAL CHAMPION' : 'SPLIT CHAMPION'}
              </p>
              <h2 className="text-2xl font-black text-white">
                {championBanner.year}年 {championBanner.title} 優勝！！
              </h2>
            </div>
            <div className="p-4 rounded-xl bg-slate-950/80 border border-amber-400/30 space-y-1.5">
              <p className="text-lg font-extrabold text-amber-300">{championBanner.clubName}</p>
              <p className="text-xs text-slate-300 font-mono">
                決勝スコア {championBanner.scoreLabel} vs {championBanner.opponentName}
              </p>
              <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                {(['TOP', 'JG', 'MID', 'ADC', 'SUP'] as Role[]).map((r) => {
                  const st = gameState.players[playerClub.starterIds[r]];
                  return st ? (
                    <span
                      key={r}
                      className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                    >
                      <span className="text-amber-400 font-mono mr-1">{r}</span>
                      {st.name}
                    </span>
                  ) : null;
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setChampionBanner(null)}
              className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm cursor-pointer shadow-lg shadow-amber-500/20"
            >
              栄光を胸に次へ進む
            </button>
          </div>
        </div>
      )}

      {advanceConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-amber-500/50 bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <p className="text-xs font-bold text-amber-400">⚠️ ターン進行の確認</p>
              <h3 className="text-base font-extrabold text-white">
                未対応の更新項目があります
              </h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-200 list-disc pl-4">
              {advanceConfirmModal.reasons.map((reason, idx) => (
                <li key={idx} className="leading-relaxed">
                  {reason}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdvanceConfirmModal(null)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
              >
                キャンセル
              </button>
              {advanceConfirmModal.hasExpiring && (
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceConfirmModal(null);
                    handleSelectTab('ROSTER');
                  }}
                  className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  ロスターを確認する
                </button>
              )}
              {advanceConfirmModal.hasEmptySponsor && (
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceConfirmModal(null);
                    handleSelectTab('SPONSOR');
                  }}
                  className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  スポンサーを確認する
                </button>
              )}
              <button
                type="button"
                onClick={proceedAdvanceWeek}
                className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                このまま次へ進む
              </button>
            </div>
          </div>
        </div>
      )}

      {gameState.expedition && !gameState.expedition.isConfigured && !gameState.pendingEvent && (
        <ExpeditionModal
          expedition={gameState.expedition}
          playerRegionId={gameState.playerRegionId}
          clubFunds={playerClub.funds}
          onConfirm={handleConfirmExpedition}
        />
      )}

      {gameState.pendingEvent && (
        <EventModal
          event={gameState.pendingEvent}
          clubFunds={playerClub.funds}
          onSelectChoice={handleResolveEvent}
        />
      )}
    </div>
  );
}
