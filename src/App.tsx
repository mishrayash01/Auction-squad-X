import { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import {
  ActiveTab,
  AuctionSettings,
  AuctionState,
  BidEntry,
  Player,
  RoomSnapshot,
  Team,
  TeamPresence,
} from './types';
import { createStarterState } from './data/starterPreset';
import { auctionAudio } from './utils/audio';
import { HeroLandingPage } from './components/HeroLandingPage';
import { AuctioneerLoginPage } from './components/AuctioneerLoginPage';
import { SetupView } from './components/SetupView';
import { LiveAuctionView } from './components/LiveAuctionView';
import { TeamsView } from './components/TeamsView';
import { ResultsView } from './components/ResultsView';
import { HistoryView } from './components/HistoryView';
import { TeamOwnerView } from './components/TeamOwnerView';
import { SpectatorView } from './components/SpectatorView';
import { RoomShareModal } from './components/RoomShareModal';
import { SavedAuctionsModal } from './components/SavedAuctionsModal';
import { useAuth } from './contexts/FirebaseContext';
import { isQuotaExceededError } from './firebase';
import {
  createOrSaveFullAuction,
  listUserAuctions,
  loadAuctionFromCloud,
  recordLotOutcomeToCloud,
} from './services/auctionCloudService';
import {
  computeAnchoredProgress,
  computeDiscreteStep,
  computeSpectatorSyncSignature,
  createLiveRoom,
  createOrUpdateCountdownAnchor,
  runHostRoomAction,
  subscribeHostRoom,
  syncSpectatorFeed,
  type MonotonicCountdownAnchor,
} from './services/liveRoomService';

const LEGACY_STORAGE_KEY = 'draftblock_auction_v1';
const USER_STORAGE_PREFIX = 'draftblock_auction_v2_';
const ACTIVE_AUC_PREFIX = 'draftblock_active_auc_';

interface StoredUserWorkspace {
  state: AuctionState;
  activeAuctionId: string | null;
  updatedAtMs: number;
  isDirty: boolean;
}

interface ViewerRouteState {
  mode: 'hero' | 'login' | 'host' | 'owner' | 'spectator';
  roomCode: string;
}

const ROUTE_MODE_STORAGE_KEY = 'squadx_route_mode';

function saveRouteMode(mode: ViewerRouteState['mode']): void {
  if (typeof window === 'undefined') return;
  try {
    if (mode === 'host') {
      window.sessionStorage.setItem(ROUTE_MODE_STORAGE_KEY, 'host');
    } else {
      window.sessionStorage.removeItem(ROUTE_MODE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

function getInitialViewerRoute(): ViewerRouteState {
  if (typeof window === 'undefined') return { mode: 'hero', roomCode: '' };
  const params = new URLSearchParams(window.location.search);
  const role = (params.get('role') || '').toLowerCase();
  const room = (params.get('room') || '').trim().toUpperCase();
  if (role === 'owner' && room) {
    return { mode: 'owner', roomCode: room };
  }
  if (role === 'spectator' && room) {
    return { mode: 'spectator', roomCode: room };
  }
  if (role === 'host') {
    return { mode: 'host', roomCode: '' };
  }
  try {
    if (window.sessionStorage.getItem(ROUTE_MODE_STORAGE_KEY) === 'host') {
      return { mode: 'host', roomCode: '' };
    }
  } catch {
    // Ignore storage error
  }
  return { mode: 'hero', roomCode: '' };
}

function sanitizeLoadedState(parsed: AuctionState | null | undefined): AuctionState {
  if (!parsed || !parsed.settings || !Array.isArray(parsed.players) || !Array.isArray(parsed.teams)) {
    return createStarterState();
  }
  let safePhase = parsed.phase === 'spinning' ? 'wheel' : parsed.phase;
  const hasCurrent =
    typeof parsed.currentPlayerId === 'string' &&
    parsed.players.some((p) => p.id === parsed.currentPlayerId);
  if (
    (safePhase === 'spotlight' ||
      safePhase === 'bidding' ||
      safePhase === 'sold' ||
      safePhase === 'unsold') &&
    !hasCurrent
  ) {
    safePhase = parsed.players.some((p) => p.status === 'available') ? 'wheel' : 'complete';
  }
  return {
    ...parsed,
    settings: {
      ...parsed.settings,
      maxTeams: typeof parsed.settings.maxTeams === 'number' ? parsed.settings.maxTeams : 8,
      defaultTeamBudget:
        typeof parsed.settings.defaultTeamBudget === 'number'
          ? parsed.settings.defaultTeamBudget
          : 5000,
      allowOwnerSelfRegister: parsed.settings.allowOwnerSelfRegister !== false,
    },
    phase: safePhase,
  };
}

function readUserWorkspace(uid: string): StoredUserWorkspace | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${USER_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredUserWorkspace>;
    if (!parsed || !parsed.state) return null;
    return {
      state: sanitizeLoadedState(parsed.state),
      activeAuctionId: typeof parsed.activeAuctionId === 'string' ? parsed.activeAuctionId : null,
      updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
      isDirty: Boolean(parsed.isDirty),
    };
  } catch {
    return null;
  }
}

function writeUserWorkspace(uid: string, workspace: StoredUserWorkspace): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${USER_STORAGE_PREFIX}${uid}`, JSON.stringify(workspace));
    if (workspace.activeAuctionId) {
      window.localStorage.setItem(`${ACTIVE_AUC_PREFIX}${uid}`, workspace.activeAuctionId);
    } else {
      window.localStorage.removeItem(`${ACTIVE_AUC_PREFIX}${uid}`);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function computeWorkspaceSignature(s: AuctionState): string {
  return JSON.stringify({
    settings: s.settings,
    players: s.players,
    teams: s.teams,
    lotCounter: s.lotCounter,
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}

export default function App() {
  const [viewerRoute, setViewerRoute] = useState<ViewerRouteState>(getInitialViewerRoute);

  const [state, setState] = useState<AuctionState>(() => createStarterState());
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [countProgress, setCountProgress] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [resetPulseKey, setResetPulseKey] = useState<number>(0);
  const [spinTrigger, setSpinTrigger] = useState<number>(0);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // Live Multi-Device Room state (synced directly via Firebase Firestore)
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [spectatorCode, setSpectatorCode] = useState<string | null>(null);
  const [roomCountStartedAtMs, setRoomCountStartedAtMs] = useState<number | null>(null);
  const [roomCountPausedProgress, setRoomCountPausedProgress] = useState<number>(0);
  const [presence, setPresence] = useState<TeamPresence[]>([]);
  const [spectatorCount, setSpectatorCount] = useState<number>(0);
  const [roomModalOpen, setRoomModalOpen] = useState<boolean>(false);
  const [joinModalOpen, setJoinModalOpen] = useState<boolean>(false);
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [joinRoleChoice, setJoinRoleChoice] = useState<'owner' | 'spectator'>('owner');
  const [joinCodeError, setJoinCodeError] = useState<string>('');
  const [creatingRoom, setCreatingRoom] = useState<boolean>(false);
  const [createRoomError, setCreateRoomError] = useState<string>('');
  const [spectatorLinkCopied, setSpectatorLinkCopied] = useState<boolean>(false);
  const { user, authReady, signOutUser } = useAuth();
  const [roomNotice, setRoomNotice] = useState<string>('');
  const [activeAuctionId, setActiveAuctionId] = useState<string | null>(null);
  const [hydratingWorkspace, setHydratingWorkspace] = useState<boolean>(false);
  const [syncingHistory, setSyncingHistory] = useState<boolean>(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState<number>(0);
  const [cloudModalOpen, setCloudModalOpen] = useState<boolean>(false);
  const [savingCloud, setSavingCloud] = useState<boolean>(false);
  const [signingOut, setSigningOut] = useState<boolean>(false);

  const stateRef = useRef<AuctionState>(state);
  const activeAuctionIdRef = useRef<string | null>(activeAuctionId);
  const hydratedUidRef = useRef<string | null>(null);
  const lastSavedSigRef = useRef<string>('');
  const isDirtyRef = useRef<boolean>(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSaveRef = useRef<Promise<string | null> | null>(null);
  const lastSyncedLotKeyRef = useRef<string>('');
  const lastSpectatorSigRef = useRef<string>('');
  const roomFinalizedKeyRef = useRef<string>('');
  const countRef = useRef<number>(0);
  const lastAudioStepRef = useRef<number>(0);
  const lastFrameRef = useRef<number | null>(null);
  const finalizedRef = useRef<boolean>(false);
  const lastServerResetRef = useRef<number>(0);
  const lastServerPhaseRef = useRef<string>('');
  const spectatorCodeRef = useRef<string | null>(spectatorCode);
  const hostSpinLockRef = useRef<boolean>(false);
  const pendingSpinRevealRef = useRef<{ playerId: string; untilMs: number } | null>(null);
  const hostCountdownAnchorRef = useRef<MonotonicCountdownAnchor | null>(null);
  const hostFirstSnapshotRef = useRef<boolean>(true);
  const keyHandlersRef = useRef<{
    startBidding: () => void;
    togglePause: () => void;
    returnToWheel: () => void;
    placeBid: (teamId: string, amount: number) => void;
  }>({
    startBidding: () => {},
    togglePause: () => {},
    returnToWheel: () => {},
    placeBid: () => {},
  });

  useEffect(() => {
    activeAuctionIdRef.current = activeAuctionId;
  }, [activeAuctionId]);

  useEffect(() => {
    spectatorCodeRef.current = spectatorCode;
  }, [spectatorCode]);

  // Remove legacy global un-scoped storage key so one user's data can never leak to another user
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }, []);

  // Keep host console gated behind Auctioneer Login; preserve host route across reloads
  useEffect(() => {
    saveRouteMode(viewerRoute.mode);
    if (!authReady) return;
    if (viewerRoute.mode === 'login' && user) {
      setViewerRoute({ mode: 'host', roomCode: '' });
    } else if (viewerRoute.mode === 'host' && !user) {
      saveRouteMode('hero');
      setViewerRoute({ mode: 'hero', roomCode: '' });
    }
  }, [authReady, user, viewerRoute.mode]);

  const flushCloudSave = useCallback(
    async (force = false, roomCodeOverride?: string | null): Promise<string | null> => {
      if (!user) return null;
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (!force && !isDirtyRef.current) {
        return activeAuctionIdRef.current;
      }
      if (inFlightSaveRef.current) {
        return inFlightSaveRef.current;
      }
      const uid = user.uid;
      const snapshotState = stateRef.current;
      const sig = computeWorkspaceSignature(snapshotState);
      const targetId = activeAuctionIdRef.current;
      const effectiveRoomCode = roomCodeOverride !== undefined ? roomCodeOverride : roomCode;

      const task = (async () => {
        try {
          const savedId = await createOrSaveFullAuction(uid, targetId, snapshotState, effectiveRoomCode);
          if (hydratedUidRef.current !== uid) return null;
          activeAuctionIdRef.current = savedId;
          setActiveAuctionId(savedId);
          lastSavedSigRef.current = sig;
          isDirtyRef.current = false;
          writeUserWorkspace(uid, {
            state: snapshotState,
            activeAuctionId: savedId,
            updatedAtMs: Date.now(),
            isDirty: false,
          });
          return savedId;
        } catch (err) {
          if (isQuotaExceededError(err)) {
            setRoomNotice('Daily free-tier Firestore quota exceeded. Changes stay saved on this device until midnight Pacific.');
          } else {
            console.error('Auto-save to Firestore failed:', err);
          }
          return null;
        } finally {
          inFlightSaveRef.current = null;
        }
      })();

      inFlightSaveRef.current = task;
      return task;
    },
    [user, roomCode],
  );

  // Strictly isolate and hydrate each auctioneer's own workspace when user changes
  useEffect(() => {
    if (!authReady) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    if (!user) {
      // Signed out: wipe any previous user's in-memory state immediately
      hydratedUidRef.current = null;
      lastSavedSigRef.current = '';
      isDirtyRef.current = false;
      lastSyncedLotKeyRef.current = '';
      activeAuctionIdRef.current = null;
      setActiveAuctionId(null);
      setRoomCode(null);
      setSpectatorCode(null);
      setRoomCountStartedAtMs(null);
      setRoomCountPausedProgress(0);
      setPresence([]);
      setSpectatorCount(0);
      setRoomNotice('');
      setHydratingWorkspace(false);
      setState(createStarterState());
      setActiveTab('live');
      return;
    }

    const uid = user.uid;
    if (hydratedUidRef.current === uid) return;

    let cancelled = false;
    // Immediately reset in-memory state to prevent flashing a prior user's data
    const localWorkspace = readUserWorkspace(uid);
    const starter = createStarterState();
    const initialDisplayState = localWorkspace ? localWorkspace.state : starter;

    hydratedUidRef.current = null;
    lastSyncedLotKeyRef.current = '';
    setRoomCode(null);
    setSpectatorCode(null);
    setRoomCountStartedAtMs(null);
    setRoomCountPausedProgress(0);
    setPresence([]);
    setSpectatorCount(0);
    setRoomNotice('');
    setActiveTab('live');
    setHydratingWorkspace(true);
    setState(initialDisplayState);
    setActiveAuctionId(localWorkspace?.activeAuctionId ?? null);
    activeAuctionIdRef.current = localWorkspace?.activeAuctionId ?? null;
    lastSavedSigRef.current = computeWorkspaceSignature(initialDisplayState);
    isDirtyRef.current = Boolean(localWorkspace?.isDirty);

    void (async () => {
      try {
        const page = await listUserAuctions(uid, 1, null);
        if (cancelled) return;
        const latest = page.items[0] ?? null;

        if (!latest) {
          // Brand-new user (or no saved cloud auctions yet)
          if (localWorkspace) {
            // Keep their UID-scoped local work
            setState(localWorkspace.state);
            setActiveAuctionId(localWorkspace.activeAuctionId);
            activeAuctionIdRef.current = localWorkspace.activeAuctionId;
            lastSavedSigRef.current = computeWorkspaceSignature(localWorkspace.state);
            isDirtyRef.current = localWorkspace.isDirty;
          } else {
            // Fresh generic sample data — zero leakage from other users
            setState(starter);
            setActiveAuctionId(null);
            activeAuctionIdRef.current = null;
            lastSavedSigRef.current = computeWorkspaceSignature(starter);
            isDirtyRef.current = false;
          }
        } else {
          const shouldLoadCloud =
            !localWorkspace ||
            (!localWorkspace.isDirty && latest.updatedAtMs >= localWorkspace.updatedAtMs) ||
            (localWorkspace.activeAuctionId !== latest.id && !localWorkspace.isDirty);

          if (shouldLoadCloud) {
            const loaded = await loadAuctionFromCloud(uid, latest.id);
            if (cancelled) return;
            const restored = sanitizeLoadedState(loaded.state);
            setState(restored);
            setActiveAuctionId(latest.id);
            activeAuctionIdRef.current = latest.id;
            lastSavedSigRef.current = computeWorkspaceSignature(restored);
            isDirtyRef.current = false;
            writeUserWorkspace(uid, {
              state: restored,
              activeAuctionId: latest.id,
              updatedAtMs: latest.updatedAtMs || Date.now(),
              isDirty: false,
            });
          } else if (localWorkspace) {
            // Same device has newer unsaved local edits — preserve them and sync to cloud
            setState(localWorkspace.state);
            setActiveAuctionId(localWorkspace.activeAuctionId ?? latest.id);
            activeAuctionIdRef.current = localWorkspace.activeAuctionId ?? latest.id;
            lastSavedSigRef.current = computeWorkspaceSignature(localWorkspace.state);
            isDirtyRef.current = localWorkspace.isDirty;
          }
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Could not hydrate user auction workspace:', err);
        if (!localWorkspace) {
          setState(starter);
          setActiveAuctionId(null);
          activeAuctionIdRef.current = null;
          lastSavedSigRef.current = computeWorkspaceSignature(starter);
          isDirtyRef.current = false;
        }
      } finally {
        if (!cancelled) {
          hydratedUidRef.current = uid;
          setHydratingWorkspace(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Keep stateRef synced, persist strictly per UID in localStorage, and debounce cloud autosaves
  useEffect(() => {
    stateRef.current = state;
    auctionAudio.setEnabled(state.settings.soundEnabled);

    if (!user || hydratedUidRef.current !== user.uid) return;
    if (viewerRoute.mode !== 'host') return;
    if (state.phase === 'spinning') return;

    const sig = computeWorkspaceSignature(state);
    if (sig === lastSavedSigRef.current) return;

    isDirtyRef.current = true;
    writeUserWorkspace(user.uid, {
      state,
      activeAuctionId: activeAuctionIdRef.current,
      updatedAtMs: Date.now(),
      isDirty: true,
    });

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      void flushCloudSave();
    }, 2500);
  }, [state, user, viewerRoute.mode, flushCloudSave]);

  const sendHostAction = useCallback(
    (action: string, payload: Record<string, unknown> = {}): boolean => {
      if (!roomCode || !user) return false;
      void runHostRoomAction(
        user.uid,
        roomCode,
        action,
        payload,
        spectatorCodeRef.current,
      ).catch((err) => {
        if (isQuotaExceededError(err)) {
          setRoomNotice(
            'Daily free-tier Firestore quota exceeded. Quota resets at midnight Pacific.',
          );
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (/not found|no longer exists/i.test(msg)) {
          setRoomCode(null);
          setSpectatorCode(null);
          setRoomCountStartedAtMs(null);
          setRoomCountPausedProgress(0);
          setPresence([]);
          setSpectatorCount(0);
          setRoomNotice('Your live room is no longer available. Click Create Room to start a new one.');
        } else if (msg) {
          setRoomNotice(msg);
        }
      });
      return true;
    },
    [roomCode, user],
  );

  // Subscribe Auctioneer to single-document live Firestore room updates (never tears down on spectatorCode update)
  useEffect(() => {
    if (!roomCode || !user || viewerRoute.mode !== 'host') return;
    const hostUid = user.uid;
    hostFirstSnapshotRef.current = true;

    const unsubscribe = subscribeHostRoom(
      roomCode,
      (snap) => {
        const isInitial = hostFirstSnapshotRef.current;
        hostFirstSnapshotRef.current = false;

        if (snap.spectatorCode && snap.spectatorCode !== spectatorCodeRef.current) {
          spectatorCodeRef.current = snap.spectatorCode;
          setSpectatorCode(snap.spectatorCode);
        }

        // Ignore stale pre-reveal snapshots while host wheel is actively finishing
        const pendingReveal = pendingSpinRevealRef.current;
        if (hostSpinLockRef.current && snap.phase !== 'spinning') {
          setPresence(snap.presence || []);
          return;
        }
        if (pendingReveal) {
          if (snap.currentPlayerId === pendingReveal.playerId && (snap.phase === 'spotlight' || snap.phase === 'bidding')) {
            pendingSpinRevealRef.current = null;
          } else if (Date.now() < pendingReveal.untilMs && (snap.phase === 'wheel' || snap.phase === 'spinning')) {
            setPresence(snap.presence || []);
            return;
          } else {
            pendingSpinRevealRef.current = null;
          }
        }

        if (snap.resetPulseKey !== lastServerResetRef.current) {
          if (lastServerResetRef.current !== 0 && snap.phase === 'bidding' && snap.leadingTeamId) {
            auctionAudio.playBid();
          }
          lastServerResetRef.current = snap.resetPulseKey;
          lastAudioStepRef.current = 0;
          setResetPulseKey(snap.resetPulseKey);
        }
        if (snap.phase === 'sold' && lastServerPhaseRef.current !== 'sold') {
          auctionAudio.playSold();
        } else if (snap.phase === 'unsold' && lastServerPhaseRef.current !== 'unsold') {
          auctionAudio.playUnsold();
        }
        lastServerPhaseRef.current = snap.phase;

        const nextAnchor = createOrUpdateCountdownAnchor(
          hostCountdownAnchorRef.current,
          snap.phase,
          snap.isPaused,
          snap.resetPulseKey,
          snap.countStartedAtMs,
          snap.countPausedProgress,
          snap.settings.countStepSeconds,
          isInitial,
        );
        hostCountdownAnchorRef.current = nextAnchor;

        setState({
          settings: snap.settings,
          players: snap.players,
          teams: snap.teams,
          phase: snap.phase,
          currentPlayerId: snap.currentPlayerId,
          currentBid: snap.currentBid,
          leadingTeamId: snap.leadingTeamId,
          bidHistory: snap.bidHistory,
          lotCounter: snap.lotCounter,
        });
        setRoomCountStartedAtMs(snap.countStartedAtMs ?? null);
        setRoomCountPausedProgress(snap.countPausedProgress ?? 0);
        const liveProgress = computeAnchoredProgress(
          nextAnchor,
          snap.phase,
          snap.isPaused,
          snap.countPausedProgress,
          snap.settings.countStepSeconds,
        );
        setCountProgress(liveProgress);
        countRef.current = liveProgress;
        setIsPaused(snap.isPaused);
        setPresence(snap.presence || []);

        // Safety reconciliation mirror to public spectatorFeeds (zero ownerCode, zero owner emails/names)
        const activeSpecCode = snap.spectatorCode || spectatorCodeRef.current;
        if (activeSpecCode) {
          const sig = computeSpectatorSyncSignature(snap);
          if (sig !== lastSpectatorSigRef.current) {
            lastSpectatorSigRef.current = sig;
            void syncSpectatorFeed(hostUid, activeSpecCode, snap).catch((err) => {
              lastSpectatorSigRef.current = '';
              if (isQuotaExceededError(err)) {
                setRoomNotice(
                  'Daily free-tier Firestore quota exceeded. Spectator feed updates will resume after midnight Pacific.',
                );
              }
            });
          }
        }
      },
      (errText) => {
        if (/not found|no longer exists/i.test(errText)) {
          setRoomCode(null);
          setSpectatorCode(null);
          setRoomCountStartedAtMs(null);
          setRoomCountPausedProgress(0);
          setPresence([]);
          setSpectatorCount(0);
          setRoomNotice('Your live room is no longer available. Click Create Room to generate a new link.');
        } else {
          setRoomNotice(errText);
        }
      },
    );

    return () => {
      unsubscribe();
      hostCountdownAnchorRef.current = null;
    };
  }, [roomCode, user, viewerRoute.mode]);

  const handleCreateRoom = async (): Promise<string | null> => {
    if (!user) {
      setCreateRoomError('Sign in as an auctioneer to create a live room.');
      return null;
    }
    if (state.players.length < 2) {
      setCreateRoomError('Add at least 2 players before creating a live room.');
      return null;
    }
    setCreatingRoom(true);
    setCreateRoomError('');
    try {
      const { ownerCode, spectatorCode: specCode, snapshot } = await createLiveRoom(user.uid, state);
      lastSpectatorSigRef.current = computeSpectatorSyncSignature(snapshot);
      lastServerResetRef.current = snapshot.resetPulseKey;
      lastServerPhaseRef.current = snapshot.phase;
      roomFinalizedKeyRef.current = '';
      hostSpinLockRef.current = false;
      pendingSpinRevealRef.current = null;
      hostCountdownAnchorRef.current = null;
      spectatorCodeRef.current = specCode;
      setRoomCode(ownerCode);
      setSpectatorCode(specCode);
      setRoomCountStartedAtMs(snapshot.countStartedAtMs ?? null);
      setRoomCountPausedProgress(snapshot.countPausedProgress ?? 0);
      setPresence(snapshot.presence);
      setSpectatorCount(0);
      setRoomNotice('');
      void flushCloudSave(true, ownerCode);
      return ownerCode;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setCreateRoomError('Daily free-tier Firestore quota exceeded. Quota resets at midnight Pacific.');
      } else {
        setCreateRoomError(
          err instanceof Error ? err.message : 'Unable to create live room in Firestore.',
        );
      }
      return null;
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCopySpectatorLink = async () => {
    if (!spectatorCode) {
      const created = await handleCreateRoom();
      if (!created) {
        setRoomModalOpen(true);
        return;
      }
      setRoomModalOpen(true);
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(spectatorCode)}&role=spectator`;
    try {
      await navigator.clipboard.writeText(url);
      setSpectatorLinkCopied(true);
      setTimeout(() => setSpectatorLinkCopied(false), 2000);
    } catch {
      setRoomModalOpen(true);
    }
  };

  // --- OFFLINE SINGLE-DEVICE COUNTDOWN FALLBACK (when no live room is active) ---
  const finalizeLocalLot = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;

    const snap = stateRef.current;
    const player = snap.players.find((p) => p.id === snap.currentPlayerId);
    if (!player) return;

    if (snap.leadingTeamId) {
      auctionAudio.playSold();
      const winningTeamId = snap.leadingTeamId;
      const winningPrice = snap.currentBid;
      setState((prev) => ({
        ...prev,
        phase: 'sold',
        players: prev.players.map((p) =>
          p.id === player.id
            ? {
                ...p,
                status: 'sold',
                soldPrice: winningPrice,
                soldToTeamId: winningTeamId,
                lotNumber: prev.lotCounter,
              }
            : p,
        ),
        teams: prev.teams.map((t) =>
          t.id === winningTeamId
            ? { ...t, remainingBudget: Math.max(0, t.remainingBudget - winningPrice) }
            : t,
        ),
      }));
    } else {
      auctionAudio.playUnsold();
      setState((prev) => ({
        ...prev,
        phase: 'unsold',
        players: prev.players.map((p) =>
          p.id === player.id
            ? { ...p, status: 'unsold', lotNumber: prev.lotCounter }
            : p,
        ),
      }));
    }
  }, []);

  // Smooth local 60fps 1-2-3 countdown using monotonic anchor (immune to device clock skew).
  // The authenticated Auctioneer client finalizes the lot atomically when progress reaches 3.
  useEffect(() => {
    if (!roomCode || !user || viewerRoute.mode !== 'host') return;
    if (state.phase !== 'bidding' || isPaused || !roomCountStartedAtMs) {
      const clamped = computeAnchoredProgress(
        hostCountdownAnchorRef.current,
        state.phase,
        isPaused,
        roomCountPausedProgress,
        state.settings.countStepSeconds,
      );
      countRef.current = clamped;
      setCountProgress(clamped);
      return;
    }

    const lotFinalizeKey = `${roomCode}:${state.lotCounter}:${state.currentPlayerId}:${resetPulseKey}`;
    let rafId = 0;
    const tick = () => {
      const progress = computeAnchoredProgress(
        hostCountdownAnchorRef.current,
        stateRef.current.phase,
        false,
        roomCountPausedProgress,
        stateRef.current.settings.countStepSeconds,
      );
      countRef.current = progress;
      setCountProgress(progress);

      const discreteStep = computeDiscreteStep(progress);
      if (discreteStep > lastAudioStepRef.current && discreteStep <= 3) {
        lastAudioStepRef.current = discreteStep;
        auctionAudio.playCount(discreteStep as 1 | 2 | 3);
      }

      if (progress >= 3) {
        if (roomFinalizedKeyRef.current !== lotFinalizeKey) {
          roomFinalizedKeyRef.current = lotFinalizeKey;
          sendHostAction('lot:finalize');
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    roomCode,
    user,
    viewerRoute.mode,
    state.phase,
    state.lotCounter,
    state.currentPlayerId,
    state.settings.countStepSeconds,
    isPaused,
    roomCountStartedAtMs,
    roomCountPausedProgress,
    resetPulseKey,
    sendHostAction,
  ]);

  useEffect(() => {
    // Offline single-device countdown fallback (when no live room is active)
    if (roomCode || viewerRoute.mode !== 'host') return;
    if (state.phase !== 'bidding' || isPaused || activeTab !== 'live') {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const deltaSec = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;

      const stepDuration = Math.max(0.5, stateRef.current.settings.countStepSeconds);
      const nextProgress = Math.min(3, countRef.current + deltaSec / stepDuration);
      countRef.current = nextProgress;
      setCountProgress(nextProgress);

      const discreteStep =
        nextProgress >= 2.0 ? 3 : nextProgress >= 1.0 ? 2 : nextProgress > 0.04 ? 1 : 0;

      if (discreteStep > lastAudioStepRef.current && discreteStep <= 3) {
        lastAudioStepRef.current = discreteStep;
        auctionAudio.playCount(discreteStep as 1 | 2 | 3);
      }

      if (nextProgress >= 3) {
        finalizeLocalLot();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      lastFrameRef.current = null;
    };
  }, [roomCode, viewerRoute.mode, state.phase, isPaused, activeTab, finalizeLocalLot]);

  const resetLocalCounterToZero = useCallback(() => {
    countRef.current = 0;
    lastAudioStepRef.current = 0;
    lastFrameRef.current = null;
    finalizedRef.current = false;
    setCountProgress(0);
    setResetPulseKey((k) => k + 1);
  }, []);

  const syncSetupToRoom = useCallback(
    (next: AuctionState) => {
      if (roomCode && user) {
        sendHostAction('state:sync', {
          settings: next.settings,
          players: next.players,
          teams: next.teams,
        });
      }
    },
    [roomCode, user, sendHostAction],
  );

  // --- Setup Handlers ---
  const handleUpdateSettings = (patch: Partial<AuctionSettings>) => {
    setState((prev) => {
      const next = { ...prev, settings: { ...prev.settings, ...patch } };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleAddPlayer = (name: string, role: string, basePrice: number) => {
    setState((prev) => {
      const next: AuctionState = {
        ...prev,
        players: [...prev.players, { id: makeId('p'), name, role, basePrice, status: 'available' }],
        phase: prev.phase === 'complete' ? 'wheel' : prev.phase,
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleBulkAddPlayers = (entries: { name: string; role: string; basePrice: number }[]) => {
    setState((prev) => {
      const next: AuctionState = {
        ...prev,
        players: [
          ...prev.players,
          ...entries.map((entry) => ({
            id: makeId('p'),
            name: entry.name,
            role: entry.role,
            basePrice: entry.basePrice,
            status: 'available' as const,
          })),
        ],
        phase: prev.phase === 'complete' ? 'wheel' : prev.phase,
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleUpdatePlayer = (id: string, patch: Partial<Player>) => {
    setState((prev) => {
      const next = {
        ...prev,
        players: prev.players.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleRemovePlayer = (id: string) => {
    setState((prev) => {
      const next: AuctionState = {
        ...prev,
        players: prev.players.filter((p) => p.id !== id),
        currentPlayerId: prev.currentPlayerId === id ? null : prev.currentPlayerId,
        phase: prev.currentPlayerId === id ? 'wheel' : prev.phase,
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleAddTeam = (name: string, code: string, color: string, startingBudget: number) => {
    setState((prev) => {
      const next = {
        ...prev,
        teams: [
          ...prev.teams,
          { id: makeId('t'), name, code, color, startingBudget, remainingBudget: startingBudget },
        ],
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleUpdateTeam = (id: string, patch: Partial<Team>) => {
    setState((prev) => {
      const next = {
        ...prev,
        teams: prev.teams.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const handleRemoveTeam = (id: string) => {
    setState((prev) => {
      const next = {
        ...prev,
        teams: prev.teams.filter((t) => t.id !== id),
      };
      syncSetupToRoom(next);
      return next;
    });
  };

  const currentPlayer = state.players.find((p) => p.id === state.currentPlayerId) ?? null;
  const canStart = state.players.length >= 2;
  const hasLiveProgress =
    state.lotCounter > 0 || state.players.some((p) => p.status !== 'available');

  const handleStartAuction = () => {
    if (!canStart) return;
    setActiveTab('live');
    if (state.phase === 'complete' && state.players.some((p) => p.status === 'available')) {
      if (roomCode) {
        sendHostAction('wheel:return');
      } else {
        setState((prev) => ({ ...prev, phase: 'wheel' }));
      }
    }
  };

  const handleLoadPreset = () => {
    const apply = () => {
      const preset = createStarterState();
      resetLocalCounterToZero();
      setIsPaused(false);
      setState(preset);
      syncSetupToRoom(preset);
      setConfirmDialog(null);
    };
    if (hasLiveProgress) {
      setConfirmDialog({
        title: 'Load Sample Roster?',
        message: 'This will replace your current players, teams, and auction progress with the sample Cricket draft.',
        confirmLabel: 'Load Sample',
        destructive: true,
        onConfirm: apply,
      });
    } else {
      apply();
    }
  };

  const handleClearAll = () => {
    setConfirmDialog({
      title: 'Clear All Players & Teams?',
      message: 'This removes every player, team, and auction result so you can build a brand-new auction from scratch.',
      confirmLabel: 'Clear Everything',
      destructive: true,
      onConfirm: () => {
        resetLocalCounterToZero();
        setIsPaused(false);
        const cleared: AuctionState = {
          ...stateRef.current,
          players: [],
          teams: [],
          phase: 'wheel',
          currentPlayerId: null,
          currentBid: 0,
          leadingTeamId: null,
          bidHistory: [],
          lotCounter: 0,
        };
        setState(cleared);
        syncSetupToRoom(cleared);
        setConfirmDialog(null);
      },
    });
  };

  const handleResetProgress = () => {
    setConfirmDialog({
      title: 'Reset Auction Progress?',
      message: 'All sold and unsold results will be cleared and every team purse restored to its starting budget. Your players and teams stay intact.',
      confirmLabel: 'Reset Progress',
      destructive: true,
      onConfirm: () => {
        if (roomCode) {
          sendHostAction('auction:reset');
        } else {
          resetLocalCounterToZero();
          setIsPaused(false);
          setState((prev) => ({
            ...prev,
            players: prev.players.map((p) => ({
              id: p.id,
              name: p.name,
              role: p.role,
              basePrice: p.basePrice,
              status: 'available',
            })),
            teams: prev.teams.map((t) => ({ ...t, remainingBudget: t.startingBudget })),
            phase: 'wheel',
            currentPlayerId: null,
            currentBid: 0,
            leadingTeamId: null,
            bidHistory: [],
            lotCounter: 0,
          }));
        }
        setActiveTab('live');
        setConfirmDialog(null);
      },
    });
  };

  // --- Live Auction Handlers ---
  const handleSpinStart = (targetPlayerId?: string) => {
    hostSpinLockRef.current = true;
    pendingSpinRevealRef.current = null;
    resetLocalCounterToZero();
    setIsPaused(false);
    setState((prev) => ({ ...prev, phase: 'spinning' }));
    if (roomCode) {
      sendHostAction('spin:start', targetPlayerId ? { targetPlayerId } : {});
    }
  };

  const handleSpinEnd = (selectedPlayer: Player) => {
    hostSpinLockRef.current = false;
    pendingSpinRevealRef.current = { playerId: selectedPlayer.id, untilMs: Date.now() + 3000 };
    resetLocalCounterToZero();
    setIsPaused(false);
    setState((prev) => ({
      ...prev,
      phase: prev.settings.autoStartAfterSpin ? 'bidding' : 'spotlight',
      currentPlayerId: selectedPlayer.id,
      currentBid: selectedPlayer.basePrice,
      leadingTeamId: null,
      bidHistory: [],
      lotCounter: prev.lotCounter + 1,
    }));
    if (roomCode) {
      sendHostAction('spin:complete', { playerId: selectedPlayer.id, player: selectedPlayer });
    }
  };

  const handleStartBidding = () => {
    if (!currentPlayer) return;
    if (roomCode) {
      sendHostAction('bidding:start');
      return;
    }
    resetLocalCounterToZero();
    setIsPaused(false);
    setState((prev) => ({
      ...prev,
      phase: 'bidding',
      currentBid: currentPlayer.basePrice,
      leadingTeamId: null,
      bidHistory: [],
    }));
  };

  const handlePlaceBid = useCallback(
    (teamId: string, amount: number) => {
      if (roomCode) {
        sendHostAction('bidding:bid', { teamId, amount });
        return;
      }
      const snap = stateRef.current;
      if (snap.phase !== 'bidding') return;
      const player = snap.players.find((p) => p.id === snap.currentPlayerId);
      const team = snap.teams.find((t) => t.id === teamId);
      if (!player || !team) return;
      if (team.id === snap.leadingTeamId) return;

      const minAllowed =
        snap.leadingTeamId === null ? player.basePrice : snap.currentBid + snap.settings.bidIncrement;
      if (amount < minAllowed || amount > team.remainingBudget) return;

      const teamWonCount = snap.players.filter((p) => p.soldToTeamId === team.id).length;
      if (snap.settings.maxSquadSize > 0 && teamWonCount >= snap.settings.maxSquadSize) return;

      const prevCountSnapshot =
        countRef.current >= 2.0 ? 3 : countRef.current >= 1.0 ? 2 : countRef.current > 0.04 ? 1 : 0;

      auctionAudio.playBid();
      resetLocalCounterToZero();
      setIsPaused(false);

      const newEntry: BidEntry = {
        id: makeId('bid'),
        teamId: team.id,
        teamName: team.name,
        teamCode: team.code,
        teamColor: team.color,
        amount,
        timestamp: Date.now(),
        resetFromCount: prevCountSnapshot,
      };

      setState((prev) => ({
        ...prev,
        currentBid: amount,
        leadingTeamId: team.id,
        bidHistory: [newEntry, ...prev.bidHistory],
      }));
    },
    [roomCode, sendHostAction, resetLocalCounterToZero],
  );

  const handleUndoLastBid = () => {
    if (roomCode) {
      sendHostAction('bidding:undo');
      return;
    }
    setState((prev) => {
      if (prev.bidHistory.length === 0) return prev;
      const [, ...rest] = prev.bidHistory;
      const player = prev.players.find((p) => p.id === prev.currentPlayerId);
      const previousTop = rest[0];
      return {
        ...prev,
        bidHistory: rest,
        leadingTeamId: previousTop ? previousTop.teamId : null,
        currentBid: previousTop ? previousTop.amount : player?.basePrice ?? 0,
      };
    });
    resetLocalCounterToZero();
  };

  const handleTogglePause = () => {
    if (roomCode) {
      sendHostAction('bidding:pause', { paused: !isPaused, currentProgress: countRef.current });
      return;
    }
    setIsPaused((p) => !p);
  };

  const handleSellNow = () => {
    if (!state.leadingTeamId || state.phase !== 'bidding') return;
    if (roomCode) {
      sendHostAction('bidding:sell');
      return;
    }
    finalizeLocalLot();
  };

  const handleMarkUnsold = () => {
    if (state.phase !== 'bidding' || state.leadingTeamId !== null) return;
    if (roomCode) {
      sendHostAction('bidding:unsold');
      return;
    }
    finalizeLocalLot();
  };

  const handleReturnToWheel = () => {
    hostSpinLockRef.current = false;
    pendingSpinRevealRef.current = null;
    if (roomCode) {
      sendHostAction('wheel:return');
      return;
    }
    resetLocalCounterToZero();
    setIsPaused(false);
    setState((prev) => {
      const remaining = prev.players.filter((p) => p.status === 'available').length;
      const wasSpotlight = prev.phase === 'spotlight';
      return {
        ...prev,
        phase: remaining > 0 ? 'wheel' : 'complete',
        currentPlayerId: null,
        currentBid: 0,
        leadingTeamId: null,
        bidHistory: [],
        lotCounter: wasSpotlight ? Math.max(0, prev.lotCounter - 1) : prev.lotCounter,
      };
    });
  };

  const handleRequeueUnsold = () => {
    if (roomCode) {
      sendHostAction('unsold:requeue');
      setActiveTab('live');
      return;
    }
    resetLocalCounterToZero();
    setIsPaused(false);
    setState((prev) => ({
      ...prev,
      players: prev.players.map((p) =>
        p.status === 'unsold' ? { ...p, status: 'available' } : p,
      ),
      phase: 'wheel',
      currentPlayerId: null,
      currentBid: 0,
      leadingTeamId: null,
      bidHistory: [],
    }));
    setActiveTab('live');
  };

  const handleReleaseOwner = (teamId: string) => {
    if (roomCode) {
      sendHostAction('owner:release', { teamId });
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Lot',
      'Player',
      'Role',
      'Status',
      'Base Price',
      'Sold Price',
      'Currency',
      'Winning Team',
    ];
    const rows = state.players
      .filter((p) => p.status !== 'available')
      .sort((a, b) => (a.lotNumber ?? 999) - (b.lotNumber ?? 999))
      .map((p) => {
        const team = state.teams.find((t) => t.id === p.soldToTeamId);
        return [
          p.lotNumber ?? '',
          p.name,
          p.role,
          p.status.toUpperCase(),
          p.basePrice,
          p.status === 'sold' ? p.soldPrice ?? 0 : '',
          state.settings.currency.code,
          team?.name ?? '',
        ]
          .map(escapeCsvCell)
          .join(',');
      });

    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeTitle = (state.settings.title || 'sports-auction')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    link.download = `${safeTitle}-results.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // --- Firebase Cloud Persistence Handlers ---
  const handleSaveAuctionToCloud = async (asNew = false) => {
    if (!user) {
      setCloudModalOpen(true);
      return;
    }
    setSavingCloud(true);
    try {
      const targetId = asNew ? null : activeAuctionIdRef.current;
      const savedId = await createOrSaveFullAuction(user.uid, targetId, stateRef.current, roomCode);
      activeAuctionIdRef.current = savedId;
      setActiveAuctionId(savedId);
      lastSavedSigRef.current = computeWorkspaceSignature(stateRef.current);
      isDirtyRef.current = false;
      writeUserWorkspace(user.uid, {
        state: stateRef.current,
        activeAuctionId: savedId,
        updatedAtMs: Date.now(),
        isDirty: false,
      });
      setRoomNotice(asNew ? 'Saved a new copy to your cloud account.' : 'Auction synced to Firestore.');
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setRoomNotice('Daily free-tier Firestore quota exceeded. Quota resets at midnight Pacific.');
      }
      throw err;
    } finally {
      setSavingCloud(false);
    }
  };

  const handleLoadAuctionFromCloud = async (auctionId: string) => {
    if (!user) return;
    const loaded = await loadAuctionFromCloud(user.uid, auctionId);
    const restored = sanitizeLoadedState(loaded.state);
    resetLocalCounterToZero();
    setIsPaused(false);
    setState(restored);
    activeAuctionIdRef.current = auctionId;
    setActiveAuctionId(auctionId);
    lastSavedSigRef.current = computeWorkspaceSignature(restored);
    isDirtyRef.current = false;
    writeUserWorkspace(user.uid, {
      state: restored,
      activeAuctionId: auctionId,
      updatedAtMs: Date.now(),
      isDirty: false,
    });
    lastSyncedLotKeyRef.current = '';
    if (roomCode) {
      sendHostAction('state:sync', {
        settings: restored.settings,
        players: restored.players,
        teams: restored.teams,
      });
    }
    setActiveTab(restored.players.length >= 2 ? 'live' : 'setup');
    setRoomNotice(`Loaded "${restored.settings.title}" from your cloud account.`);
  };

  // Automatically commit completed lots (sold/unsold) to Firestore in one atomic batch.
  // If this auction has not been saved yet, perform a full save so History is never empty.
  useEffect(() => {
    if (viewerRoute.mode !== 'host' || !user || hydratedUidRef.current !== user.uid) return;
    if (state.phase !== 'sold' && state.phase !== 'unsold') return;
    if (!state.currentPlayerId) return;

    const currentAucId = activeAuctionIdRef.current;
    const lotKey = `${currentAucId ?? 'new'}:${state.lotCounter}:${state.currentPlayerId}:${state.phase}`;
    if (lastSyncedLotKeyRef.current === lotKey) return;
    lastSyncedLotKeyRef.current = lotKey;

    if (!currentAucId) {
      void flushCloudSave(true);
      return;
    }

    const player = state.players.find((p) => p.id === state.currentPlayerId);
    if (!player) return;
    const winningTeam =
      state.phase === 'sold' && state.leadingTeamId
        ? state.teams.find((t) => t.id === state.leadingTeamId) ?? null
        : null;
    const winningBidEntry =
      state.phase === 'sold' && state.bidHistory.length > 0 ? state.bidHistory[0] : null;

    void recordLotOutcomeToCloud(
      user.uid,
      currentAucId,
      state,
      roomCode,
      player,
      winningTeam,
      winningBidEntry,
    )
      .then(() => {
        lastSavedSigRef.current = computeWorkspaceSignature(state);
        isDirtyRef.current = false;
        writeUserWorkspace(user.uid, {
          state,
          activeAuctionId: currentAucId,
          updatedAtMs: Date.now(),
          isDirty: false,
        });
      })
      .catch((err) => {
        if (isQuotaExceededError(err)) {
          setRoomNotice('Daily free-tier Firestore quota exceeded. Changes stay saved locally until midnight Pacific.');
        } else {
          console.error('Could not sync lot outcome to Firestore:', err);
        }
      });
  }, [viewerRoute.mode, user, activeAuctionId, state, roomCode, flushCloudSave]);

  // Reset stuck 'spinning' phase if the auctioneer navigates away from Live Auction mid-spin
  useEffect(() => {
    if (viewerRoute.mode === 'host' && activeTab !== 'live' && state.phase === 'spinning') {
      handleReturnToWheel();
    }
  }, [viewerRoute.mode, activeTab, state.phase]);

  // Keep latest handlers in a ref so keyboard shortcuts never call stale closures
  keyHandlersRef.current = {
    startBidding: handleStartBidding,
    togglePause: handleTogglePause,
    returnToWheel: handleReturnToWheel,
    placeBid: handlePlaceBid,
  };

  // Global keyboard shortcuts on Live Auction tab (Auctioneer only)
  useEffect(() => {
    if (viewerRoute.mode !== 'host') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'live' || confirmDialog || roomModalOpen || joinModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        const snap = stateRef.current;
        if (snap.phase === 'wheel') {
          if (snap.teams.length >= 2) {
            setSpinTrigger((t) => t + 1);
          }
        } else if (snap.phase === 'spotlight') {
          keyHandlersRef.current.startBidding();
        } else if (snap.phase === 'bidding') {
          keyHandlersRef.current.togglePause();
        } else if (snap.phase === 'sold' || snap.phase === 'unsold') {
          keyHandlersRef.current.returnToWheel();
        }
        return;
      }

      if (e.key >= '1' && e.key <= '9') {
        const snap = stateRef.current;
        if (snap.phase !== 'bidding') return;
        const idx = Number(e.key) - 1;
        const team = snap.teams[idx];
        const player = snap.players.find((p) => p.id === snap.currentPlayerId);
        if (!team || !player) return;
        const nextAmt =
          snap.leadingTeamId === null ? player.basePrice : snap.currentBid + snap.settings.bidIncrement;
        keyHandlersRef.current.placeBid(team.id, nextAmt);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewerRoute.mode, activeTab, confirmDialog, roomModalOpen, joinModalOpen]);

  // --- PUBLIC HERO LANDING PAGE (First Page — No Login Required) ---
  if (viewerRoute.mode === 'hero') {
    return (
      <HeroLandingPage
        isAuthenticated={Boolean(user)}
        onCreateAsAuctioneer={() => {
          if (user) {
            setViewerRoute({ mode: 'host', roomCode: '' });
          } else {
            setViewerRoute({ mode: 'login', roomCode: '' });
          }
        }}
        onJoinRoom={(code, role) => {
          const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(code)}&role=${role}`;
          window.history.replaceState({}, '', nextUrl);
          setViewerRoute({ mode: role, roomCode: code });
        }}
      />
    );
  }

  // --- DEDICATED AUCTIONEER LOGIN PAGE (Firebase: Google / Email / Anonymous) ---
  if (viewerRoute.mode === 'login') {
    return (
      <AuctioneerLoginPage
        onSuccess={() => {
          setViewerRoute({ mode: 'host', roomCode: '' });
        }}
        onBackHome={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setViewerRoute({ mode: 'hero', roomCode: '' });
        }}
      />
    );
  }

  // --- DEDICATED SEPARATE TEAM OWNER INTERFACE (No Login Required) ---
  if (viewerRoute.mode === 'owner') {
    return (
      <TeamOwnerView
        roomCode={viewerRoute.roomCode}
        onSwitchToSpectator={() => {
          const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(viewerRoute.roomCode)}&role=spectator`;
          window.history.replaceState({}, '', nextUrl);
          setViewerRoute({ mode: 'spectator', roomCode: viewerRoute.roomCode });
        }}
        onExitToHost={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setViewerRoute({ mode: 'hero', roomCode: '' });
        }}
      />
    );
  }

  // --- DEDICATED READ-ONLY SPECTATOR INTERFACE (No Login Required) ---
  if (viewerRoute.mode === 'spectator') {
    return (
      <SpectatorView
        roomCode={viewerRoute.roomCode}
        onExitToHost={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setViewerRoute({ mode: 'hero', roomCode: '' });
        }}
      />
    );
  }

  // While restoring persisted host auth session on reload, avoid flashing Hero
  if (viewerRoute.mode === 'host' && !authReady) {
    return (
      <div className="min-h-screen bg-[#D9D7D4] flex items-center justify-center text-sm text-slate-600">
        Restoring your auction console...
      </div>
    );
  }

  const primaryActionLabel =
    activeTab === 'setup'
      ? 'Open Auction'
      : roomCode
        ? 'Room Link'
        : 'Create Room';

  const handlePrimaryAction = () => {
    if (activeTab === 'setup') {
      if (canStart) setActiveTab('live');
      return;
    }
    setCreateRoomError('');
    setRoomModalOpen(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#D9D7D4] text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setViewerRoute({ mode: 'hero', roomCode: '' })}
          className="font-display font-bold text-2xl tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Squad X
        </button>

        <nav className="flex items-center gap-4 sm:gap-7 h-full overflow-x-auto" aria-label="Primary">
          {(
            [
              { id: 'live', label: 'Live Auction' },
              { id: 'setup', label: 'Setup' },
              { id: 'teams', label: 'Teams' },
              { id: 'results', label: 'Results' },
              { id: 'history', label: 'History' },
            ] as { id: ActiveTab; label: string }[]
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'history' && user) {
                    if (isDirtyRef.current || inFlightSaveRef.current) {
                      setSyncingHistory(true);
                      void flushCloudSave(isDirtyRef.current).finally(() => {
                        setSyncingHistory(false);
                        setHistoryRefreshKey((k) => k + 1);
                      });
                    } else {
                      setHistoryRefreshKey((k) => k + 1);
                    }
                  }
                }}
                className={`h-full flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-emerald-700 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              try {
                if (user && (isDirtyRef.current || inFlightSaveRef.current)) {
                  await flushCloudSave(isDirtyRef.current);
                }
                await signOutUser();
                setViewerRoute({ mode: 'hero', roomCode: '' });
              } finally {
                setSigningOut(false);
              }
            }}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{signingOut ? 'Saving...' : 'Sign Out'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrimaryAction}
            disabled={activeTab === 'setup' && !canStart}
            className="hidden sm:inline-flex items-center h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {primaryActionLabel}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {roomNotice && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4 text-xs text-amber-900">
            <span>{roomNotice}</span>
            <button
              type="button"
              onClick={() => setRoomNotice('')}
              className="font-semibold hover:underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
        {hydratingWorkspace ? (
          <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-24 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">Loading your auction workspace...</p>
            <p className="text-xs text-slate-500">Restoring your saved players, teams, and history.</p>
          </div>
        ) : (
        <>
        {activeTab === 'setup' && (
          <SetupView
            settings={state.settings}
            players={state.players}
            teams={state.teams}
            canStart={canStart}
            hasLiveProgress={hasLiveProgress}
            onUpdateSettings={handleUpdateSettings}
            onAddPlayer={handleAddPlayer}
            onBulkAddPlayers={handleBulkAddPlayers}
            onUpdatePlayer={handleUpdatePlayer}
            onRemovePlayer={handleRemovePlayer}
            onAddTeam={handleAddTeam}
            onUpdateTeam={handleUpdateTeam}
            onRemoveTeam={handleRemoveTeam}
            onStartAuction={handleStartAuction}
            onLoadPreset={handleLoadPreset}
            onClearAll={handleClearAll}
          />
        )}

        {activeTab === 'live' && (
          <LiveAuctionView
            settings={state.settings}
            players={state.players}
            teams={state.teams}
            phase={state.phase}
            currentPlayer={currentPlayer}
            currentBid={state.currentBid}
            leadingTeamId={state.leadingTeamId}
            bidHistory={state.bidHistory}
            lotCounter={state.lotCounter}
            countProgress={countProgress}
            isPaused={isPaused}
            resetPulseKey={resetPulseKey}
            spinTrigger={spinTrigger}
            onSpinStart={handleSpinStart}
            onSpinEnd={handleSpinEnd}
            onRequestSpin={() => setSpinTrigger((t) => t + 1)}
            onStartBidding={handleStartBidding}
            onPlaceBid={handlePlaceBid}
            onUndoLastBid={handleUndoLastBid}
            onTogglePause={handleTogglePause}
            onSellNow={handleSellNow}
            onMarkUnsold={handleMarkUnsold}
            onReturnToWheel={handleReturnToWheel}
            onRequeueUnsold={handleRequeueUnsold}
            onToggleSound={() =>
              handleUpdateSettings({ soundEnabled: !state.settings.soundEnabled })
            }
            onGoToResults={() => setActiveTab('results')}
            onGoToSetup={() => setActiveTab('setup')}
            roomCode={roomCode}
            presence={presence}
            spectatorLinkCopied={spectatorLinkCopied}
            onCopySpectatorLink={handleCopySpectatorLink}
            onOpenRoomModal={() => setRoomModalOpen(true)}
            onOpenJoinModal={() => {
              setJoinCodeInput(roomCode || '');
              setJoinCodeError('');
              setJoinModalOpen(true);
            }}
          />
        )}

        {activeTab === 'teams' && (
          <TeamsView
            settings={state.settings}
            teams={state.teams}
            players={state.players}
          />
        )}

        {activeTab === 'results' && (
          <ResultsView
            settings={state.settings}
            players={state.players}
            teams={state.teams}
            onRequeueUnsold={handleRequeueUnsold}
            onExportCsv={handleExportCsv}
            onResetAuction={handleResetProgress}
          />
        )}

        {activeTab === 'history' && user && (
          <HistoryView
            uid={user.uid}
            activeAuctionId={activeAuctionId}
            savingCurrent={savingCloud}
            syncing={syncingHistory}
            refreshKey={historyRefreshKey}
            onSaveCurrentToHistory={() => handleSaveAuctionToCloud(true)}
            onDeletedAuction={(deletedId) => {
              if (activeAuctionIdRef.current === deletedId) {
                activeAuctionIdRef.current = null;
                setActiveAuctionId(null);
                writeUserWorkspace(user.uid, {
                  state: stateRef.current,
                  activeAuctionId: null,
                  updatedAtMs: Date.now(),
                  isDirty: false,
                });
                lastSavedSigRef.current = computeWorkspaceSignature(stateRef.current);
                isDirtyRef.current = false;
              }
            }}
          />
        )}
        </>
        )}
      </main>

      {/* Shareable Room & Team Owner / Spectator Links Modal */}
      {roomModalOpen && (
        <RoomShareModal
          roomCode={roomCode}
          spectatorCode={spectatorCode}
          creating={creatingRoom}
          createError={createRoomError}
          teams={state.teams}
          maxTeams={state.settings.maxTeams ?? 8}
          presence={presence}
          spectatorCount={spectatorCount}
          onCreateRoom={handleCreateRoom}
          onReleaseOwner={handleReleaseOwner}
          onClose={() => setRoomModalOpen(false)}
        />
      )}

      {/* Firebase Auth & Scalable Firestore Saved Auctions Modal */}
      {cloudModalOpen && (
        <SavedAuctionsModal
          activeAuctionId={activeAuctionId}
          saving={savingCloud}
          onSaveCurrent={handleSaveAuctionToCloud}
          onLoadAuction={handleLoadAuctionFromCloud}
          onClose={() => setCloudModalOpen(false)}
        />
      )}

      {/* Join Room Modal (Team Owner or Spectator) */}
      {joinModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-room-title"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = joinCodeInput.trim().toUpperCase();
              if (!/^[A-Z0-9]{4,10}$/.test(clean)) {
                setJoinCodeError('Enter a valid 6-character room code.');
                return;
              }
              setJoinModalOpen(false);
              const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(clean)}&role=${joinRoleChoice}`;
              window.history.replaceState({}, '', nextUrl);
              setViewerRoute({ mode: joinRoleChoice, roomCode: clean });
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-xl"
          >
            <div>
              <h2 id="join-room-title" className="text-lg font-bold text-slate-900">
                Join Live Auction Room
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose whether to sign in as a bidding team owner or watch as a spectator.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setJoinRoleChoice('owner');
                  if (roomCode) setJoinCodeInput(roomCode);
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  joinRoleChoice === 'owner'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Team Owner
              </button>
              <button
                type="button"
                onClick={() => {
                  setJoinRoleChoice('spectator');
                  if (spectatorCode) setJoinCodeInput(spectatorCode);
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  joinRoleChoice === 'spectator'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Spectator
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700 block mb-1.5">
                {joinRoleChoice === 'owner' ? 'Owner Room Code' : 'Spectator Room Code'}
              </span>
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                  setJoinCodeError('');
                }}
                placeholder="e.g. K7M4XP"
                maxLength={10}
                className="w-full h-11 px-3.5 text-base font-mono uppercase tracking-widest rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
                autoFocus
              />
            </label>
            {joinCodeError && <p className="text-xs text-red-600">{joinCodeError}</p>}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setJoinModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {joinRoleChoice === 'owner' ? 'Continue as Owner' : 'Watch as Spectator'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h2 id="confirm-title" className="text-lg font-bold text-slate-900">
              {confirmDialog.title}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`px-4 py-2 rounded-lg text-white text-xs font-semibold transition-colors cursor-pointer ${
                  confirmDialog.destructive
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
