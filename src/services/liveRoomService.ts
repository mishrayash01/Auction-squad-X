import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type {
  AuctionPhase,
  AuctionSettings,
  AuctionState,
  BidEntry,
  CurrencyConfig,
  Player,
  RoomSnapshot,
  Team,
  TeamPresence,
} from '../types';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const VALID_ROOM_CODE_REGEX = /^[A-Z0-9]{4,10}$/;

export interface RoomTeamInfo {
  id: string;
  name: string;
  code: string;
  color: string;
  remainingBudget: number;
  claimed: boolean;
  connected: boolean;
}

export interface OwnerRoomInfo {
  roomCode: string;
  title: string;
  sport: string;
  currency: CurrencyConfig;
  phase: AuctionPhase;
  maxTeams: number;
  teamCount: number;
  defaultTeamBudget: number;
  allowOwnerSelfRegister: boolean;
  isFull: boolean;
  teams: RoomTeamInfo[];
}

export type OwnerRoomLookupResult =
  | { kind: 'ok'; info: OwnerRoomInfo }
  | { kind: 'spectator_only'; message: string }
  | { kind: 'not_found'; message: string };

/**
 * Tracks a clock-skew-immune monotonic countdown anchor on each client.
 * When a new bidding reset or resume arrives while connected, we anchor
 * `performance.now()` locally so every phone/laptop runs the exact same
 * 1-2-3 timer regardless of its system clock skew.
 */
export interface MonotonicCountdownAnchor {
  key: string;
  startPerfMs: number;
  baseProgress: number;
}

export function createOrUpdateCountdownAnchor(
  prev: MonotonicCountdownAnchor | null,
  phase: AuctionPhase,
  isPaused: boolean,
  resetPulseKey: number,
  countStartedAtMs: number | null | undefined,
  countPausedProgress: number | undefined,
  countStepSeconds: number,
  isInitialSnapshot: boolean,
): MonotonicCountdownAnchor | null {
  if (phase !== 'bidding' || isPaused || !countStartedAtMs) {
    return null;
  }
  const key = `${resetPulseKey}:${countStartedAtMs}:${Math.round((countPausedProgress ?? 0) * 1000)}`;
  if (prev && prev.key === key) {
    return prev;
  }
  const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const baseSaved = Math.min(3, Math.max(0, Number(countPausedProgress ?? 0)));
  if (isInitialSnapshot) {
    // Only on first join/reload mid-countdown do we seed elapsed time from timestamp
    const stepMs = Math.max(500, countStepSeconds * 1000);
    const seedElapsedMs = Math.min(3 * stepMs, Math.max(0, Date.now() - countStartedAtMs));
    return {
      key,
      startPerfMs: perfNow - seedElapsedMs,
      baseProgress: 0,
    };
  }
  // Live update arriving on all devices simultaneously: start cleanly at baseSaved!
  return {
    key,
    startPerfMs: perfNow,
    baseProgress: baseSaved,
  };
}

export function computeAnchoredProgress(
  anchor: MonotonicCountdownAnchor | null,
  phase: AuctionPhase,
  isPaused: boolean,
  countPausedProgress: number | undefined,
  countStepSeconds: number,
): number {
  if (phase !== 'bidding') return 0;
  if (isPaused || !anchor) {
    return Math.min(3, Math.max(0, Number(countPausedProgress ?? 0)));
  }
  const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const stepMs = Math.max(500, countStepSeconds * 1000);
  const elapsed = Math.max(0, perfNow - anchor.startPerfMs);
  return Math.min(3, anchor.baseProgress + elapsed / stepMs);
}

export function computeCountProgress(
  phase: AuctionPhase,
  isPaused: boolean,
  countStartedAtMs: number | null | undefined,
  countPausedProgress: number | undefined,
  countStepSeconds: number,
  nowMs: number = Date.now(),
): number {
  if (phase !== 'bidding') return 0;
  if (isPaused || !countStartedAtMs) {
    return Math.min(3, Math.max(0, Number(countPausedProgress ?? 0)));
  }
  const stepMs = Math.max(500, countStepSeconds * 1000);
  const elapsed = Math.max(0, nowMs - countStartedAtMs);
  return Math.min(3, elapsed / stepMs);
}

export function computeDiscreteStep(progress: number): 0 | 1 | 2 | 3 {
  if (progress >= 2.0) return 3;
  if (progress >= 1.0) return 2;
  if (progress > 0.04) return 1;
  return 0;
}

