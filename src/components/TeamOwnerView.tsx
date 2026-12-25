import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, LogOut, Gavel, ArrowRight, Lock } from 'lucide-react';
import { RoomSnapshot } from '../types';
import { formatMoney } from '../data/currencies';
import { TEAM_COLOR_PALETTE } from '../data/starterPreset';
import { CountdownGauge } from './CountdownGauge';
import { auctionAudio } from '../utils/audio';
import {
  computeAnchoredProgress,
  computeDiscreteStep,
  createOrUpdateCountdownAnchor,
  fetchOwnerRoomInfo,
  joinOwnerRoom,
  leaveOwnerRoom,
  placeOwnerBid,
  subscribeOwnerRoom,
  type MonotonicCountdownAnchor,
  type OwnerRoomInfo,
} from '../services/liveRoomService';

interface TeamOwnerViewProps {
  roomCode: string;
  onSwitchToSpectator?: () => void;
  onExitToHost: () => void;
}

export function TeamOwnerView({ roomCode, onSwitchToSpectator, onExitToHost }: TeamOwnerViewProps) {
  const [roomInfo, setRoomInfo] = useState<OwnerRoomInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [infoError, setInfoError] = useState('');
  const [isSpectatorOnlyCode, setIsSpectatorOnlyCode] = useState(false);

  // Frictionless Team Join Form (no login required)
  const [teamNameInput, setTeamNameInput] = useState('');
  const [teamCodeInput, setTeamCodeInput] = useState('');
  const [teamColorInput, setTeamColorInput] = useState(TEAM_COLOR_PALETTE[0]);
  const [ownerNameInput, setOwnerNameInput] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  // Active owner session synced directly via Firestore onSnapshot
  const [myTeamId, setMyTeamId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [liveCountProgress, setLiveCountProgress] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [bidError, setBidError] = useState('');
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [customBidAmount, setCustomBidAmount] = useState('');
  const [ownerTab, setOwnerTab] = useState<'floor' | 'squad' | 'teams'>('floor');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [releasedNotice, setReleasedNotice] = useState('');

  const lastStepRef = useRef<number>(0);
  const lastResetRef = useRef<number>(0);
  const lastPhaseRef = useRef<string>('');
  const seenClaimedRef = useRef<boolean>(false);
  const countdownAnchorRef = useRef<MonotonicCountdownAnchor | null>(null);
  const isInitialSnapRef = useRef<boolean>(true);

  useEffect(() => {
    auctionAudio.setEnabled(soundEnabled);
  }, [soundEnabled]);

  const fetchInfo = async () => {
    setLoadingInfo(true);
    setInfoError('');
    try {
      const result = await fetchOwnerRoomInfo(roomCode);
      if (result.kind !== 'ok') {
        setInfoError(result.message);
        setIsSpectatorOnlyCode(result.kind === 'spectator_only');
        setRoomInfo(null);
      } else {
        setIsSpectatorOnlyCode(false);
        setRoomInfo(result.info);
        setTeamColorInput(TEAM_COLOR_PALETTE[result.info.teamCount % TEAM_COLOR_PALETTE.length]);
      }
    } catch {
      setInfoError('Unable to reach Firestore. Check your connection and try again.');
      setRoomInfo(null);
    } finally {
      setLoadingInfo(false);
    }
  };

  useEffect(() => {
    void fetchInfo();
  }, [roomCode]);

  const triggerAudioFromSnapshot = (next: RoomSnapshot) => {
    if (next.resetPulseKey !== lastResetRef.current) {
      if (lastResetRef.current !== 0 && next.phase === 'bidding' && next.leadingTeamId) {
        auctionAudio.playBid();
      }
      lastResetRef.current = next.resetPulseKey;
      lastStepRef.current = 0;
      setBidError('');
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

  // Subscribe to single-document Firestore real-time updates once joined as team owner
  useEffect(() => {
    if (!myTeamId) return;
    seenClaimedRef.current = false;
    isInitialSnapRef.current = true;
    countdownAnchorRef.current = null;

    const unsubscribe = subscribeOwnerRoom(
      roomCode,
      (next) => {
        const isInitial = isInitialSnapRef.current;
        isInitialSnapRef.current = false;
        setWsConnected(true);
        const myPresence = next.presence.find((p) => p.teamId === myTeamId);
        if (myPresence?.claimed) {
          seenClaimedRef.current = true;
        } else if (seenClaimedRef.current && (!myPresence || !myPresence.claimed)) {
          setReleasedNotice(
            'The auctioneer released your team slot. You can pick or register a team again below.',
          );
          setMyTeamId(null);
          setSnapshot(null);
          void fetchInfo();
          return;
        }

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
        setBidError(errMsg);
      },
    );

    return () => {
      unsubscribe();
      countdownAnchorRef.current = null;
      setWsConnected(false);
    };
  }, [myTeamId, roomCode]);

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

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = teamNameInput.trim();
    if (!selectedTeamId && !trimmed) {
      setJoinError('Enter your team name or pick an available team below.');
      return;
    }

    setJoining(true);
    setJoinError('');
    setReleasedNotice('');
    try {
      const { teamId } = await joinOwnerRoom(roomCode, {
        teamId: selectedTeamId || undefined,
        teamName: trimmed || undefined,
        teamCode: teamCodeInput.trim().toUpperCase() || undefined,
        teamColor: teamColorInput,
        ownerName: ownerNameInput.trim() || 'Team Owner',
      });
      lastResetRef.current = 0;
      lastPhaseRef.current = '';
      lastStepRef.current = 0;
      setMyTeamId(teamId);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join as team owner.');
      void fetchInfo();
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = async () => {
    const teamToRelease = myTeamId;
    setMyTeamId(null);
    setSnapshot(null);
    setBidError('');
    if (teamToRelease) {
      try {
        await leaveOwnerRoom(roomCode, teamToRelease);
      } catch {
        // Ignore release error
      }
    }
    void fetchInfo();
  };

  const sendBid = async (amount: number) => {
    if (!myTeamId || !snapshot || bidSubmitting) return;
    setBidError('');
    setBidSubmitting(true);

    try {
      await placeOwnerBid(roomCode, myTeamId, amount);
    } catch (err) {
      setBidError(err instanceof Error ? err.message : 'Bid rejected.');
    } finally {
      setBidSubmitting(false);
    }
  };

  // --- FRICTIONLESS TEAM ENTRY VIEW (No Login Required) ---
  if (!myTeamId || !snapshot) {
    const unclaimedTeams = roomInfo?.teams.filter((t) => !t.claimed) ?? [];
    const canSelfRegister = Boolean(roomInfo && roomInfo.allowOwnerSelfRegister && !roomInfo.isFull);
    const roomLockedForNew = Boolean(roomInfo && roomInfo.isFull && unclaimedTeams.length === 0);

    return (
      <div className="min-h-screen bg-[#D9D7D4] flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onExitToHost}
            className="font-display font-bold text-2xl tracking-tight text-slate-900 cursor-pointer"
          >
            Squad X
          </button>
          <div className="flex items-center gap-4 text-xs font-medium">
            <button
              type="button"
              onClick={onExitToHost}
              className="text-slate-500 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
            >
              Home
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            {loadingInfo ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Connecting to room <span className="font-mono font-semibold">{roomCode}</span>...
              </div>
            ) : infoError || !roomInfo ? (
              <div className="space-y-4 text-center py-6">
                <h1 className="font-display font-bold text-3xl text-slate-900">
                  {isSpectatorOnlyCode ? 'Spectator Code Entered' : 'Room Unavailable'}
                </h1>
                <p className="text-sm text-slate-600">{infoError}</p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {isSpectatorOnlyCode && onSwitchToSpectator ? (
                    <button
                      type="button"
                      onClick={onSwitchToSpectator}
                      className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer"
                    >
                      Open Spectator View
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={fetchInfo}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Try Again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onExitToHost}
                    className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-xs font-semibold text-white cursor-pointer"
                  >
                    Back to Home
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5 border-b border-slate-100 pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-medium">
                    <span>
                      Team Owner Entry · Room{' '}
                      <span className="font-mono font-semibold text-slate-900">{roomInfo.roomCode}</span> ·{' '}
                      {roomInfo.sport}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {roomInfo.teamCount} / {roomInfo.maxTeams} teams
                    </span>
                  </div>
                  <h1 className="font-display font-bold text-4xl text-slate-900 leading-tight">
                    {roomInfo.title}
                  </h1>
                  <p className="text-sm text-slate-600">
                    No login required. Enter your team name below to join the live bidding floor instantly.
                  </p>
                </div>

                {releasedNotice && (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                    {releasedNotice}
                  </div>
                )}

                {roomLockedForNew ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3 text-center">
                    <div className="flex items-center justify-center gap-2 text-amber-900 font-semibold text-sm">
                      <Lock className="w-4 h-4 text-amber-700" />
                      Team Limit Reached ({roomInfo.teamCount} / {roomInfo.maxTeams})
                    </div>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      All team slots in this room are currently taken. Ask the auctioneer for the separate Spectator code if you want to watch live.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleJoinSubmit} className="space-y-4">
                    {canSelfRegister && (
                      <>
                        <div className="grid grid-cols-12 gap-3">
                          <label className="col-span-8 block">
                            <span className="text-xs font-semibold text-slate-700 block mb-1.5">
                              Your Team Name
                            </span>
                            <input
                              type="text"
                              value={teamNameInput}
                              onChange={(e) => {
                                setTeamNameInput(e.target.value);
                                setSelectedTeamId('');
                                setJoinError('');
                              }}
                              placeholder="e.g. Royal Strikers"
                              className="w-full h-11 px-3.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                              autoFocus
                            />
                          </label>
                          <label className="col-span-4 block">
                            <span className="text-xs font-medium text-slate-600 block mb-1.5">
                              Code (opt.)
                            </span>
                            <input
                              type="text"
                              maxLength={4}
                              value={teamCodeInput}
                              onChange={(e) => setTeamCodeInput(e.target.value.toUpperCase())}
                              placeholder="RST"
                              className="w-full h-11 px-3 text-sm font-mono uppercase rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                            />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-1.5" role="group" aria-label="Team color">
                            <span className="text-xs text-slate-600 mr-1">Color:</span>
                            {TEAM_COLOR_PALETTE.slice(0, 6).map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => setTeamColorInput(c)}
                                className={`w-6 h-6 rounded-md transition-transform cursor-pointer ${
                                  teamColorInput === c
                                    ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: c }}
                                aria-label={`Select color ${c}`}
                              />
                            ))}
                          </div>
                          <span className="text-xs text-slate-500 font-mono tabular-nums">
                            Starting purse: {formatMoney(roomInfo.defaultTeamBudget, roomInfo.currency)}
                          </span>
                        </div>
                      </>
                    )}

                    {!canSelfRegister && unclaimedTeams.length > 0 && (
                      <p className="text-xs text-slate-600">
                        {roomInfo.isFull
                          ? 'Team limit reached. Pick one of the available unclaimed teams below.'
                          : 'Self-registration is turned off by the host. Pick an available team below.'}
                      </p>
                    )}

                    <label className="block">
                      <span className="text-xs font-medium text-slate-600 block mb-1.5">
                        Your Name (optional)
                      </span>
                      <input
                        type="text"
                        value={ownerNameInput}
                        onChange={(e) => setOwnerNameInput(e.target.value)}
                        placeholder="e.g. Jordan"
                        className="w-full h-10 px-3.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                      />
                    </label>

                    {joinError && <p className="text-xs text-red-600">{joinError}</p>}

                    <button
                      type="submit"
                      disabled={joining || (!selectedTeamId && !teamNameInput.trim())}
                      className="w-full h-11 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                    >
                      {joining
                        ? 'Joining...'
                        : selectedTeamId
                          ? 'Claim Selected Team'
                          : 'Join Bidding Floor'}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </form>
                )}

                {roomInfo.teams.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-500">
                      Teams in This Room ({roomInfo.teams.length}/{roomInfo.maxTeams})
                    </div>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                      {roomInfo.teams.map((t) => {
                        const selected = selectedTeamId === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={t.claimed}
                            onClick={() => {
                              if (t.claimed) return;
                              setSelectedTeamId(t.id);
                              setTeamNameInput(t.name);
                              setJoinError('');
                            }}
                            className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                              t.claimed
                                ? 'bg-slate-50/70 cursor-not-allowed opacity-75'
                                : selected
                                  ? 'bg-emerald-50 cursor-pointer'
                                  : 'bg-white hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-8 h-8 rounded-md text-white font-display font-bold text-xs flex items-center justify-center shrink-0"
                                style={{ backgroundColor: t.color }}
                              >
                                {t.code.slice(0, 3)}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900 truncate">
                                  {t.name}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {formatMoney(t.remainingBudget, roomInfo.currency)} purse
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-xs font-medium shrink-0 ${
                                t.claimed ? 'text-slate-500' : 'text-emerald-700'
                              }`}
                            >
                              {t.claimed ? 'In use' : selected ? 'Selected' : 'Claim'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    );
  }

  // --- TEAM OWNER BIDDING INTERFACE (No Spin Wheel here — Auctioneer Only) ---
  const myTeam = snapshot.teams.find((t) => t.id === myTeamId);
  const currentPlayer = snapshot.players.find((p) => p.id === snapshot.currentPlayerId) ?? null;
  const leadingTeam = snapshot.teams.find((t) => t.id === snapshot.leadingTeamId) ?? null;
  const mySquad = snapshot.players
    .filter((p) => p.soldToTeamId === myTeamId)
    .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
  const availableCount = snapshot.players.filter((p) => p.status === 'available').length;

  const isLeading = snapshot.leadingTeamId === myTeamId;
  const isFull =
    snapshot.settings.maxSquadSize > 0 && mySquad.length >= snapshot.settings.maxSquadSize;
  const nextBidAmount =
    currentPlayer === null
      ? 0
      : snapshot.leadingTeamId === null
        ? currentPlayer.basePrice
        : snapshot.currentBid + snapshot.settings.bidIncrement;
  const canAfford = (myTeam?.remainingBudget ?? 0) >= nextBidAmount;
  const canBidNow =
    snapshot.phase === 'bidding' && !isLeading && !isFull && canAfford && !bidSubmitting;

  const handleCustomBid = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(customBidAmount);
    if (!Number.isFinite(amt) || amt < nextBidAmount) {
      setBidError(`Enter at least ${formatMoney(nextBidAmount, snapshot.settings.currency)}.`);
      return;
    }
    if (amt > (myTeam?.remainingBudget ?? 0)) {
      setBidError('Amount exceeds your remaining purse.');
      return;
    }
    setCustomBidAmount('');
    sendBid(amt);
  };

  return (
    <div className="min-h-screen bg-[#D9D7D4] flex flex-col">
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {myTeam && (
            <span
              className="w-9 h-9 rounded-lg text-white font-display font-bold text-sm flex items-center justify-center shrink-0"
              style={{ backgroundColor: myTeam.color }}
            >
              {myTeam.code.slice(0, 3)}
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate leading-tight">
              {myTeam?.name ?? 'Team Owner'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
              Room {snapshot.roomCode} · {wsConnected ? 'Synced' : 'Reconnecting'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <div className="text-[10px] text-slate-500 leading-none">Your Purse</div>
            <div className="font-mono font-semibold text-sm sm:text-base text-slate-900 tabular-nums mt-0.5">
              {formatMoney(myTeam?.remainingBudget ?? 0, snapshot.settings.currency)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
          </button>
          <button
            type="button"
            onClick={handleLeave}
            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-red-700 hover:border-red-300 transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      <div className="bg-white border-b border-slate-200 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto flex items-center gap-6 h-11">
          {(
            [
              { id: 'floor', label: 'Bidding Floor' },
              { id: 'squad', label: `My Squad (${mySquad.length})` },
              { id: 'teams', label: `All Teams (${snapshot.teams.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOwnerTab(tab.id)}
              className={`h-full text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                ownerTab === tab.id
                  ? 'border-emerald-700 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {ownerTab === 'floor' && (
          <>
            {(snapshot.phase === 'wheel' || snapshot.phase === 'spinning') && (
              <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center space-y-4">
                <p className="text-xs font-medium text-slate-500">
                  {snapshot.settings.title} · {availableCount} players left
                </p>
                <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900">
                  {snapshot.phase === 'spinning'
                    ? 'Drawing Next Player...'
                    : 'Waiting for Next Player'}
                </h1>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  {snapshot.phase === 'spinning'
                    ? 'The auctioneer is drawing the next player right now. Get ready to bid.'
                    : 'As soon as the auctioneer draws the next player and opens bidding, your bid button will appear here.'}
                </p>
              </div>
            )}

            {snapshot.phase === 'complete' && (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <p className="text-xs font-semibold text-emerald-700">Auction Complete</p>
                <h1 className="font-display font-bold text-4xl text-slate-900">
                  All Players Auctioned
                </h1>
                <p className="text-sm text-slate-600">
                  You won {mySquad.length} {mySquad.length === 1 ? 'player' : 'players'} with{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatMoney(myTeam?.remainingBudget ?? 0, snapshot.settings.currency)}
                  </span>{' '}
                  remaining.
                </p>
              </div>
            )}

            {currentPlayer &&
              (snapshot.phase === 'spotlight' ||
                snapshot.phase === 'bidding' ||
                snapshot.phase === 'sold' ||
                snapshot.phase === 'unsold') && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-5">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 font-medium mb-1">
                        Lot {String(snapshot.lotCounter).padStart(2, '0')} · {currentPlayer.role} · Base{' '}
                        {formatMoney(currentPlayer.basePrice, snapshot.settings.currency)}
                      </p>
                      <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900 leading-none break-words">
                        {currentPlayer.name}
                      </h1>
                    </div>

                    {snapshot.phase === 'sold' && leadingTeam && (
                      <div
                        className={`animate-gavel-stamp shrink-0 self-start rounded-lg px-4 py-2 border-2 text-center ${
                          isLeading
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                            : 'border-slate-400 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-display font-bold text-2xl leading-none">
                          {isLeading ? 'YOU WON' : 'SOLD'}
                        </div>
                        <div className="text-xs font-semibold mt-0.5">{leadingTeam.name}</div>
                      </div>
                    )}
                    {snapshot.phase === 'unsold' && (
                      <div className="animate-gavel-stamp shrink-0 self-start rounded-lg px-4 py-2 border-2 border-amber-700 bg-amber-50 text-amber-800 text-center">
                        <div className="font-display font-bold text-2xl leading-none">UNSOLD</div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                    <div className="sm:col-span-7 space-y-5 text-center sm:text-left">
                      <div>
                        <div className="text-xs text-slate-500 font-medium">
                          {leadingTeam
                            ? snapshot.phase === 'sold'
                              ? 'Final Price'
                              : 'Highest Bid'
                            : 'Starting Base Price'}
                        </div>
                        <div className="font-mono font-semibold text-4xl sm:text-5xl text-slate-900 tabular-nums mt-1">
                          {formatMoney(
                            leadingTeam ? snapshot.currentBid : currentPlayer.basePrice,
                            snapshot.settings.currency,
                          )}
                        </div>
                      </div>

                      <div className="text-sm">
                        {leadingTeam ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-xs shrink-0"
                              style={{ backgroundColor: leadingTeam.color }}
                            />
                            <span className={isLeading ? 'font-bold text-emerald-700' : 'font-semibold text-slate-800'}>
                              {isLeading ? 'Your team holds the highest bid' : `${leadingTeam.name} is leading`}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            No bids placed yet. Place the opening bid below.
                          </span>
                        )}
                      </div>

                      {snapshot.phase === 'spotlight' && (
                        <div className="py-3 px-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">
                          Waiting for the auctioneer to open bidding...
                        </div>
                      )}

                      {snapshot.phase === 'bidding' && (
                        <div className="space-y-3">
                          <button
                            type="button"
                            disabled={!canBidNow}
                            onClick={() => sendBid(nextBidAmount)}
                            className={`w-full h-14 rounded-xl text-base sm:text-lg font-bold transition-all flex items-center justify-center gap-2.5 tabular-nums ${
                              isLeading
                                ? 'bg-emerald-50 border-2 border-emerald-700 text-emerald-800 cursor-default'
                                : canBidNow
                                  ? 'bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] text-white cursor-pointer shadow-sm'
                                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            <Gavel className="w-5 h-5" />
                            {isLeading
                              ? 'You Are Leading'
                              : isFull
                                ? 'Squad Full'
                                : !canAfford
                                  ? 'Not Enough Purse'
                                  : `Place Bid · ${formatMoney(nextBidAmount, snapshot.settings.currency)}`}
                          </button>

                          {!isLeading && !isFull && canAfford && (
                            <form onSubmit={handleCustomBid} className="flex items-center gap-2">
                              <input
                                type="number"
                                min={nextBidAmount}
                                max={myTeam?.remainingBudget ?? 0}
                                value={customBidAmount}
                                onChange={(e) => {
                                  setCustomBidAmount(e.target.value);
                                  setBidError('');
                                }}
                                placeholder={`Custom bid (>= ${nextBidAmount})`}
                                className="flex-1 h-10 px-3 text-sm font-mono tabular-nums rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                              />
                              <button
                                type="submit"
                                disabled={bidSubmitting || !customBidAmount}
                                className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Jump Bid
                              </button>
                            </form>
                          )}

                          {bidError && <p className="text-xs text-red-600">{bidError}</p>}
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-5 flex justify-center sm:border-l sm:border-slate-100 sm:pl-4">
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
                    <div className="border-t border-slate-100 pt-4">
                      <div className="text-xs font-semibold text-slate-500 mb-2">
                        Recent Bids ({snapshot.bidHistory.length})
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-sm">
                        {snapshot.bidHistory.slice(0, 8).map((entry, idx) => (
                          <div key={entry.id} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: entry.teamColor }}
                              />
                              <span className={`truncate ${entry.teamId === myTeamId ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
                                {entry.teamId === myTeamId ? `${entry.teamName} (You)` : entry.teamName}
                              </span>
                              {idx === 0 && (
                                <span className="text-[11px] text-emerald-700 font-medium shrink-0">
                                  Leading
                                </span>
                              )}
                            </span>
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
          </>
        )}

        {ownerTab === 'squad' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                {myTeam?.name} Squad
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {mySquad.length} won · {formatMoney(myTeam?.remainingBudget ?? 0, snapshot.settings.currency)} left
              </span>
            </div>

            {mySquad.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                You have not won any players yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-sm">
                {mySquad.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-baseline justify-between gap-3">
                    <div>
                      <span className="font-semibold text-slate-900">{p.name}</span>
                      <span className="text-xs text-slate-500 ml-2">{p.role}</span>
                    </div>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {formatMoney(p.soldPrice ?? 0, snapshot.settings.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {ownerTab === 'teams' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
              All Participating Teams
            </h2>
            <div className="divide-y divide-slate-100">
              {snapshot.teams.map((t) => {
                const count = snapshot.players.filter((p) => p.soldToTeamId === t.id).length;
                return (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-8 h-8 rounded-md text-white font-display font-bold text-xs flex items-center justify-center shrink-0"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.code.slice(0, 3)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {t.name} {t.id === myTeamId ? '(You)' : ''}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {count} {count === 1 ? 'player' : 'players'} won
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-sm text-slate-900 tabular-nums shrink-0">
                      {formatMoney(t.remainingBudget, snapshot.settings.currency)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
