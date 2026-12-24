import { useState } from 'react';
import {
  Gavel,
  Pause,
  Play,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
  ArrowRight,
  SkipForward,
  RefreshCw,
  Link2,
  Eye,
  Check,
} from 'lucide-react';
import { AuctionPhase, AuctionSettings, BidEntry, Player, Team, TeamPresence } from '../types';
import { formatMoney } from '../data/currencies';
import { SpinWheel } from './SpinWheel';
import { CountdownGauge } from './CountdownGauge';

interface LiveAuctionViewProps {
  settings: AuctionSettings;
  players: Player[];
  teams: Team[];
  phase: AuctionPhase;
  currentPlayer: Player | null;
  currentBid: number;
  leadingTeamId: string | null;
  bidHistory: BidEntry[];
  lotCounter: number;
  countProgress: number;
  isPaused: boolean;
  resetPulseKey: number;
  spinTrigger: number;
  onSpinStart: (targetPlayerId?: string) => void;
  onSpinEnd: (player: Player) => void;
  onRequestSpin: () => void;
  onStartBidding: () => void;
  onPlaceBid: (teamId: string, amount: number) => void;
  onUndoLastBid: () => void;
  onTogglePause: () => void;
  onSellNow: () => void;
  onMarkUnsold: () => void;
  onReturnToWheel: () => void;
  onRequeueUnsold: () => void;
  onToggleSound: () => void;
  onGoToResults: () => void;
  onGoToSetup: () => void;
  roomCode?: string | null;
  presence?: TeamPresence[];
  spectatorLinkCopied?: boolean;
  onCopySpectatorLink: () => void;
  onOpenRoomModal: () => void;
  onOpenJoinModal: () => void;
}