function clampStr(value: unknown, maxLen: number, fallback: string): string {
  const trimmed = String(value ?? '').trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeId(raw: unknown, prefix: string): string {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 120);
  if (cleaned.length >= 1 && SAFE_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeColor(raw: unknown): string {
  const s = String(raw ?? '');
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : '#047857';
}

function sanitizeCode(raw: unknown, fallbackName = 'TM'): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  if (cleaned.length > 0) return cleaned;
  const fromName = fallbackName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
  return fromName.length > 0 ? fromName : 'TM';
}

function sanitizeCurrency(cur: CurrencyConfig): CurrencyConfig {
  return {
    mode: cur?.mode === 'custom' ? 'custom' : 'world',
    code: clampStr(cur?.code, 10, 'USD').toUpperCase(),
    name: clampStr(cur?.name, 40, 'US Dollar'),
    symbol: String(cur?.symbol ?? '$').slice(0, 8),
    position: cur?.position === 'suffix' ? 'suffix' : 'prefix',
    decimals: cur?.decimals === 2 ? 2 : 0,
    compact: Boolean(cur?.compact),
  };
}

function sanitizeSettings(s: AuctionSettings): AuctionSettings {
  return {
    title: clampStr(s?.title, 80, 'Live Sports Auction'),
    sport: clampStr(s?.sport, 30, 'Cricket'),
    defaultBasePrice: clampNum(s?.defaultBasePrice, 0, 1_000_000_000, 0),
    bidIncrement: clampNum(s?.bidIncrement, 1, 1_000_000_000, 100),
    countStepSeconds: clampNum(s?.countStepSeconds, 1, 15, 2.5),
    maxSquadSize: Math.floor(clampNum(s?.maxSquadSize, 0, 100, 0)),
    maxTeams: Math.floor(clampNum(s?.maxTeams ?? 8, 2, 32, 8)),
    defaultTeamBudget: clampNum(s?.defaultTeamBudget ?? 5000, 1, 10_000_000_000, 5000),
    allowOwnerSelfRegister: s?.allowOwnerSelfRegister !== false,
    autoStartAfterSpin: Boolean(s?.autoStartAfterSpin),
    soundEnabled: s?.soundEnabled !== false,
    currency: sanitizeCurrency(s?.currency),
  };
}

function normalizeRoomCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function compactPlayerList(players: Player[]): Player[] {
  return players.slice(0, 250).map((p) => {
    const out: Player = {
      id: sanitizeId(p.id, 'p'),
      name: clampStr(p.name, 60, 'Player'),
      role: clampStr(p.role, 40, 'Player'),
      basePrice: clampNum(p.basePrice, 0, 1_000_000_000, 0),
      status: p.status === 'sold' || p.status === 'unsold' ? p.status : 'available',
    };
    if (out.status === 'sold' && typeof p.soldPrice === 'number') {
      out.soldPrice = clampNum(p.soldPrice, 0, 10_000_000_000, out.basePrice);
    }
    if (out.status === 'sold' && p.soldToTeamId) {
      out.soldToTeamId = sanitizeId(p.soldToTeamId, 't');
    }
    if (typeof p.lotNumber === 'number' && Number.isFinite(p.lotNumber)) {
      out.lotNumber = Math.floor(clampNum(p.lotNumber, 0, 10_000, 0));
    }
    return out;
  });
}

function compactTeamList(teams: Team[], maxTeams: number): Team[] {
  return teams.slice(0, Math.min(32, maxTeams)).map((t) => {
    const startingBudget = clampNum(t.startingBudget, 1, 10_000_000_000, 1000);
    return {
      id: sanitizeId(t.id, 't'),
      name: clampStr(t.name, 50, 'Team'),
      code: sanitizeCode(t.code, t.name),
      color: sanitizeColor(t.color),
      startingBudget,
      remainingBudget: clampNum(t.remainingBudget, 0, 10_000_000_000, startingBudget),
    };
  });
}

function compactBidList(bids: BidEntry[]): BidEntry[] {
  return bids.slice(0, 20).map((b) => ({
    id: sanitizeId(b.id, 'bid'),
    teamId: sanitizeId(b.teamId, 't'),
    teamName: clampStr(b.teamName, 50, 'Team'),
    teamCode: sanitizeCode(b.teamCode),
    teamColor: sanitizeColor(b.teamColor),
    amount: clampNum(b.amount, 0, 10_000_000_000, 0),
    timestamp: Number(b.timestamp || Date.now()),
    resetFromCount: Math.floor(clampNum(b.resetFromCount, 0, 3, 0)),
  }));
}

function compactPresenceList(presence: TeamPresence[], includeNames: boolean): TeamPresence[] {
  return presence.slice(0, 32).map((p) => {
    const base: TeamPresence = {
      teamId: sanitizeId(p.teamId, 't'),
      claimed: Boolean(p.claimed),
      connected: Boolean(p.connected),
    };
    if (includeNames && typeof p.ownerDisplayName === 'string' && p.ownerDisplayName.trim()) {
      base.ownerDisplayName = clampStr(p.ownerDisplayName, 60, 'Owner');
    }
    return base;
  });
}

function buildPublicSpectatorPayload(
  hostUid: string,
  spectatorCode: string,
  snapshot: RoomSnapshot,
) {
  return {
    spectatorCode,
    hostUid,
    settings: sanitizeSettings(snapshot.settings),
    phase: snapshot.phase,
    currentPlayerId: snapshot.currentPlayerId ?? null,
    currentBid: clampNum(snapshot.currentBid, 0, 10_000_000_000, 0),
    leadingTeamId: snapshot.leadingTeamId ?? null,
    lotCounter: Math.floor(clampNum(snapshot.lotCounter, 0, 10_000, 0)),
    countStartedAtMs: snapshot.countStartedAtMs ?? null,
    countPausedProgress: Math.min(3, Math.max(0, Number(snapshot.countPausedProgress ?? 0))),
    isPaused: Boolean(snapshot.isPaused),
    resetPulseKey: Math.floor(clampNum(snapshot.resetPulseKey, 0, 1_000_000, 0)),
    players: compactPlayerList(snapshot.players),
    teams: compactTeamList(snapshot.teams, 32),
    bidHistory: compactBidList(snapshot.bidHistory),
    // Public presence contains zero names, emails, or ownerCode
    presence: compactPresenceList(snapshot.presence, false),
    updatedAt: serverTimestamp(),
  };
}

export function computeSpectatorSyncSignature(snapshot: RoomSnapshot): string {
  return JSON.stringify({
    settings: snapshot.settings,
    phase: snapshot.phase,
    currentPlayerId: snapshot.currentPlayerId,
    currentBid: snapshot.currentBid,
    leadingTeamId: snapshot.leadingTeamId,
    lotCounter: snapshot.lotCounter,
    countStartedAtMs: snapshot.countStartedAtMs ?? null,
    countPausedProgress: snapshot.countPausedProgress ?? 0,
    isPaused: snapshot.isPaused,
    resetPulseKey: snapshot.resetPulseKey,
    players: snapshot.players,
    teams: snapshot.teams,
    bidHistory: snapshot.bidHistory.slice(0, 20),
    presence: snapshot.presence.map((p) => [p.teamId, p.claimed, p.connected]),
  });
}

function mapRoomDocToSnapshot(
  code: string,
  data: Record<string, unknown>,
  includeSpectatorCode: boolean,
): RoomSnapshot {
  const settings = sanitizeSettings(data.settings as AuctionSettings);
  const phase = (data.phase as AuctionPhase) ?? 'wheel';
  const countStartedAtMs =
    typeof data.countStartedAtMs === 'number' ? data.countStartedAtMs : null;
  const countPausedProgress = Number(data.countPausedProgress ?? 0);
  const isPaused = Boolean(data.isPaused);
  const players = Array.isArray(data.players) ? (data.players as Player[]) : [];
  const teams = Array.isArray(data.teams) ? (data.teams as Team[]) : [];
  const bidHistory = Array.isArray(data.bidHistory) ? (data.bidHistory as BidEntry[]) : [];
  const presence = Array.isArray(data.presence) ? (data.presence as TeamPresence[]) : [];

  return {
    roomCode: code,
    ...(includeSpectatorCode && typeof data.spectatorCode === 'string'
      ? { spectatorCode: data.spectatorCode }
      : {}),
    settings,
    players,
    teams,
    phase,
    currentPlayerId: typeof data.currentPlayerId === 'string' ? data.currentPlayerId : null,
    currentBid: Number(data.currentBid ?? 0),
    leadingTeamId: typeof data.leadingTeamId === 'string' ? data.leadingTeamId : null,
    bidHistory,
    lotCounter: Number(data.lotCounter ?? 0),
    countProgress: computeCountProgress(
      phase,
      isPaused,
      countStartedAtMs,
      countPausedProgress,
      settings.countStepSeconds,
    ),
    countStartedAtMs,
    countPausedProgress,
    isPaused,
    resetPulseKey: Number(data.resetPulseKey ?? 0),
    serverTime: Date.now(),
    presence,
    spectatorCount: 0,
    spinTargetPlayerId:
      typeof data.spinTargetPlayerId === 'string' ? data.spinTargetPlayerId : null,
    spinNonce: Number(data.spinNonce ?? 0),
  };
}

function formatRoomCreateError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'permission-denied') {
    if (!auth.currentUser) {
      return 'Your sign-in session expired. Please sign out, sign back in, and try Create Live Room again.';
    }
    return 'Missing or insufficient permissions. Refresh this page to load the latest version, ensure you are signed in, and try Create Live Room again.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Could not reach the live database right now. Check your internet connection and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to create live room.';
}

