import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, LogOut } from 'lucide-react';
import { RoomSnapshot } from '../types';
import { formatMoney } from '../data/currencies';
import { CountdownGauge } from './CountdownGauge';
import { auctionAudio } from '../utils/audio';
import {
  computeAnchoredProgress,
  computeDiscreteStep,
  createOrUpdateCountdownAnchor,
  subscribeSpectatorFeed,
  type MonotonicCountdownAnchor,
} from '../services/liveRoomService';

interface SpectatorViewProps {
  roomCode: string;
  onExitToHost: () => void;
}

export function SpectatorView({
  roomCode,
  onExitToHost,
}: SpectatorViewProps) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [liveCountProgress, setLiveCountProgress] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<'live' | 'teams' | 'results'>('live');
  const [soundEnabled, setSoundEnabled] = useState(true);

  const lastStepRef = useRef<number>(0);
  const lastResetRef = useRef<number>(0);
  const lastPhaseRef = useRef<string>('');
  const countdownAnchorRef = useRef<MonotonicCountdownAnchor | null>(null);
  const isInitialSnapRef = useRef<boolean>(true);

  useEffect(() => {
    auctionAudio.setEnabled(soundEnabled);
  }, [soundEnabled]);

  const triggerAudioFromSnapshot = (next: RoomSnapshot) => {
    if (next.resetPulseKey !== lastResetRef.current) {
      if (lastResetRef.current !== 0 && next.phase === 'bidding' && next.leadingTeamId) {
        auctionAudio.playBid();
      }
      lastResetRef.current = next.resetPulseKey;
      lastStepRef.current = 0;
    }

    if (next.phase === 'sold' && lastPhaseRef.current !== 'sold') {
      auctionAudio.playSold();
    } else if (next.phase === 'unsold' && lastPhaseRef.current !== 'unsold') {
      auctionAudio.playUnsold();
    } else if (next.phase === 'spotlight' && lastPhaseRef.current !== 'spotlight') {
      auctionAudio.playReveal();
    }
    lastPhaseRef.current = next.phase;
  };

  // Connect directly via Firestore onSnapshot — no login required for spectators.
  // Reads strictly from public spectatorFeeds/{spectatorCode} (zero ownerCode or PII).
  useEffect(() => {
    isInitialSnapRef.current = true;
    countdownAnchorRef.current = null;
    const unsubscribe = subscribeSpectatorFeed(
      roomCode,
      (next) => {
        const isInitial = isInitialSnapRef.current;
        isInitialSnapRef.current = false;
        const nextAnchor = createOrUpdateCountdownAnchor(
          countdownAnchorRef.current,
          next.phase,
          next.isPaused,
          next.resetPulseKey,
          next.countStartedAtMs,
          next.countPausedProgress,
          next.settings.countStepSeconds,
          isInitial,
        );
        countdownAnchorRef.current = nextAnchor;

        setWsConnected(true);
        setLoadError('');
        triggerAudioFromSnapshot(next);
        setSnapshot(next);
        setLiveCountProgress(
          computeAnchoredProgress(
            nextAnchor,
            next.phase,
            next.isPaused,
            next.countPausedProgress,
            next.settings.countStepSeconds,
          ),
        );
      },
      (errMsg) => {
        setWsConnected(false);
        setLoadError(errMsg);
      },
    );

    return () => {
      unsubscribe();
      countdownAnchorRef.current = null;
      setWsConnected(false);
    };
  }, [roomCode]);

  // Smooth local 60fps 1-2-3 countdown using monotonic anchor (immune to device clock skew)
  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.phase !== 'bidding' || snapshot.isPaused || !snapshot.countStartedAtMs) {
      setLiveCountProgress(
        computeAnchoredProgress(
          countdownAnchorRef.current,
          snapshot.phase,
          snapshot.isPaused,
          snapshot.countPausedProgress,
          snapshot.settings.countStepSeconds,
        ),
      );
      return;
    }

    let rafId = 0;
    const tick = () => {
      const progress = computeAnchoredProgress(
        countdownAnchorRef.current,
        snapshot.phase,
        snapshot.isPaused,
        snapshot.countPausedProgress,
        snapshot.settings.countStepSeconds,
      );
      setLiveCountProgress(progress);
      const discrete = computeDiscreteStep(progress);
      if (discrete > lastStepRef.current && discrete <= 3) {
        lastStepRef.current = discrete;
        auctionAudio.playCount(discrete as 1 | 2 | 3);
      }
      if (progress < 3) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    snapshot?.phase,
    snapshot?.isPaused,
    snapshot?.countStartedAtMs,
    snapshot?.countPausedProgress,
    snapshot?.settings.countStepSeconds,
    snapshot?.resetPulseKey,
  ]);

  // --- ROOM NOT FOUND / UNAVAILABLE ---
  if (loadError && !snapshot) {
    return (
      <div className="min-h-screen bg-[#D9D7D4] flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <span className="font-display font-bold text-2xl tracking-tight text-slate-900">
            Squad X
          </span>
          <div className="flex items-center gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={onExitToHost}
              className="text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Home
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
            <h1 className="font-display font-bold text-3xl text-slate-900">
              Room Unavailable
            </h1>
            <p className="text-sm text-slate-600">{loadError}</p>
            <button
              type="button"
              onClick={onExitToHost}
              className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white cursor-pointer"
            >
              Open Auctioneer Console
            </button>
          </div>
        </main>
      </div>
    );
  }

  // --- INSTANT LOADING STATE ---
  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#D9D7D4] flex items-center justify-center text-sm text-slate-500">
        Joining live auction room <span className="font-mono font-semibold ml-1.5">{roomCode}</span>...
      </div>
    );
  }

  const currentPlayer = snapshot.players.find((p) => p.id === snapshot.currentPlayerId) ?? null;
  const leadingTeam = snapshot.teams.find((t) => t.id === snapshot.leadingTeamId) ?? null;
  const availablePlayers = snapshot.players.filter((p) => p.status === 'available');
  const soldPlayers = snapshot.players
    .filter((p) => p.status === 'sold')
    .sort((a, b) => (b.lotNumber ?? 0) - (a.lotNumber ?? 0));
  const unsoldPlayers = snapshot.players.filter((p) => p.status === 'unsold');
  const totalSpend = soldPlayers.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);

  return (
    <div className="min-h-screen bg-[#D9D7D4] flex flex-col">
      {/* Focused Spectator Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display font-bold text-2xl tracking-tight text-slate-900 shrink-0">
            Squad X
          </span>
          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">|</span>
          <div className="hidden sm:block min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate leading-tight">
              {snapshot.settings.title}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
              Room {snapshot.roomCode} · Spectator · {wsConnected ? 'Live' : 'Reconnecting'}
              {snapshot.spectatorCount ? ` · ${snapshot.spectatorCount} watching` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1.5"
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>
          <button
            type="button"
            onClick={onExitToHost}
            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8">
        <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-4 h-11">
          <div className="flex items-center gap-6 h-full">
            {(
              [
                { id: 'live', label: 'Live Floor' },
                { id: 'teams', label: `Teams (${snapshot.teams.length})` },
                { id: 'results', label: `Results (${soldPlayers.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-full text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-emerald-700 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-slate-500 whitespace-nowrap">
            Read-only view
          </span>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'live' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Main Broadcast Stage */}
            <div className="lg:col-span-8 space-y-6">
              {(snapshot.phase === 'wheel' || snapshot.phase === 'spinning') && (
                <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center space-y-4">
                  <p className="text-xs font-medium text-slate-500">
                    Lot {String(snapshot.lotCounter + 1).padStart(2, '0')} · {availablePlayers.length} players remaining
                  </p>
                  <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900">
                    {snapshot.phase === 'spinning'
                      ? 'Drawing Next Player...'
                      : 'Waiting for Next Player'}
                  </h1>
                  <p className="text-sm text-slate-600 max-w-md mx-auto">
                    {snapshot.phase === 'spinning'
                      ? 'The auctioneer is drawing the next player right now.'
                      : 'Watch this screen for live bids and the 1–2–3 countdown as soon as the next player is drawn.'}
                  </p>

                  {availablePlayers.length > 0 && (
                    <div className="pt-6 border-t border-slate-100 text-left">
                      <div className="text-xs font-semibold text-slate-500 mb-3 text-center">
                        Remaining Players in the Pool
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1.5 text-sm">
                        {availablePlayers.map((p) => (
                          <div key={p.id} className="flex items-baseline justify-between gap-2 py-1 border-b border-slate-100">
                            <span className="text-slate-800 font-medium truncate">{p.name}</span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                              {formatMoney(p.basePrice, snapshot.settings.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {snapshot.phase === 'complete' && (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                  <p className="text-xs font-semibold text-emerald-700">Auction Complete</p>
                  <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900">
                    Final Results Are In
                  </h1>
                  <p className="text-sm text-slate-600">
                    {soldPlayers.length} sold and {unsoldPlayers.length} unsold · Total spent{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(totalSpend, snapshot.settings.currency)}
                    </span>
                  </p>
                </div>
              )}

              {currentPlayer &&
                (snapshot.phase === 'spotlight' ||
                  snapshot.phase === 'bidding' ||
                  snapshot.phase === 'sold' ||
                  snapshot.phase === 'unsold') && (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-6">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 font-medium mb-1">
                          Lot {String(snapshot.lotCounter).padStart(2, '0')} · {currentPlayer.role} · Base{' '}
                          {formatMoney(currentPlayer.basePrice, snapshot.settings.currency)}
                        </p>
                        <h1 className="font-display font-bold text-5xl sm:text-6xl text-slate-900 leading-[0.98] break-words">
                          {currentPlayer.name}
                        </h1>
                      </div>

                      {snapshot.phase === 'sold' && leadingTeam && (
                        <div className="animate-gavel-stamp shrink-0 self-start sm:self-center border-2 border-emerald-700 text-emerald-800 bg-emerald-50 rounded-lg px-5 py-2.5 text-center">
                          <div className="font-display font-bold text-3xl leading-none tracking-wide">
                            SOLD
                          </div>
                          <div className="text-xs font-semibold mt-1">{leadingTeam.name}</div>
                        </div>
                      )}
                      {snapshot.phase === 'unsold' && (
                        <div className="animate-gavel-stamp shrink-0 self-start sm:self-center border-2 border-amber-700 text-amber-800 bg-amber-50 rounded-lg px-5 py-2.5 text-center">
                          <div className="font-display font-bold text-3xl leading-none tracking-wide">
                            UNSOLD
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                      <div className="md:col-span-7 space-y-5">
                        <div>
                          <div className="text-xs text-slate-500 font-medium">
                            {leadingTeam
                              ? snapshot.phase === 'sold'
                                ? 'Winning Bid'
                                : 'Current Highest Bid'
                              : 'Starting Base Price'}
                          </div>
                          <div className="font-mono font-semibold text-4xl sm:text-5xl text-slate-900 tabular-nums mt-1">
                            {formatMoney(
                              leadingTeam ? snapshot.currentBid : currentPlayer.basePrice,
                              snapshot.settings.currency,
                            )}
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100">
                          <div className="text-xs font-medium text-slate-500 mb-2">
                            Leading Team
                          </div>
                          {leadingTeam ? (
                            <div className="flex items-center gap-3">
                              <span
                                className="w-11 h-11 rounded-lg text-white font-display font-bold text-base flex items-center justify-center shrink-0"
                                style={{ backgroundColor: leadingTeam.color }}
                              >
                                {leadingTeam.code.slice(0, 3)}
                              </span>
                              <div>
                                <div className="text-lg font-bold text-slate-900 leading-tight">
                                  {leadingTeam.name}
                                </div>
                                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                                  Remaining purse: {formatMoney(leadingTeam.remainingBudget, snapshot.settings.currency)}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <p className="text-sm text-slate-500">
                              {snapshot.phase === 'spotlight'
                                ? 'Bidding opens shortly.'
                                : 'No bids placed yet.'}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-5 flex justify-center md:border-l md:border-slate-100 md:pl-4">
                        <CountdownGauge
                          countProgress={liveCountProgress}
                          isPaused={snapshot.isPaused}
                          isActive={snapshot.phase === 'bidding'}
                          resetPulseKey={snapshot.resetPulseKey}
                          hasBids={Boolean(leadingTeam)}
                          stepSeconds={snapshot.settings.countStepSeconds}
                        />
                      </div>
                    </div>

                    {snapshot.bidHistory.length > 0 && (
                      <div className="border-t border-slate-100 pt-5">
                        <h2 className="text-xs font-semibold text-slate-500 mb-3">
                          Live Bid Activity ({snapshot.bidHistory.length})
                        </h2>
                        <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-sm">
                          {snapshot.bidHistory.map((entry, idx) => (
                            <div key={entry.id} className="py-2 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="w-6 h-6 rounded text-white font-display font-bold text-[11px] flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: entry.teamColor }}
                                >
                                  {entry.teamCode.slice(0, 2)}
                                </span>
                                <span className="font-medium text-slate-900 truncate">
                                  {entry.teamName}
                                </span>
                                {idx === 0 && (
                                  <span className="text-xs text-emerald-700 font-medium shrink-0">
                                    Leading
                                  </span>
                                )}
                                {idx > 0 && entry.resetFromCount > 0 && (
                                  <span className="text-xs text-slate-400 shrink-0">
                                    reset from {entry.resetFromCount}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                                {formatMoney(entry.amount, snapshot.settings.currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
            </div>

            {/* Live Teams Standings Sidebar */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-semibold text-slate-900">Team Purses</h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {soldPlayers.length} sold · {availablePlayers.length} left
                </p>
              </div>

              <div className="space-y-3">
                {snapshot.teams.map((team) => {
                  const wonCount = snapshot.players.filter((p) => p.soldToTeamId === team.id).length;
                  const isLeading =
                    team.id === snapshot.leadingTeamId &&
                    (snapshot.phase === 'bidding' || snapshot.phase === 'sold');
                  const teamPresence = snapshot.presence.find((p) => p.teamId === team.id);
                  const pctLeft =
                    team.startingBudget > 0
                      ? Math.min(100, Math.max(0, (team.remainingBudget / team.startingBudget) * 100))
                      : 0;
                  return (
                    <div
                      key={team.id}
                      className={`rounded-lg border p-3.5 transition-colors ${
                        isLeading ? 'border-emerald-700 bg-emerald-50/40' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-md text-white font-display font-bold text-xs flex items-center justify-center shrink-0"
                            style={{ backgroundColor: team.color }}
                          >
                            {team.code.slice(0, 3)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 truncate">
                              {team.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {wonCount} won{teamPresence?.connected ? ' · Owner online' : ''}
                            </div>
                          </div>
                        </div>
                        <div className="font-mono font-semibold text-xs text-slate-900 tabular-nums shrink-0">
                          {formatMoney(team.remainingBudget, snapshot.settings.currency)}
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-all duration-300"
                          style={{ width: `${pctLeft}%`, backgroundColor: team.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'teams' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {snapshot.teams.map((team) => {
              const roster = snapshot.players
                .filter((p) => p.soldToTeamId === team.id)
                .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
              const spent = team.startingBudget - team.remainingBudget;
              return (
                <section key={team.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-10 h-10 rounded-lg text-white font-display font-bold text-base flex items-center justify-center shrink-0"
                        style={{ backgroundColor: team.color }}
                      >
                        {team.code.slice(0, 3)}
                      </span>
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-slate-900 truncate">{team.name}</h2>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          Spent {formatMoney(spent, snapshot.settings.currency)} · {roster.length} players
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] text-slate-500">Left</div>
                      <div className="font-mono font-semibold text-base text-slate-900 tabular-nums">
                        {formatMoney(team.remainingBudget, snapshot.settings.currency)}
                      </div>
                    </div>
                  </div>

                  {roster.length === 0 ? (
                    <p className="text-sm text-slate-400 text-center py-4">No players yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-sm">
                      {roster.map((p) => (
                        <div key={p.id} className="py-2 flex items-baseline justify-between gap-3">
                          <span className="font-medium text-slate-900">
                            {p.name}
                            <span className="text-xs text-slate-500 font-normal ml-2">{p.role}</span>
                          </span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                            {formatMoney(p.soldPrice ?? 0, snapshot.settings.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}

        {activeTab === 'results' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">Sold Players</h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                Total spent: {formatMoney(totalSpend, snapshot.settings.currency)}
              </span>
            </div>

            {soldPlayers.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                No players have been sold yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3">Lot</th>
                      <th className="py-2 px-3">Player</th>
                      <th className="py-2 px-3">Winning Team</th>
                      <th className="py-2 pl-3 text-right">Sold Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {soldPlayers.map((p) => {
                      const team = snapshot.teams.find((t) => t.id === p.soldToTeamId);
                      return (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 tabular-nums">
                            {String(p.lotNumber ?? 0).padStart(2, '0')}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{p.name}</td>
                          <td className="py-2.5 px-3 text-slate-700">{team?.name ?? '—'}</td>
                          <td className="py-2.5 pl-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatMoney(p.soldPrice ?? 0, snapshot.settings.currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