export function LiveAuctionView({
  settings,
  players,
  teams,
  phase,
  currentPlayer,
  currentBid,
  leadingTeamId,
  bidHistory,
  lotCounter,
  countProgress,
  isPaused,
  resetPulseKey,
  spinTrigger,
  onSpinStart,
  onSpinEnd,
  onRequestSpin,
  onStartBidding,
  onPlaceBid,
  onUndoLastBid,
  onTogglePause,
  onSellNow,
  onMarkUnsold,
  onReturnToWheel,
  onRequeueUnsold,
  onToggleSound,
  onGoToResults,
  onGoToSetup,
  roomCode = null,
  presence = [],
  spectatorLinkCopied = false,
  onCopySpectatorLink,
  onOpenRoomModal,
  onOpenJoinModal,
}: LiveAuctionViewProps) {
  const availablePlayers = players.filter((p) => p.status === 'available');
  const soldPlayers = players.filter((p) => p.status === 'sold');
  const unsoldPlayers = players.filter((p) => p.status === 'unsold');
  const leadingTeam = teams.find((t) => t.id === leadingTeamId) ?? null;

  const canRunAuction = players.length >= 2;
  const hasEnoughTeams = teams.length >= 2;
  const maxTeams = settings.maxTeams ?? 8;
  const nextBidAmount =
    currentPlayer === null
      ? 0
      : leadingTeamId === null
        ? currentPlayer.basePrice
        : currentBid + settings.bidIncrement;

  // Custom jump bid state
  const [jumpTeamId, setJumpTeamId] = useState<string>('');
  const [jumpAmount, setJumpAmount] = useState<string>('');
  const [jumpError, setJumpError] = useState<string>('');

  const handleJumpBid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlayer || phase !== 'bidding') return;
    const teamId = jumpTeamId || teams[0]?.id;
    const team = teams.find((t) => t.id === teamId);
    if (!team) {
      setJumpError('Select a team.');
      return;
    }
    if (team.id === leadingTeamId) {
      setJumpError(`${team.name} already holds the highest bid.`);
      return;
    }
    const amt = Number(jumpAmount);
    if (!Number.isFinite(amt) || amt < nextBidAmount) {
      setJumpError(`Bid must be at least ${formatMoney(nextBidAmount, settings.currency)}.`);
      return;
    }
    if (amt > team.remainingBudget) {
      setJumpError(`${team.name} only has ${formatMoney(team.remainingBudget, settings.currency)} left.`);
      return;
    }
    const teamWon = players.filter((p) => p.soldToTeamId === team.id).length;
    if (settings.maxSquadSize > 0 && teamWon >= settings.maxSquadSize) {
      setJumpError(`${team.name} has reached the max squad size.`);
      return;
    }
    setJumpError('');
    setJumpAmount('');
    onPlaceBid(team.id, amt);
  };

  if (!canRunAuction) {
    return (
      <div className="max-w-[720px] mx-auto px-4 py-16 text-center space-y-5">
        <h1 className="font-display font-bold text-4xl text-slate-900">
          Add at Least 2 Players to Open Auction
        </h1>
        <p className="text-sm text-slate-600">
          Currently you have {players.length} {players.length === 1 ? 'player' : 'players'}. Add players in Setup, then share the Owner Link so teams can sign in and join automatically.
        </p>
        <button
          type="button"
          onClick={onGoToSetup}
          className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          Back to Setup
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Compact Live Auction Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
          <h1 className="font-display font-bold text-3xl text-slate-900 tracking-tight truncate">
            {settings.title || 'Live Sports Auction'}
          </h1>
          <span className="text-xs text-slate-500 whitespace-nowrap">
            {settings.sport} · {availablePlayers.length} on wheel · {soldPlayers.length} sold · {unsoldPlayers.length} unsold
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="hidden xl:inline text-xs font-mono text-slate-500 tabular-nums mr-1">
            +{formatMoney(settings.bidIncrement, settings.currency)} · {settings.countStepSeconds}s/count
          </span>
          <button
            type="button"
            onClick={onOpenJoinModal}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Join Room
          </button>
          <button
            type="button"
            onClick={onCopySpectatorLink}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              spectatorLinkCopied
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {spectatorLinkCopied ? <Check className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {spectatorLinkCopied ? 'Copied!' : 'Spectator Link'}
          </button>
          <button
            type="button"
            onClick={onOpenRoomModal}
            className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
              roomCode
                ? 'border-emerald-700 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            {roomCode
              ? `Room ${roomCode}${
                  presence.filter((p) => p.connected).length > 0
                    ? ` · ${presence.filter((p) => p.connected).length} online`
                    : ''
                }`
              : 'Share Owner Link'}
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {settings.soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
            {settings.soundEnabled ? 'Sound On' : 'Muted'}
          </button>
        </div>
      </div>

      {/* Main Two-Column Draft Room */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT DOMINANT STAGE */}
        <div className="lg:col-span-8 space-y-6">
          {/* WHEEL / SPINNING STATE (also safe fallback if currentPlayer is missing) */}
          {(phase === 'wheel' ||
            phase === 'spinning' ||
            (!currentPlayer &&
              (phase === 'spotlight' ||
                phase === 'bidding' ||
                phase === 'sold' ||
                phase === 'unsold'))) && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col items-center">
              <div className="text-center mb-6">
                <p className="text-xs font-medium text-slate-500 mb-1">
                  Lot {String(lotCounter + 1).padStart(2, '0')} · Spin to Draw
                </p>
                <h2 className="font-display font-bold text-3xl sm:text-4xl text-slate-900">
                  {phase === 'spinning' ? 'Drawing Next Player...' : 'Spin the Wheel'}
                </h2>
              </div>

              <SpinWheel
                players={availablePlayers}
                currency={settings.currency}
                isSpinning={phase === 'spinning'}
                onSpinStart={onSpinStart}
                onSpinEnd={onSpinEnd}
                spinTrigger={spinTrigger}
              />

              {!hasEnoughTeams && (
                <div className="mt-4 w-full max-w-md rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs text-amber-900 space-y-2">
                  <p className="font-semibold">
                    Waiting for teams to join ({teams.length} / {maxTeams})
                  </p>
                  <p>
                    Share the Owner Link or Room Code so at least 2 owners join and register their team (no login needed), or pre-add teams in Setup.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenRoomModal}
                    className="h-8 px-3.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    {roomCode ? 'Open Owner Share Link' : 'Create Room & Get Owner Link'}
                  </button>
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onRequestSpin}
                  disabled={phase === 'spinning' || availablePlayers.length === 0 || !hasEnoughTeams}
                  className="px-7 py-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {phase === 'spinning' ? 'Spinning...' : 'Spin the Wheel'}
                </button>
                {phase === 'spinning' && (
                  <button
                    type="button"
                    onClick={onReturnToWheel}
                    className="px-4 py-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset Wheel
                  </button>
                )}
                {unsoldPlayers.length > 0 && phase !== 'spinning' && (
                  <button
                    type="button"
                    onClick={onRequeueUnsold}
                    className="px-4 py-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Re-add {unsoldPlayers.length} Unsold
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-400 mt-4">
                Press Space to spin · Press 1–{Math.min(9, teams.length)} during bidding to place a team bid
              </p>

              {/* Remaining Pool List */}
              {availablePlayers.length > 0 && (
                <div className="w-full mt-8 pt-6 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">
                    Waiting on the Wheel ({availablePlayers.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-sm">
                    {availablePlayers.map((p) => (
                      <div key={p.id} className="flex items-baseline justify-between gap-2 py-1 border-b border-slate-100">
                        <span className="text-slate-800 font-medium truncate">{p.name}</span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                          {formatMoney(p.basePrice, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SPOTLIGHT / BIDDING / SOLD / UNSOLD STAGE */}
          {currentPlayer && (phase === 'spotlight' || phase === 'bidding' || phase === 'sold' || phase === 'unsold') && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              {/* Top Player Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-6">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500 font-medium mb-1">
                    Lot {String(lotCounter).padStart(2, '0')} · {currentPlayer.role} · Base {formatMoney(currentPlayer.basePrice, settings.currency)}
                  </p>
                  <h2 className="font-display font-bold text-5xl sm:text-6xl text-slate-900 leading-[0.98] tracking-tight break-words">
                    {currentPlayer.name}
                  </h2>
                </div>

                {/* Result Stamp when Sold or Unsold */}
                {phase === 'sold' && leadingTeam && (
                  <div className="animate-gavel-stamp shrink-0 self-start sm:self-center border-2 border-emerald-700 text-emerald-800 bg-emerald-50 rounded-lg px-5 py-2.5 text-center">
                    <div className="font-display font-bold text-3xl leading-none tracking-wide">
                      SOLD
                    </div>
                    <div className="text-xs font-semibold mt-1">{leadingTeam.name}</div>
                  </div>
                )}
                {phase === 'unsold' && (
                  <div className="animate-gavel-stamp shrink-0 self-start sm:self-center border-2 border-amber-700 text-amber-800 bg-amber-50 rounded-lg px-5 py-2.5 text-center">
                    <div className="font-display font-bold text-3xl leading-none tracking-wide">
                      UNSOLD
                    </div>
                    <div className="text-xs font-medium mt-1">No bids placed</div>
                  </div>
                )}
              </div>

              {/* Center Live Bid Readout + 1-2-3 Countdown Gauge */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                {/* Bid Info */}
                <div className="md:col-span-7 space-y-6">
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      {leadingTeam
                        ? phase === 'sold'
                          ? 'Winning Bid'
                          : 'Current Highest Bid'
                        : 'Starting Base Price'}
                    </div>
                    <div className="font-mono font-semibold text-4xl sm:text-5xl text-slate-900 tabular-nums mt-1 tracking-tight">
                      {formatMoney(leadingTeam ? currentBid : currentPlayer.basePrice, settings.currency)}
                    </div>
                  </div>

                  {/* Leading Team Display */}
                  <div className="pt-4 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-500 mb-2">
                      {leadingTeam ? 'Highest Bidder' : 'Leading Team'}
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
                            {phase === 'sold'
                              ? `Remaining purse: ${formatMoney(leadingTeam.remainingBudget, settings.currency)}`
                              : `Next bid: ${formatMoney(nextBidAmount, settings.currency)}`}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">
                        No bids yet. Opening bid starts at{' '}
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatMoney(currentPlayer.basePrice, settings.currency)}
                        </span>
                        .
                      </p>
                    )}
                  </div>

                  {/* Auctioneer Controls */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2">
                    {phase === 'spotlight' && (
                      <>
                        <button
                          type="button"
                          onClick={onStartBidding}
                          className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                        >
                          <Play className="w-4 h-4" />
                          Start 1-2-3 Bidding
                        </button>
                        <button
                          type="button"
                          onClick={onReturnToWheel}
                          className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Re-spin
                        </button>
                      </>
                    )}

                    {phase === 'bidding' && (
                      <>
                        <button
                          type="button"
                          onClick={onTogglePause}
                          className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                          {isPaused ? 'Resume' : 'Pause'}
                        </button>
                        {leadingTeam ? (
                          <button
                            type="button"
                            onClick={onSellNow}
                            className="px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Gavel className="w-4 h-4" />
                            Sell Now
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onMarkUnsold}
                            className="px-4 py-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <SkipForward className="w-4 h-4" />
                            Mark Unsold
                          </button>
                        )}
                        {bidHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={onUndoLastBid}
                            className="px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Undo2 className="w-4 h-4" />
                            Undo Bid
                          </button>
                        )}
                      </>
                    )}

                    {(phase === 'sold' || phase === 'unsold') && (
                      <>
                        {availablePlayers.length > 0 ? (
                          <button
                            type="button"
                            onClick={onReturnToWheel}
                            className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                          >
                            Next Player · Spin Wheel
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onGoToResults}
                            className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
                          >
                            View Final Results
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}
                        {unsoldPlayers.length > 0 && (
                          <button
                            type="button"
                            onClick={onRequeueUnsold}
                            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <RefreshCw className="w-4 h-4" />
                            Re-add Unsold ({unsoldPlayers.length})
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Countdown 1-2-3 Gauge */}
                <div className="md:col-span-5 flex justify-center md:border-l md:border-slate-100 md:pl-4">
                  <CountdownGauge
                    countProgress={countProgress}
                    isPaused={isPaused}
                    isActive={phase === 'bidding'}
                    resetPulseKey={resetPulseKey}
                    hasBids={Boolean(leadingTeam)}
                    stepSeconds={settings.countStepSeconds}
                  />
                </div>
              </div>

              {/* Current Lot Bid Tape */}
              {bidHistory.length > 0 && (
                <div className="border-t border-slate-100 pt-5">
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">
                    Bid Activity for This Player ({bidHistory.length})
                  </h3>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 text-sm">
                    {bidHistory.map((entry, idx) => (
                      <div
                        key={entry.id}
                        className="py-2 flex items-center justify-between gap-3"
                      >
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
                          {formatMoney(entry.amount, settings.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* COMPLETE STATE */}
          {phase === 'complete' && (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-5">
              <p className="text-xs font-semibold text-emerald-700">Auction Complete</p>
              <h2 className="font-display font-bold text-4xl sm:text-5xl text-slate-900">
                Every Player Has Been Drawn
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                {soldPlayers.length} sold and {unsoldPlayers.length} unsold across {teams.length} participating teams.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onGoToResults}
                  className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  View Full Results
                </button>
                {unsoldPlayers.length > 0 && (
                  <button
                    type="button"
                    onClick={onRequeueUnsold}
                    className="px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Re-auction {unsoldPlayers.length} Unsold
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANEL: TEAM BIDDING FLOOR */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Team Bidding Board</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {phase === 'bidding'
                  ? `Tap a team to bid ${formatMoney(nextBidAmount, settings.currency)}`
                  : 'Purses update live as players sell'}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {teams.map((team, idx) => {
              const wonCount = players.filter((p) => p.soldToTeamId === team.id).length;
              const isLeading = team.id === leadingTeamId && (phase === 'bidding' || phase === 'sold');
              const isFull = settings.maxSquadSize > 0 && wonCount >= settings.maxSquadSize;
              const cannotAfford = phase === 'bidding' && team.remainingBudget < nextBidAmount;
              const bidDisabled =
                phase !== 'bidding' ||
                isLeading ||
                cannotAfford ||
                isFull;
              const pctLeft =
                team.startingBudget > 0
                  ? Math.min(100, Math.max(0, (team.remainingBudget / team.startingBudget) * 100))
                  : 0;
              const teamPresence = presence.find((p) => p.teamId === team.id);

              return (
                <div
                  key={team.id}
                  className={`rounded-lg border p-3.5 transition-colors ${
                    isLeading
                      ? 'border-emerald-700 bg-emerald-50/50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-md text-white font-display font-bold text-xs flex items-center justify-center shrink-0"
                        style={{ backgroundColor: team.color }}
                      >
                        {team.code.slice(0, 3)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{team.name}</span>
                          {idx < 9 && (
                            <kbd className="hidden sm:inline-block text-[10px] font-mono text-slate-400 border border-slate-200 rounded px-1 leading-tight">
                              {idx + 1}
                            </kbd>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums truncate">
                          {formatMoney(team.remainingBudget, settings.currency)} · {wonCount}
                          {settings.maxSquadSize > 0 ? `/${settings.maxSquadSize}` : ''} won
                          {teamPresence?.connected ? ' · Owner live' : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={bidDisabled}
                      onClick={() => onPlaceBid(team.id, nextBidAmount)}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        isLeading
                          ? 'bg-emerald-700 text-white cursor-default'
                          : bidDisabled
                            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            : 'bg-slate-900 hover:bg-emerald-700 text-white cursor-pointer active:scale-95'
                      }`}
                    >
                      {isLeading
                        ? 'Leading'
                        : isFull
                          ? 'Full'
                          : cannotAfford
                            ? 'Low Purse'
                            : phase === 'bidding'
                              ? `Bid ${formatMoney(nextBidAmount, settings.currency)}`
                              : 'Waiting'}
                    </button>
                  </div>

                  {/* Subtle remaining purse progress bar */}
                  <div className="mt-2.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${pctLeft}%`,
                        backgroundColor: team.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Custom Jump Bid */}
          {phase === 'bidding' && (
            <form onSubmit={handleJumpBid} className="pt-4 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600">
                Custom Jump Bid
              </div>
              <div className="grid grid-cols-12 gap-2">
                <select
                  value={jumpTeamId || teams[0]?.id || ''}
                  onChange={(e) => setJumpTeamId(e.target.value)}
                  className="col-span-5 h-9 px-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                  aria-label="Team for custom bid"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={nextBidAmount}
                  value={jumpAmount}
                  onChange={(e) => setJumpAmount(e.target.value)}
                  placeholder={`>= ${nextBidAmount}`}
                  className="col-span-4 h-9 px-2.5 text-xs font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                  aria-label="Custom bid amount"
                />
                <button
                  type="submit"
                  className="col-span-3 h-9 rounded-lg bg-slate-900 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Place
                </button>
              </div>
              {jumpError && <p className="text-xs text-red-600">{jumpError}</p>}
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}