export async function createLiveRoom(
  hostUid: string,
  state: AuctionState,
): Promise<{ ownerCode: string; spectatorCode: string; snapshot: RoomSnapshot }> {
  if (state.players.length < 2) {
    throw new Error('Add at least 2 players before creating a live room.');
  }
  const activeUid = auth.currentUser?.uid || hostUid;
  if (!activeUid || !SAFE_ID_REGEX.test(activeUid)) {
    throw new Error('Please sign in as an auctioneer before creating a live room.');
  }

  const settings = sanitizeSettings(state.settings);
  const safePhase: AuctionPhase = state.phase === 'spinning' ? 'wheel' : state.phase;
  const players = compactPlayerList(state.players);
  const teams = compactTeamList(state.teams, settings.maxTeams);
  const presence: TeamPresence[] = teams.map((t) => ({
    teamId: t.id,
    claimed: false,
    connected: false,
  }));

  for (let attempt = 0; attempt < 2; attempt++) {
    const codeLen = attempt === 0 ? 6 : 7;
    const ownerCode = generateRoomCode(codeLen);
    let spectatorCode = generateRoomCode(codeLen);
    while (spectatorCode === ownerCode) {
      spectatorCode = generateRoomCode(codeLen);
    }

    const initialSnapshot: RoomSnapshot = {
      roomCode: ownerCode,
      spectatorCode,
      settings,
      players,
      teams,
      phase: safePhase,
      currentPlayerId: state.currentPlayerId ? sanitizeId(state.currentPlayerId, 'p') : null,
      currentBid: clampNum(state.currentBid, 0, 10_000_000_000, 0),
      leadingTeamId: state.leadingTeamId ? sanitizeId(state.leadingTeamId, 't') : null,
      bidHistory: [],
      lotCounter: Math.floor(clampNum(state.lotCounter, 0, 10_000, 0)),
      countProgress: 0,
      countStartedAtMs: null,
      countPausedProgress: 0,
      isPaused: false,
      resetPulseKey: 0,
      serverTime: Date.now(),
      presence,
      spectatorCount: 0,
      spinTargetPlayerId: null,
      spinNonce: 0,
    };

    try {
      // Write both single-doc hot room and public spectator feed immediately in parallel (zero pre-read stalls)
      await withTimeout(
        Promise.all([
          setDoc(doc(db, 'liveRooms', ownerCode), {
            ownerCode,
            spectatorCode,
            hostUid: activeUid,
            settings,
            phase: safePhase,
            currentPlayerId: initialSnapshot.currentPlayerId,
            currentBid: initialSnapshot.currentBid,
            leadingTeamId: initialSnapshot.leadingTeamId,
            lotCounter: initialSnapshot.lotCounter,
            countStartedAtMs: null,
            countPausedProgress: 0,
            isPaused: false,
            resetPulseKey: 0,
            spinTargetPlayerId: null,
            spinNonce: 0,
            playerCount: players.length,
            teamCount: teams.length,
            players,
            teams,
            bidHistory: [],
            presence,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          setDoc(
            doc(db, 'spectatorFeeds', spectatorCode),
            buildPublicSpectatorPayload(activeUid, spectatorCode, initialSnapshot),
          ),
        ]),
        12_000,
        'Room creation timed out. Check your connection and try again.',
      );

      return { ownerCode, spectatorCode, snapshot: initialSnapshot };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      // Retry once with fresh 7-char codes if a random collision occurred
      if (attempt === 0 && (code === 'already-exists' || code === 'permission-denied')) {
        continue;
      }
      throw new Error(formatRoomCreateError(err));
    }
  }

  throw new Error('Unable to create a unique room code. Please try again.');
}

export async function syncSpectatorFeed(
  hostUid: string,
  spectatorCode: string,
  snapshot: RoomSnapshot,
): Promise<void> {
  const cleanCode = normalizeRoomCode(spectatorCode);
  if (!VALID_ROOM_CODE_REGEX.test(cleanCode)) return;
  const payload = buildPublicSpectatorPayload(hostUid, cleanCode, snapshot);
  const feedRef = doc(db, 'spectatorFeeds', cleanCode);
  try {
    await updateDoc(feedRef, payload);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'not-found') {
      await setDoc(feedRef, payload);
      return;
    }
    throw err;
  }
}

function subscribeSingleRoomDoc(
  ownerCode: string,
  includeSpectatorCode: boolean,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const cleanCode = normalizeRoomCode(ownerCode);
  if (!VALID_ROOM_CODE_REGEX.test(cleanCode)) {
    onError('Invalid room code format.');
    return () => {};
  }

  return onSnapshot(
    doc(db, 'liveRooms', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        onError('This live room no longer exists. Create a new room to continue.');
        return;
      }
      const data = snap.data();
      // Gracefully ignore legacy rooms lacking embedded arrays
      if (!Array.isArray(data.players) || !Array.isArray(data.teams)) {
        onError('Please click Create Room to generate a fresh live room link.');
        return;
      }
      onUpdate(mapRoomDocToSnapshot(cleanCode, data, includeSpectatorCode));
    },
    (err) => {
      onError(err.message || 'Lost connection to live room.');
    },
  );
}

export function subscribeHostRoom(
  ownerCode: string,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  return subscribeSingleRoomDoc(ownerCode, true, onUpdate, onError);
}

export function subscribeOwnerRoom(
  ownerCode: string,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  return subscribeSingleRoomDoc(ownerCode, false, onUpdate, onError);
}

export function subscribeSpectatorFeed(
  spectatorCode: string,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  const cleanCode = normalizeRoomCode(spectatorCode);
  if (!VALID_ROOM_CODE_REGEX.test(cleanCode)) {
    onError('Enter a valid Spectator Code.');
    return () => {};
  }

  return onSnapshot(
    doc(db, 'spectatorFeeds', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        onError('Auction room not found. Check the Spectator link or code.');
        return;
      }
      const data = snap.data();
      onUpdate(mapRoomDocToSnapshot(cleanCode, data, false));
    },
    (err) => {
      onError(err.message || 'Could not connect to live spectator feed.');
    },
  );
}

export async function fetchOwnerRoomInfo(code: string): Promise<OwnerRoomLookupResult> {
  const cleanCode = normalizeRoomCode(code);
  if (!VALID_ROOM_CODE_REGEX.test(cleanCode)) {
    return { kind: 'not_found', message: 'Enter a valid 6-character Owner Room Code.' };
  }

  const roomSnap = await withTimeout(
    getDoc(doc(db, 'liveRooms', cleanCode)),
    10_000,
    'Room lookup timed out. Check your connection and try again.',
  );
  if (!roomSnap.exists()) {
    const specSnap = await withTimeout(
      getDoc(doc(db, 'spectatorFeeds', cleanCode)),
      10_000,
      'Room lookup timed out. Check your connection and try again.',
    );
    if (specSnap.exists()) {
      return {
        kind: 'spectator_only',
        message:
          'This is a Spectator code (view only). Ask the auctioneer for the separate Private Owner Room Code to join and bid.',
      };
    }
    return {
      kind: 'not_found',
      message: 'Auction room not found. Check the Owner Room Code and try again.',
    };
  }

  const data = roomSnap.data();
  const settings = sanitizeSettings(data.settings as AuctionSettings);
  const rawTeams = Array.isArray(data.teams) ? (data.teams as Team[]) : [];
  const rawPresence = Array.isArray(data.presence) ? (data.presence as TeamPresence[]) : [];
  const presenceMap = new Map(rawPresence.map((p) => [p.teamId, p]));

  const teams: RoomTeamInfo[] = rawTeams
    .map((t) => {
      const p = presenceMap.get(t.id);
      const claimed = Boolean(p?.claimed);
      return {
        id: t.id,
        name: t.name,
        code: t.code,
        color: t.color,
        remainingBudget: Number(t.remainingBudget ?? 0),
        claimed,
        connected: claimed,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    kind: 'ok',
    info: {
      roomCode: cleanCode,
      title: settings.title,
      sport: settings.sport,
      currency: settings.currency,
      phase: (data.phase as AuctionPhase) ?? 'wheel',
      maxTeams: settings.maxTeams,
      teamCount: teams.length,
      defaultTeamBudget: settings.defaultTeamBudget,
      allowOwnerSelfRegister: settings.allowOwnerSelfRegister,
      isFull: teams.length >= settings.maxTeams,
      teams,
    },
  };
}

export async function joinOwnerRoom(
  ownerCode: string,
  params: {
    teamId?: string;
    teamName?: string;
    teamCode?: string;
    teamColor?: string;
    ownerName?: string;
  },
): Promise<{ teamId: string }> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const roomRef = doc(db, 'liveRooms', cleanCode);
  const ownerDisplayName = clampStr(params.ownerName, 60, 'Team Owner');

  // Single atomic read + write transaction on liveRooms/{ownerCode}
  const assignedTeamId = await withTimeout(
    runTransaction(db, async (tx) => {
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists()) {
      throw new Error('Auction room not found.');
    }
    const r = roomSnap.data();
    const settings = sanitizeSettings(r.settings as AuctionSettings);
    const teams = Array.isArray(r.teams) ? ([...(r.teams as Team[])]) : [];
    const presence = Array.isArray(r.presence) ? ([...(r.presence as TeamPresence[])]) : [];

    // Option A: Claim existing unclaimed team
    if (params.teamId) {
      const tid = sanitizeId(params.teamId, 't');
      const teamExists = teams.some((t) => t.id === tid);
      if (!teamExists) {
        throw new Error('Selected team no longer exists.');
      }
      const pIdx = presence.findIndex((p) => p.teamId === tid);
      if (pIdx >= 0 && presence[pIdx].claimed) {
        throw new Error('This team slot is already claimed by another owner.');
      }
      const nextPresence =
        pIdx >= 0
          ? presence.map((p, i) =>
              i === pIdx ? { teamId: tid, claimed: true, connected: true, ownerDisplayName } : p,
            )
          : [...presence, { teamId: tid, claimed: true, connected: true, ownerDisplayName }];

      tx.update(roomRef, {
        teams,
        presence: compactPresenceList(nextPresence, true),
        teamCount: teams.length,
        updatedAt: serverTimestamp(),
      });
      return tid;
    }

    // Option B: Self-register a new team
    const cleanName = clampStr(params.teamName, 50, '');
    if (!cleanName) {
      throw new Error('Enter your team name or pick an available team.');
    }
    if (!settings.allowOwnerSelfRegister) {
      throw new Error('Self-registration is turned off. Please pick an unclaimed team.');
    }
    if (teams.length >= settings.maxTeams) {
      throw new Error(`Team limit reached (${settings.maxTeams} max).`);
    }
    const duplicate = teams.some(
      (t) => t.name.trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error('A team with that name is already in this room. Pick another name.');
    }

    const newTeamId = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const nextTeams = compactTeamList(
      [
        ...teams,
        {
          id: newTeamId,
          name: cleanName,
          code: sanitizeCode(params.teamCode, cleanName),
          color: sanitizeColor(params.teamColor),
          startingBudget: settings.defaultTeamBudget,
          remainingBudget: settings.defaultTeamBudget,
        },
      ],
      settings.maxTeams,
    );
    const nextPresence = compactPresenceList(
      [...presence, { teamId: newTeamId, claimed: true, connected: true, ownerDisplayName }],
      true,
    );

    tx.update(roomRef, {
      teams: nextTeams,
      presence: nextPresence,
      teamCount: nextTeams.length,
      updatedAt: serverTimestamp(),
    });
    return newTeamId;
    }),
    10_000,
    'Joining room timed out. Check your connection and try again.',
  );

  return { teamId: assignedTeamId };
}

export async function leaveOwnerRoom(ownerCode: string, teamId: string): Promise<void> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const tid = sanitizeId(teamId, 't');
  const roomRef = doc(db, 'liveRooms', cleanCode);

  await runTransaction(db, async (tx) => {
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists()) return;
    const r = roomSnap.data();
    const teams = Array.isArray(r.teams) ? (r.teams as Team[]) : [];
    const presence = Array.isArray(r.presence) ? (r.presence as TeamPresence[]) : [];
    const nextPresence = presence.map((p) =>
      p.teamId === tid ? { teamId: tid, claimed: false, connected: false } : p,
    );
    tx.update(roomRef, {
      teams,
      presence: compactPresenceList(nextPresence, true),
      teamCount: teams.length,
      updatedAt: serverTimestamp(),
    });
  });
}

async function placeBidTransaction(
  ownerCode: string,
  teamId: string,
  amount: number,
): Promise<void> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const tid = sanitizeId(teamId, 't');
  const safeAmount = Math.round(Number(amount));
  if (!Number.isFinite(safeAmount) || safeAmount < 0) {
    throw new Error('Enter a valid bid amount.');
  }

  const roomRef = doc(db, 'liveRooms', cleanCode);

  // SINGLE atomic read + SINGLE atomic write (~50-150ms worldwide!)
  try {
    await withTimeout(
      runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        throw new Error('Live room not found.');
      }
      const r = roomSnap.data();
      if (!Array.isArray(r.players) || !Array.isArray(r.teams)) {
        throw new Error(
          'This room uses an older format. Ask the auctioneer to click Create Room for a fresh link.',
        );
      }
      if (r.phase !== 'bidding') {
        throw new Error('Bidding is not open right now.');
      }
      const currentPlayerId = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
      if (!currentPlayerId) {
        throw new Error('No player is currently on the block.');
      }
      const players = r.players as Player[];
      const teams = r.teams as Team[];
      const bidHistory = Array.isArray(r.bidHistory) ? (r.bidHistory as BidEntry[]) : [];

      const player = players.find((p) => p.id === currentPlayerId);
      if (!player) {
        throw new Error('Current player not found.');
      }
      const team = teams.find((t) => t.id === tid);
      if (!team) {
        throw new Error('Team not found in this room.');
      }

      const settings = sanitizeSettings(r.settings as AuctionSettings);
      const leadingTeamId =
        typeof r.leadingTeamId === 'string' && r.leadingTeamId.trim().length > 0
          ? r.leadingTeamId
          : null;
      if (leadingTeamId === tid) {
        throw new Error('Your team already holds the highest bid.');
      }
      const currentBid = Number(r.currentBid ?? 0);
      const minAllowed =
        leadingTeamId === null ? player.basePrice : currentBid + settings.bidIncrement;
      if (safeAmount < minAllowed) {
        throw new Error(`Bid must be at least ${minAllowed}. Another team may have just bid.`);
      }
      if (safeAmount > team.remainingBudget) {
        throw new Error('Insufficient remaining purse for this bid.');
      }
      if (settings.maxSquadSize > 0) {
        const wonCount = players.filter((p) => p.soldToTeamId === tid).length;
        if (wonCount >= settings.maxSquadSize) {
          throw new Error('Your squad is already full.');
        }
      }

      const nowMs = Date.now();
      const prevProgress = computeCountProgress(
        'bidding',
        Boolean(r.isPaused),
        typeof r.countStartedAtMs === 'number' ? r.countStartedAtMs : null,
        Number(r.countPausedProgress ?? 0),
        settings.countStepSeconds,
        nowMs,
      );
      const resetFromCount = computeDiscreteStep(prevProgress);

      const nextBid: BidEntry = {
        id: `bid-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        teamId: tid,
        teamName: clampStr(team.name, 50, 'Team'),
        teamCode: sanitizeCode(team.code, team.name),
        teamColor: sanitizeColor(team.color),
        amount: safeAmount,
        timestamp: nowMs,
        resetFromCount,
      };

      const prevResetKey =
        typeof r.resetPulseKey === 'number' && Number.isFinite(r.resetPulseKey)
          ? Math.floor(r.resetPulseKey)
          : 0;

      tx.update(roomRef, {
        currentBid: safeAmount,
        leadingTeamId: tid,
        bidHistory: compactBidList([nextBid, ...bidHistory]),
        countStartedAtMs: nowMs,
        countPausedProgress: 0,
        isPaused: false,
        resetPulseKey: prevResetKey + 1,
        updatedAt: serverTimestamp(),
      });
      }),
      10_000,
      'Bid request timed out. Check your connection and tap Place Bid again.',
    );
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      throw new Error(
        'Bid could not be accepted because the bid state just changed or the room needs a fresh link. Try tapping Place Bid again.',
      );
    }
    throw err;
  }
}

export async function placeOwnerBid(
  ownerCode: string,
  teamId: string,
  amount: number,
): Promise<void> {
  return placeBidTransaction(ownerCode, teamId, amount);
}

export async function runHostRoomAction(
  hostUid: string,
  ownerCode: string,
  action: string,
  payload: Record<string, unknown> = {},
  spectatorCode?: string | null,
): Promise<void> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const roomRef = doc(db, 'liveRooms', cleanCode);
  const cleanSpecCode = spectatorCode ? normalizeRoomCode(spectatorCode) : null;

  const mirrorPublic = async (nextSnap: RoomSnapshot) => {
    if (!cleanSpecCode || !VALID_ROOM_CODE_REGEX.test(cleanSpecCode)) return;
    await syncSpectatorFeed(hostUid, cleanSpecCode, nextSnap).catch(() => {
      // Host listener also reconciles spectator feed if this fast-path fails
    });
  };

  switch (action) {
    case 'spin:start': {
      const targetId =
        typeof payload.targetPlayerId === 'string'
          ? sanitizeId(payload.targetPlayerId, 'p')
          : null;
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const patch = {
          phase: 'spinning' as AuctionPhase,
          spinTargetPlayerId: targetId,
          spinNonce: Number(r.spinNonce ?? 0) + 1,
          countStartedAtMs: null,
          countPausedProgress: 0,
          isPaused: false,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'spin:complete': {
      const playerId = sanitizeId(payload.playerId, 'p');
      const fallbackPlayer = payload.player as Partial<Player> | undefined;
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        let players = Array.isArray(r.players) ? ([...(r.players as Player[])]) : [];
        let player = players.find((p) => p.id === playerId);
        // Never silently drop a drawn player if the host just added them
        if (!player && fallbackPlayer?.name) {
          player = {
            id: playerId,
            name: clampStr(fallbackPlayer.name, 60, 'Player'),
            role: clampStr(fallbackPlayer.role, 40, 'Player'),
            basePrice: clampNum(fallbackPlayer.basePrice, 0, 1_000_000_000, 0),
            status: 'available',
          };
          players = compactPlayerList([...players, player]);
        }
        if (!player) return null;

        const settings = sanitizeSettings(r.settings as AuctionSettings);
        const autoStart = settings.autoStartAfterSpin;
        const nextPhase: AuctionPhase = autoStart ? 'bidding' : 'spotlight';
        const nowMs = Date.now();
        const patch = {
          players,
          playerCount: players.length,
          phase: nextPhase,
          currentPlayerId: player.id,
          currentBid: Number(player.basePrice ?? 0),
          leadingTeamId: null,
          bidHistory: [] as BidEntry[],
          lotCounter: Number(r.lotCounter ?? 0) + 1,
          countStartedAtMs: autoStart ? nowMs : null,
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'bidding:start': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const pid = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
        if (!pid) return null;
        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const player = players.find((p) => p.id === pid);
        if (!player) return null;

        const nowMs = Date.now();
        const patch = {
          phase: 'bidding' as AuctionPhase,
          currentBid: Number(player.basePrice ?? 0),
          leadingTeamId: null,
          bidHistory: [] as BidEntry[],
          countStartedAtMs: nowMs,
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'bidding:pause': {
      const pauseRequested = Boolean(payload.paused);
      const clientProgress =
        typeof payload.currentProgress === 'number'
          ? Math.min(3, Math.max(0, payload.currentProgress))
          : null;
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        if (r.phase !== 'bidding') return null;
        const settings = sanitizeSettings(r.settings as AuctionSettings);
        if (pauseRequested) {
          const progress =
            clientProgress !== null
              ? clientProgress
              : computeCountProgress(
                  'bidding',
                  Boolean(r.isPaused),
                  typeof r.countStartedAtMs === 'number' ? r.countStartedAtMs : null,
                  Number(r.countPausedProgress ?? 0),
                  settings.countStepSeconds,
                );
          const patch = {
            isPaused: true,
            countStartedAtMs: null,
            countPausedProgress: progress,
            updatedAt: serverTimestamp(),
          };
          tx.update(roomRef, patch);
          return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
        } else {
          const saved = Math.min(3, Math.max(0, Number(r.countPausedProgress ?? 0)));
          const nowMs = Date.now();
          const patch = {
            isPaused: false,
            countStartedAtMs: nowMs,
            countPausedProgress: saved,
            updatedAt: serverTimestamp(),
          };
          tx.update(roomRef, patch);
          return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
        }
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'bidding:bid': {
      await placeBidTransaction(cleanCode, String(payload.teamId ?? ''), Number(payload.amount));
      return;
    }

    case 'bidding:undo': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        if (r.phase !== 'bidding' || !r.currentPlayerId) return null;
        const bidHistory = Array.isArray(r.bidHistory) ? (r.bidHistory as BidEntry[]) : [];
        if (bidHistory.length === 0) return null;
        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const player = players.find((p) => p.id === r.currentPlayerId);
        const basePrice = player ? player.basePrice : 0;
        const [, ...rest] = bidHistory;
        const prevBid = rest[0] ?? null;

        const patch = {
          bidHistory: compactBidList(rest),
          leadingTeamId: prevBid ? prevBid.teamId : null,
          currentBid: prevBid ? prevBid.amount : basePrice,
          countStartedAtMs: Date.now(),
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'bidding:sell':
    case 'bidding:unsold':
    case 'lot:finalize': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        if (r.phase !== 'bidding') return null;
        const pid = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
        if (!pid) return null;

        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const teams = Array.isArray(r.teams) ? (r.teams as Team[]) : [];
        const leadingTeamId = typeof r.leadingTeamId === 'string' ? r.leadingTeamId : null;
        const lotCounter = Number(r.lotCounter ?? 0);

        if (action !== 'bidding:unsold' && leadingTeamId) {
          const winningPrice = Number(r.currentBid ?? 0);
          const nextPlayers = compactPlayerList(
            players.map((p) =>
              p.id === pid
                ? {
                    ...p,
                    status: 'sold',
                    soldPrice: winningPrice,
                    soldToTeamId: leadingTeamId,
                    lotNumber: lotCounter,
                  }
                : p,
            ),
          );
          const nextTeams = compactTeamList(
            teams.map((t) =>
              t.id === leadingTeamId
                ? { ...t, remainingBudget: Math.max(0, t.remainingBudget - winningPrice) }
                : t,
            ),
            32,
          );
          const patch = {
            players: nextPlayers,
            teams: nextTeams,
            playerCount: nextPlayers.length,
            teamCount: nextTeams.length,
            phase: 'sold' as AuctionPhase,
            countStartedAtMs: null,
            countPausedProgress: 0,
            isPaused: false,
            updatedAt: serverTimestamp(),
          };
          tx.update(roomRef, patch);
          return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
        } else {
          const nextPlayers = compactPlayerList(
            players.map((p) =>
              p.id === pid
                ? {
                    id: p.id,
                    name: p.name,
                    role: p.role,
                    basePrice: p.basePrice,
                    status: 'unsold',
                    lotNumber: lotCounter,
                  }
                : p,
            ),
          );
          const patch = {
            players: nextPlayers,
            playerCount: nextPlayers.length,
            phase: 'unsold' as AuctionPhase,
            countStartedAtMs: null,
            countPausedProgress: 0,
            isPaused: false,
            updatedAt: serverTimestamp(),
          };
          tx.update(roomRef, patch);
          return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
        }
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'wheel:return': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const remaining = players.filter((p) => p.status === 'available').length;
        const wasSpotlight = r.phase === 'spotlight';
        const patch = {
          phase: (remaining > 0 ? 'wheel' : 'complete') as AuctionPhase,
          currentPlayerId: null,
          currentBid: 0,
          leadingTeamId: null,
          bidHistory: [] as BidEntry[],
          lotCounter: wasSpotlight ? Math.max(0, Number(r.lotCounter ?? 0) - 1) : Number(r.lotCounter ?? 0),
          countStartedAtMs: null,
          countPausedProgress: 0,
          isPaused: false,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'unsold:requeue': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const nextPlayers = compactPlayerList(
          players.map((p) =>
            p.status === 'unsold'
              ? { id: p.id, name: p.name, role: p.role, basePrice: p.basePrice, status: 'available' }
              : p,
          ),
        );
        const patch = {
          players: nextPlayers,
          playerCount: nextPlayers.length,
          phase: 'wheel' as AuctionPhase,
          currentPlayerId: null,
          currentBid: 0,
          leadingTeamId: null,
          bidHistory: [] as BidEntry[],
          countStartedAtMs: null,
          countPausedProgress: 0,
          isPaused: false,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'owner:release': {
      const tid = sanitizeId(payload.teamId, 't');
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const presence = Array.isArray(r.presence) ? (r.presence as TeamPresence[]) : [];
        const nextPresence = compactPresenceList(
          presence.map((p) =>
            p.teamId === tid ? { teamId: tid, claimed: false, connected: false } : p,
          ),
          true,
        );
        const patch = {
          presence: nextPresence,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'auction:reset': {
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const players = Array.isArray(r.players) ? (r.players as Player[]) : [];
        const teams = Array.isArray(r.teams) ? (r.teams as Team[]) : [];
        const nextPlayers = compactPlayerList(
          players.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            basePrice: p.basePrice,
            status: 'available',
          })),
        );
        const nextTeams = compactTeamList(
          teams.map((t) => ({ ...t, remainingBudget: t.startingBudget })),
          32,
        );
        const patch = {
          players: nextPlayers,
          teams: nextTeams,
          playerCount: nextPlayers.length,
          teamCount: nextTeams.length,
          phase: 'wheel' as AuctionPhase,
          currentPlayerId: null,
          currentBid: 0,
          leadingTeamId: null,
          bidHistory: [] as BidEntry[],
          lotCounter: 0,
          countStartedAtMs: null,
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: 0,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    case 'state:sync': {
      const settings = sanitizeSettings(payload.settings as AuctionSettings);
      const players = compactPlayerList(
        Array.isArray(payload.players) ? (payload.players as Player[]) : [],
      );
      const teams = compactTeamList(
        Array.isArray(payload.teams) ? (payload.teams as Team[]) : [],
        settings.maxTeams,
      );
      const updated = await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists()) return null;
        const r = snap.data();
        const existingPresence = Array.isArray(r.presence) ? (r.presence as TeamPresence[]) : [];
        const presenceMap = new Map(existingPresence.map((p) => [p.teamId, p]));
        const nextPresence = compactPresenceList(
          teams.map((t) => presenceMap.get(t.id) ?? { teamId: t.id, claimed: false, connected: false }),
          true,
        );
        const patch = {
          settings,
          players,
          teams,
          presence: nextPresence,
          playerCount: players.length,
          teamCount: teams.length,
          updatedAt: serverTimestamp(),
        };
        tx.update(roomRef, patch);
        return mapRoomDocToSnapshot(cleanCode, { ...r, ...patch }, true);
      });
      if (updated) void mirrorPublic(updated);
      return;
    }

    default:
      break;
  }
}
