import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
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

function buildPlayerDoc(hostUid: string, p: Player) {
  return {
    hostUid,
    name: clampStr(p.name, 60, 'Player'),
    role: clampStr(p.role, 40, 'Player'),
    basePrice: clampNum(p.basePrice, 0, 1_000_000_000, 0),
    status: (p.status === 'sold' || p.status === 'unsold' ? p.status : 'available') as Player['status'],
    soldPrice:
      p.status === 'sold' && typeof p.soldPrice === 'number'
        ? clampNum(p.soldPrice, 0, 10_000_000_000, p.basePrice)
        : null,
    soldToTeamId: p.status === 'sold' && p.soldToTeamId ? sanitizeId(p.soldToTeamId, 't') : null,
    lotNumber:
      typeof p.lotNumber === 'number' && Number.isFinite(p.lotNumber)
        ? Math.floor(clampNum(p.lotNumber, 0, 10_000, 0))
        : null,
    updatedAt: serverTimestamp(),
  };
}

function buildTeamDoc(hostUid: string, t: Team, claimed = false, ownerDisplayName: string | null = null) {
  const startingBudget = clampNum(t.startingBudget, 1, 10_000_000_000, 1000);
  const remainingBudget = clampNum(t.remainingBudget, 0, 10_000_000_000, startingBudget);
  return {
    hostUid,
    name: clampStr(t.name, 50, 'Team'),
    code: sanitizeCode(t.code, t.name),
    color: sanitizeColor(t.color),
    startingBudget,
    remainingBudget,
    claimed,
    ownerDisplayName: ownerDisplayName ? clampStr(ownerDisplayName, 60, 'Owner') : null,
    lastSeenAtMs: claimed ? Date.now() : null,
    updatedAt: serverTimestamp(),
  };
}

function mapDocToPlayer(id: string, data: Record<string, unknown>): Player {
  const status =
    data.status === 'sold' || data.status === 'unsold' ? data.status : 'available';
  const player: Player = {
    id,
    name: String(data.name ?? 'Player'),
    role: String(data.role ?? 'Player'),
    basePrice: Number(data.basePrice ?? 0),
    status,
  };
  if (status === 'sold' && typeof data.soldPrice === 'number') {
    player.soldPrice = data.soldPrice;
  }
  if (status === 'sold' && typeof data.soldToTeamId === 'string') {
    player.soldToTeamId = data.soldToTeamId;
  }
  if (typeof data.lotNumber === 'number') {
    player.lotNumber = data.lotNumber;
  }
  return player;
}

function mapDocToTeam(id: string, data: Record<string, unknown>): { team: Team; presence: TeamPresence } {
  const claimed = Boolean(data.claimed);
  return {
    team: {
      id,
      name: String(data.name ?? 'Team'),
      code: String(data.code ?? 'TM'),
      color: String(data.color ?? '#047857'),
      startingBudget: Number(data.startingBudget ?? 1000),
      remainingBudget: Number(data.remainingBudget ?? 0),
    },
    presence: {
      teamId: id,
      claimed,
      connected: claimed,
      ...(typeof data.ownerDisplayName === 'string' && data.ownerDisplayName
        ? { ownerDisplayName: data.ownerDisplayName }
        : {}),
    },
  };
}

function mapDocToBid(id: string, data: Record<string, unknown>): BidEntry & { lotNumber: number; playerId: string } {
  return {
    id,
    playerId: String(data.playerId ?? ''),
    lotNumber: Number(data.lotNumber ?? 0),
    teamId: String(data.teamId ?? ''),
    teamName: String(data.teamName ?? 'Team'),
    teamCode: String(data.teamCode ?? 'TM'),
    teamColor: String(data.teamColor ?? '#047857'),
    amount: Number(data.amount ?? 0),
    timestamp: Number(data.createdAtMs ?? Date.now()),
    resetFromCount: Number(data.resetFromCount ?? 0),
  };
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

function buildPublicSpectatorPayload(
  hostUid: string,
  spectatorCode: string,
  snapshot: RoomSnapshot,
) {
  const safeSettings = sanitizeSettings(snapshot.settings);
  const compactPlayers = snapshot.players.slice(0, 250).map((p) => {
    const out: Record<string, unknown> = {
      id: p.id,
      name: clampStr(p.name, 60, 'Player'),
      role: clampStr(p.role, 40, 'Player'),
      basePrice: clampNum(p.basePrice, 0, 1_000_000_000, 0),
      status: p.status === 'sold' || p.status === 'unsold' ? p.status : 'available',
    };
    if (p.status === 'sold' && typeof p.soldPrice === 'number') out.soldPrice = p.soldPrice;
    if (p.status === 'sold' && p.soldToTeamId) out.soldToTeamId = p.soldToTeamId;
    if (typeof p.lotNumber === 'number') out.lotNumber = p.lotNumber;
    return out;
  });

  const compactTeams = snapshot.teams.slice(0, 32).map((t) => ({
    id: t.id,
    name: clampStr(t.name, 50, 'Team'),
    code: sanitizeCode(t.code, t.name),
    color: sanitizeColor(t.color),
    startingBudget: clampNum(t.startingBudget, 1, 10_000_000_000, 1000),
    remainingBudget: clampNum(t.remainingBudget, 0, 10_000_000_000, 0),
  }));

  const compactBids = snapshot.bidHistory.slice(0, 20).map((b) => ({
    id: b.id,
    teamId: b.teamId,
    teamName: clampStr(b.teamName, 50, 'Team'),
    teamCode: sanitizeCode(b.teamCode),
    teamColor: sanitizeColor(b.teamColor),
    amount: clampNum(b.amount, 0, 10_000_000_000, 0),
    timestamp: Number(b.timestamp || Date.now()),
    resetFromCount: Math.floor(clampNum(b.resetFromCount, 0, 3, 0)),
  }));

  // Public presence contains zero names, emails, or ownerCode
  const compactPresence = snapshot.presence.slice(0, 32).map((p) => ({
    teamId: p.teamId,
    claimed: Boolean(p.claimed),
    connected: Boolean(p.connected),
  }));

  return {
    spectatorCode,
    hostUid,
    settings: safeSettings,
    phase: snapshot.phase,
    currentPlayerId: snapshot.currentPlayerId ?? null,
    currentBid: clampNum(snapshot.currentBid, 0, 10_000_000_000, 0),
    leadingTeamId: snapshot.leadingTeamId ?? null,
    lotCounter: Math.floor(clampNum(snapshot.lotCounter, 0, 10_000, 0)),
    countStartedAtMs: snapshot.countStartedAtMs ?? null,
    countPausedProgress: Math.min(3, Math.max(0, Number(snapshot.countPausedProgress ?? 0))),
    isPaused: Boolean(snapshot.isPaused),
    resetPulseKey: Math.floor(clampNum(snapshot.resetPulseKey, 0, 1_000_000, 0)),
    players: compactPlayers,
    teams: compactTeams,
    bidHistory: compactBids,
    presence: compactPresence,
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

async function pickUniqueCode(collectionName: 'liveRooms' | 'spectatorFeeds', exclude?: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const candidate = generateRoomCode(6);
    if (candidate === exclude) continue;
    const snap = await getDoc(doc(db, collectionName, candidate));
    if (!snap.exists()) return candidate;
  }
  return generateRoomCode(8);
}

export async function createLiveRoom(
  hostUid: string,
  state: AuctionState,
): Promise<{ ownerCode: string; spectatorCode: string; snapshot: RoomSnapshot }> {
  if (state.players.length < 2) {
    throw new Error('Add at least 2 players before creating a live room.');
  }

  const ownerCode = await pickUniqueCode('liveRooms');
  const spectatorCode = await pickUniqueCode('spectatorFeeds', ownerCode);
  const settings = sanitizeSettings(state.settings);
  const safePhase: AuctionPhase = state.phase === 'spinning' ? 'wheel' : state.phase;
  const players = state.players.slice(0, 250);
  const teams = state.teams.slice(0, Math.min(32, settings.maxTeams));

  const roomRef = doc(db, 'liveRooms', ownerCode);
  await setDoc(roomRef, {
    ownerCode,
    spectatorCode,
    hostUid,
    settings,
    phase: safePhase,
    currentPlayerId: state.currentPlayerId ? sanitizeId(state.currentPlayerId, 'p') : null,
    currentBid: clampNum(state.currentBid, 0, 10_000_000_000, 0),
    leadingTeamId: state.leadingTeamId ? sanitizeId(state.leadingTeamId, 't') : null,
    lotCounter: Math.floor(clampNum(state.lotCounter, 0, 10_000, 0)),
    countStartedAtMs: null,
    countPausedProgress: 0,
    isPaused: false,
    resetPulseKey: 0,
    spinTargetPlayerId: null,
    spinNonce: 0,
    playerCount: players.length,
    teamCount: teams.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Write players & teams subcollections in safe chunks
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const p of players) {
    const pid = sanitizeId(p.id, 'p');
    const pRef = doc(db, 'liveRooms', ownerCode, 'players', pid);
    ops.push((b) => b.set(pRef, buildPlayerDoc(hostUid, p)));
  }
  for (const t of teams) {
    const tid = sanitizeId(t.id, 't');
    const tRef = doc(db, 'liveRooms', ownerCode, 'teams', tid);
    ops.push((b) => b.set(tRef, buildTeamDoc(hostUid, t, false, null)));
  }

  for (let i = 0; i < ops.length; i += 300) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 300)) {
      op(batch);
    }
    await batch.commit();
  }

  const initialSnapshot: RoomSnapshot = {
    roomCode: ownerCode,
    spectatorCode,
    settings,
    players,
    teams,
    phase: safePhase,
    currentPlayerId: state.currentPlayerId,
    currentBid: state.currentBid,
    leadingTeamId: state.leadingTeamId,
    bidHistory: [],
    lotCounter: state.lotCounter,
    countProgress: 0,
    countStartedAtMs: null,
    countPausedProgress: 0,
    isPaused: false,
    resetPulseKey: 0,
    serverTime: Date.now(),
    presence: teams.map((t) => ({ teamId: t.id, claimed: false, connected: false })),
    spectatorCount: 0,
    spinTargetPlayerId: null,
    spinNonce: 0,
  };

  await setDoc(
    doc(db, 'spectatorFeeds', spectatorCode),
    buildPublicSpectatorPayload(hostUid, spectatorCode, initialSnapshot),
  );

  return { ownerCode, spectatorCode, snapshot: initialSnapshot };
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

function subscribeRoomInternal(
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

  let roomData: Record<string, unknown> | null = null;
  let playersList: Player[] = [];
  let teamsList: Team[] = [];
  let presenceList: TeamPresence[] = [];
  let rawBids: Array<BidEntry & { lotNumber: number; playerId: string }> = [];
  let loadedRoom = false;
  let loadedPlayers = false;
  let loadedTeams = false;

  const emitIfReady = () => {
    if (!loadedRoom || !loadedPlayers || !loadedTeams || !roomData) return;
    const settings = sanitizeSettings(roomData.settings as AuctionSettings);
    const phase = (roomData.phase as AuctionPhase) ?? 'wheel';
    const currentPlayerId =
      typeof roomData.currentPlayerId === 'string' ? roomData.currentPlayerId : null;
    const lotCounter = Number(roomData.lotCounter ?? 0);
    const countStartedAtMs =
      typeof roomData.countStartedAtMs === 'number' ? roomData.countStartedAtMs : null;
    const countPausedProgress = Number(roomData.countPausedProgress ?? 0);
    const isPaused = Boolean(roomData.isPaused);
    const resetPulseKey = Number(roomData.resetPulseKey ?? 0);

    const lotBids = currentPlayerId
      ? rawBids
          .filter((b) => b.playerId === currentPlayerId && b.lotNumber === lotCounter)
          .sort((a, b) => b.timestamp - a.timestamp)
          .map(({ lotNumber: _ln, playerId: _pid, ...entry }) => entry)
      : [];

    onUpdate({
      roomCode: cleanCode,
      ...(includeSpectatorCode && typeof roomData.spectatorCode === 'string'
        ? { spectatorCode: roomData.spectatorCode }
        : {}),
      settings,
      players: playersList,
      teams: teamsList,
      phase,
      currentPlayerId,
      currentBid: Number(roomData.currentBid ?? 0),
      leadingTeamId: typeof roomData.leadingTeamId === 'string' ? roomData.leadingTeamId : null,
      bidHistory: lotBids,
      lotCounter,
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
      resetPulseKey,
      serverTime: Date.now(),
      presence: presenceList,
      spectatorCount: 0,
      spinTargetPlayerId:
        typeof roomData.spinTargetPlayerId === 'string' ? roomData.spinTargetPlayerId : null,
      spinNonce: Number(roomData.spinNonce ?? 0),
    });
  };

  const unsubRoom = onSnapshot(
    doc(db, 'liveRooms', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        onError('This live room no longer exists. Create a new room to continue.');
        return;
      }
      roomData = snap.data();
      loadedRoom = true;
      emitIfReady();
    },
    (err) => {
      onError(err.message || 'Lost connection to live room.');
    },
  );

  const unsubPlayers = onSnapshot(
    collection(db, 'liveRooms', cleanCode, 'players'),
    (snap) => {
      playersList = snap.docs
        .map((d) => mapDocToPlayer(d.id, d.data()))
        .sort((a, b) => a.name.localeCompare(b.name));
      loadedPlayers = true;
      emitIfReady();
    },
    (err) => {
      onError(err.message || 'Could not sync player roster.');
    },
  );

  const unsubTeams = onSnapshot(
    collection(db, 'liveRooms', cleanCode, 'teams'),
    (snap) => {
      const mapped = snap.docs
        .map((d) => mapDocToTeam(d.id, d.data()))
        .sort((a, b) => a.team.name.localeCompare(b.team.name));
      teamsList = mapped.map((m) => m.team);
      presenceList = mapped.map((m) => m.presence);
      loadedTeams = true;
      emitIfReady();
    },
    (err) => {
      onError(err.message || 'Could not sync teams.');
    },
  );

  const unsubBids = onSnapshot(
    query(
      collection(db, 'liveRooms', cleanCode, 'bids'),
      orderBy('createdAtMs', 'desc'),
      limit(25),
    ),
    (snap) => {
      rawBids = snap.docs.map((d) => mapDocToBid(d.id, d.data()));
      emitIfReady();
    },
    () => {
      // Fallback: ignore if index still building or transient
    },
  );

  return () => {
    unsubRoom();
    unsubPlayers();
    unsubTeams();
    unsubBids();
  };
}

export function subscribeHostRoom(
  ownerCode: string,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  return subscribeRoomInternal(ownerCode, true, onUpdate, onError);
}

export function subscribeOwnerRoom(
  ownerCode: string,
  onUpdate: (snapshot: RoomSnapshot) => void,
  onError: (message: string) => void,
): Unsubscribe {
  return subscribeRoomInternal(ownerCode, false, onUpdate, onError);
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

      onUpdate({
        roomCode: cleanCode,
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
      });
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

  const roomSnap = await getDoc(doc(db, 'liveRooms', cleanCode));
  if (!roomSnap.exists()) {
    const specSnap = await getDoc(doc(db, 'spectatorFeeds', cleanCode));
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
  const teamsSnap = await getDocs(collection(db, 'liveRooms', cleanCode, 'teams'));
  const teams: RoomTeamInfo[] = teamsSnap.docs
    .map((d) => {
      const t = d.data();
      const claimed = Boolean(t.claimed);
      return {
        id: d.id,
        name: String(t.name ?? 'Team'),
        code: String(t.code ?? 'TM'),
        color: String(t.color ?? '#047857'),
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

  // Option A: Claim a pre-added unclaimed team
  if (params.teamId) {
    const tid = sanitizeId(params.teamId, 't');
    const teamRef = doc(db, 'liveRooms', cleanCode, 'teams', tid);
    await runTransaction(db, async (tx) => {
      const teamSnap = await tx.get(teamRef);
      if (!teamSnap.exists()) {
        throw new Error('Selected team no longer exists.');
      }
      if (teamSnap.data().claimed === true) {
        throw new Error('This team slot is already claimed by another owner.');
      }
      tx.update(teamRef, {
        claimed: true,
        ownerDisplayName,
        lastSeenAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    });
    return { teamId: tid };
  }

  // Option B: Self-register a brand-new team (atomic teamCount <= maxTeams)
  const cleanName = clampStr(params.teamName, 50, '');
  if (!cleanName) {
    throw new Error('Enter your team name or pick an available team.');
  }

  const existingTeamsSnap = await getDocs(collection(db, 'liveRooms', cleanCode, 'teams'));
  const duplicate = existingTeamsSnap.docs.find(
    (d) => String(d.data().name ?? '').trim().toLowerCase() === cleanName.toLowerCase(),
  );
  if (duplicate) {
    throw new Error('A team with that name is already in this room. Pick another name.');
  }

  const newTeamId = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const newTeamRef = doc(db, 'liveRooms', cleanCode, 'teams', newTeamId);
  const teamCode = sanitizeCode(params.teamCode, cleanName);
  const teamColor = sanitizeColor(params.teamColor);

  await runTransaction(db, async (tx) => {
    const roomSnap = await tx.get(roomRef);
    if (!roomSnap.exists()) {
      throw new Error('Auction room not found.');
    }
    const r = roomSnap.data();
    const settings = sanitizeSettings(r.settings as AuctionSettings);
    if (!settings.allowOwnerSelfRegister) {
      throw new Error('Self-registration is turned off. Please pick an unclaimed team.');
    }
    const currentCount = Number(r.teamCount ?? 0);
    if (currentCount >= settings.maxTeams) {
      throw new Error(`Team limit reached (${settings.maxTeams} max).`);
    }

    tx.set(newTeamRef, {
      hostUid: String(r.hostUid),
      name: cleanName,
      code: teamCode,
      color: teamColor,
      startingBudget: settings.defaultTeamBudget,
      remainingBudget: settings.defaultTeamBudget,
      claimed: true,
      ownerDisplayName,
      lastSeenAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
    tx.update(roomRef, {
      teamCount: currentCount + 1,
      updatedAt: serverTimestamp(),
    });
  });

  return { teamId: newTeamId };
}

export async function leaveOwnerRoom(ownerCode: string, teamId: string): Promise<void> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const tid = sanitizeId(teamId, 't');
  const teamRef = doc(db, 'liveRooms', cleanCode, 'teams', tid);
  await updateDoc(teamRef, {
    claimed: false,
    ownerDisplayName: null,
    lastSeenAtMs: null,
    updatedAt: serverTimestamp(),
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
  const teamRef = doc(db, 'liveRooms', cleanCode, 'teams', tid);
  const playersSnap = await getDocs(collection(db, 'liveRooms', cleanCode, 'players'));

  await runTransaction(db, async (tx) => {
    const [roomSnap, teamSnap] = await Promise.all([tx.get(roomRef), tx.get(teamRef)]);
    if (!roomSnap.exists()) {
      throw new Error('Live room not found.');
    }
    if (!teamSnap.exists()) {
      throw new Error('Team not found in this room.');
    }
    const r = roomSnap.data();
    const t = teamSnap.data();
    if (r.phase !== 'bidding') {
      throw new Error('Bidding is not open right now.');
    }
    const currentPlayerId = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
    if (!currentPlayerId) {
      throw new Error('No player is currently on the block.');
    }
    const playerDoc = playersSnap.docs.find((d) => d.id === currentPlayerId);
    if (!playerDoc) {
      throw new Error('Current player not found.');
    }
    const basePrice = Number(playerDoc.data().basePrice ?? 0);
    const settings = sanitizeSettings(r.settings as AuctionSettings);
    const leadingTeamId = typeof r.leadingTeamId === 'string' ? r.leadingTeamId : null;
    if (leadingTeamId === tid) {
      throw new Error('Your team already holds the highest bid.');
    }
    const currentBid = Number(r.currentBid ?? 0);
    const minAllowed = leadingTeamId === null ? basePrice : currentBid + settings.bidIncrement;
    if (safeAmount < minAllowed) {
      throw new Error(`Bid must be at least ${minAllowed}. Another team may have just bid.`);
    }
    const remainingBudget = Number(t.remainingBudget ?? 0);
    if (safeAmount > remainingBudget) {
      throw new Error('Insufficient remaining purse for this bid.');
    }
    if (settings.maxSquadSize > 0) {
      const wonCount = playersSnap.docs.filter((d) => d.data().soldToTeamId === tid).length;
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
    const bidId = `bid-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const bidRef = doc(db, 'liveRooms', cleanCode, 'bids', bidId);

    tx.update(roomRef, {
      currentBid: safeAmount,
      leadingTeamId: tid,
      countStartedAtMs: nowMs,
      countPausedProgress: 0,
      isPaused: false,
      resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
      updatedAt: serverTimestamp(),
    });

    tx.set(bidRef, {
      hostUid: String(r.hostUid),
      playerId: currentPlayerId,
      teamId: tid,
      teamName: clampStr(t.name, 50, 'Team'),
      teamCode: sanitizeCode(t.code, String(t.name ?? 'TM')),
      teamColor: sanitizeColor(t.color),
      amount: safeAmount,
      lotNumber: Number(r.lotCounter ?? 0),
      resetFromCount,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
  });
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
): Promise<void> {
  const cleanCode = normalizeRoomCode(ownerCode);
  const roomRef = doc(db, 'liveRooms', cleanCode);

  switch (action) {
    case 'spin:start': {
      await updateDoc(roomRef, {
        phase: 'spinning',
        spinTargetPlayerId:
          typeof payload.targetPlayerId === 'string'
            ? sanitizeId(payload.targetPlayerId, 'p')
            : null,
        spinNonce: increment(1),
        countStartedAtMs: null,
        countPausedProgress: 0,
        isPaused: false,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    case 'spin:complete': {
      const playerId = sanitizeId(payload.playerId, 'p');
      const playerRef = doc(db, 'liveRooms', cleanCode, 'players', playerId);
      await runTransaction(db, async (tx) => {
        const [roomSnap, playerSnap] = await Promise.all([tx.get(roomRef), tx.get(playerRef)]);
        if (!roomSnap.exists() || !playerSnap.exists()) return;
        const r = roomSnap.data();
        const p = playerSnap.data();
        const settings = sanitizeSettings(r.settings as AuctionSettings);
        const autoStart = settings.autoStartAfterSpin;
        tx.update(roomRef, {
          phase: autoStart ? 'bidding' : 'spotlight',
          currentPlayerId: playerId,
          currentBid: Number(p.basePrice ?? 0),
          leadingTeamId: null,
          lotCounter: Number(r.lotCounter ?? 0) + 1,
          countStartedAtMs: autoStart ? Date.now() : null,
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
          updatedAt: serverTimestamp(),
        });
      });
      return;
    }

    case 'bidding:start': {
      await runTransaction(db, async (tx) => {
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists()) return;
        const r = roomSnap.data();
        const pid = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
        if (!pid) return;
        const playerSnap = await tx.get(doc(db, 'liveRooms', cleanCode, 'players', pid));
        if (!playerSnap.exists()) return;
        tx.update(roomRef, {
          phase: 'bidding',
          currentBid: Number(playerSnap.data().basePrice ?? 0),
          leadingTeamId: null,
          countStartedAtMs: Date.now(),
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
          updatedAt: serverTimestamp(),
        });
      });
      return;
    }

    case 'bidding:pause': {
      const pauseRequested = Boolean(payload.paused);
      await runTransaction(db, async (tx) => {
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists()) return;
        const r = roomSnap.data();
        if (r.phase !== 'bidding') return;
        const settings = sanitizeSettings(r.settings as AuctionSettings);
        if (pauseRequested) {
          const progress = computeCountProgress(
            'bidding',
            Boolean(r.isPaused),
            typeof r.countStartedAtMs === 'number' ? r.countStartedAtMs : null,
            Number(r.countPausedProgress ?? 0),
            settings.countStepSeconds,
          );
          tx.update(roomRef, {
            isPaused: true,
            countStartedAtMs: null,
            countPausedProgress: progress,
            updatedAt: serverTimestamp(),
          });
        } else {
          const saved = Number(r.countPausedProgress ?? 0);
          const resumedStartMs = Date.now() - saved * Math.max(500, settings.countStepSeconds * 1000);
          tx.update(roomRef, {
            isPaused: false,
            countStartedAtMs: resumedStartMs,
            countPausedProgress: saved,
            updatedAt: serverTimestamp(),
          });
        }
      });
      return;
    }

    case 'bidding:bid': {
      await placeBidTransaction(cleanCode, String(payload.teamId ?? ''), Number(payload.amount));
      return;
    }

    case 'bidding:undo': {
      const roomSnap = await getDoc(roomRef);
      if (!roomSnap.exists()) return;
      const r = roomSnap.data();
      if (r.phase !== 'bidding' || !r.currentPlayerId) return;
      const currentPlayerId = String(r.currentPlayerId);
      const lotCounter = Number(r.lotCounter ?? 0);
      const bidsSnap = await getDocs(
        query(collection(db, 'liveRooms', cleanCode, 'bids'), orderBy('createdAtMs', 'desc'), limit(25)),
      );
      const lotBids = bidsSnap.docs.filter(
        (d) => d.data().playerId === currentPlayerId && Number(d.data().lotNumber ?? 0) === lotCounter,
      );
      if (lotBids.length === 0) return;

      const playerSnap = await getDoc(doc(db, 'liveRooms', cleanCode, 'players', currentPlayerId));
      const basePrice = playerSnap.exists() ? Number(playerSnap.data().basePrice ?? 0) : 0;

      const topBid = lotBids[0];
      const prevBid = lotBids[1] ?? null;
      await deleteDoc(topBid.ref);
      await updateDoc(roomRef, {
        leadingTeamId: prevBid ? String(prevBid.data().teamId) : null,
        currentBid: prevBid ? Number(prevBid.data().amount ?? basePrice) : basePrice,
        countStartedAtMs: Date.now(),
        countPausedProgress: 0,
        isPaused: false,
        resetPulseKey: Number(r.resetPulseKey ?? 0) + 1,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    case 'bidding:sell':
    case 'bidding:unsold':
    case 'lot:finalize': {
      await runTransaction(db, async (tx) => {
        const roomSnap = await tx.get(roomRef);
        if (!roomSnap.exists()) return;
        const r = roomSnap.data();
        if (r.phase !== 'bidding') return;
        const pid = typeof r.currentPlayerId === 'string' ? r.currentPlayerId : null;
        if (!pid) return;
        const playerRef = doc(db, 'liveRooms', cleanCode, 'players', pid);
        const playerSnap = await tx.get(playerRef);
        if (!playerSnap.exists()) return;

        const leadingTeamId = typeof r.leadingTeamId === 'string' ? r.leadingTeamId : null;
        const lotCounter = Number(r.lotCounter ?? 0);

        if (action !== 'bidding:unsold' && leadingTeamId) {
          const teamRef = doc(db, 'liveRooms', cleanCode, 'teams', leadingTeamId);
          const teamSnap = await tx.get(teamRef);
          const winningPrice = Number(r.currentBid ?? 0);
          if (teamSnap.exists()) {
            const remaining = Math.max(0, Number(teamSnap.data().remainingBudget ?? 0) - winningPrice);
            tx.update(teamRef, {
              remainingBudget: remaining,
              updatedAt: serverTimestamp(),
            });
          }
          tx.update(playerRef, {
            status: 'sold',
            soldPrice: winningPrice,
            soldToTeamId: leadingTeamId,
            lotNumber: lotCounter,
            updatedAt: serverTimestamp(),
          });
          tx.update(roomRef, {
            phase: 'sold',
            countStartedAtMs: null,
            countPausedProgress: 0,
            isPaused: false,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(playerRef, {
            status: 'unsold',
            soldPrice: null,
            soldToTeamId: null,
            lotNumber: lotCounter,
            updatedAt: serverTimestamp(),
          });
          tx.update(roomRef, {
            phase: 'unsold',
            countStartedAtMs: null,
            countPausedProgress: 0,
            isPaused: false,
            updatedAt: serverTimestamp(),
          });
        }
      });
      return;
    }

    case 'wheel:return': {
      const [roomSnap, playersSnap] = await Promise.all([
        getDoc(roomRef),
        getDocs(collection(db, 'liveRooms', cleanCode, 'players')),
      ]);
      if (!roomSnap.exists()) return;
      const r = roomSnap.data();
      const remaining = playersSnap.docs.filter((d) => d.data().status === 'available').length;
      const wasSpotlight = r.phase === 'spotlight';
      await updateDoc(roomRef, {
        phase: remaining > 0 ? 'wheel' : 'complete',
        currentPlayerId: null,
        currentBid: 0,
        leadingTeamId: null,
        lotCounter: wasSpotlight ? Math.max(0, Number(r.lotCounter ?? 0) - 1) : Number(r.lotCounter ?? 0),
        countStartedAtMs: null,
        countPausedProgress: 0,
        isPaused: false,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    case 'unsold:requeue': {
      const playersSnap = await getDocs(collection(db, 'liveRooms', cleanCode, 'players'));
      const batch = writeBatch(db);
      for (const d of playersSnap.docs) {
        if (d.data().status === 'unsold') {
          batch.update(d.ref, {
            status: 'available',
            soldPrice: null,
            soldToTeamId: null,
            lotNumber: null,
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.update(roomRef, {
        phase: 'wheel',
        currentPlayerId: null,
        currentBid: 0,
        leadingTeamId: null,
        countStartedAtMs: null,
        countPausedProgress: 0,
        isPaused: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return;
    }

    case 'owner:release': {
      const tid = sanitizeId(payload.teamId, 't');
      await updateDoc(doc(db, 'liveRooms', cleanCode, 'teams', tid), {
        claimed: false,
        ownerDisplayName: null,
        lastSeenAtMs: null,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    case 'auction:reset': {
      const [playersSnap, teamsSnap, bidsSnap] = await Promise.all([
        getDocs(collection(db, 'liveRooms', cleanCode, 'players')),
        getDocs(collection(db, 'liveRooms', cleanCode, 'teams')),
        getDocs(query(collection(db, 'liveRooms', cleanCode, 'bids'), limit(200))),
      ]);
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const d of playersSnap.docs) {
        ops.push((b) =>
          b.update(d.ref, {
            status: 'available',
            soldPrice: null,
            soldToTeamId: null,
            lotNumber: null,
            updatedAt: serverTimestamp(),
          }),
        );
      }
      for (const d of teamsSnap.docs) {
        ops.push((b) =>
          b.update(d.ref, {
            remainingBudget: Number(d.data().startingBudget ?? 1000),
            updatedAt: serverTimestamp(),
          }),
        );
      }
      for (const d of bidsSnap.docs) {
        ops.push((b) => b.delete(d.ref));
      }
      ops.push((b) =>
        b.update(roomRef, {
          phase: 'wheel',
          currentPlayerId: null,
          currentBid: 0,
          leadingTeamId: null,
          lotCounter: 0,
          countStartedAtMs: null,
          countPausedProgress: 0,
          isPaused: false,
          resetPulseKey: 0,
          updatedAt: serverTimestamp(),
        }),
      );
      for (let i = 0; i < ops.length; i += 300) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + 300)) op(batch);
        await batch.commit();
      }
      return;
    }

    case 'state:sync': {
      const settings = sanitizeSettings(payload.settings as AuctionSettings);
      const players = Array.isArray(payload.players) ? (payload.players as Player[]).slice(0, 250) : [];
      const teams = Array.isArray(payload.teams)
        ? (payload.teams as Team[]).slice(0, Math.min(32, settings.maxTeams))
        : [];

      const [existingPlayersSnap, existingTeamsSnap] = await Promise.all([
        getDocs(collection(db, 'liveRooms', cleanCode, 'players')),
        getDocs(collection(db, 'liveRooms', cleanCode, 'teams')),
      ]);

      const existingPlayerIds = new Set(existingPlayersSnap.docs.map((d) => d.id));
      const existingTeamMap = new Map(existingTeamsSnap.docs.map((d) => [d.id, d.data()]));
      const keepPlayerIds = new Set<string>();
      const keepTeamIds = new Set<string>();

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const p of players) {
        const pid = sanitizeId(p.id, 'p');
        keepPlayerIds.add(pid);
        const pRef = doc(db, 'liveRooms', cleanCode, 'players', pid);
        const docData = buildPlayerDoc(hostUid, p);
        if (existingPlayerIds.has(pid)) {
          ops.push((b) => b.update(pRef, docData));
        } else {
          ops.push((b) => b.set(pRef, docData));
        }
      }
      for (const oldPid of existingPlayerIds) {
        if (!keepPlayerIds.has(oldPid)) {
          ops.push((b) => b.delete(doc(db, 'liveRooms', cleanCode, 'players', oldPid)));
        }
      }

      for (const t of teams) {
        const tid = sanitizeId(t.id, 't');
        keepTeamIds.add(tid);
        const tRef = doc(db, 'liveRooms', cleanCode, 'teams', tid);
        const prev = existingTeamMap.get(tid);
        if (prev) {
          // Preserve claimed owner state while host updates team name/budget
          ops.push((b) =>
            b.update(
              tRef,
              buildTeamDoc(
                hostUid,
                t,
                Boolean(prev.claimed),
                typeof prev.ownerDisplayName === 'string' ? prev.ownerDisplayName : null,
              ),
            ),
          );
        } else {
          ops.push((b) => b.set(tRef, buildTeamDoc(hostUid, t, false, null)));
        }
      }
      for (const oldTid of existingTeamMap.keys()) {
        if (!keepTeamIds.has(oldTid)) {
          ops.push((b) => b.delete(doc(db, 'liveRooms', cleanCode, 'teams', oldTid)));
        }
      }

      ops.push((b) =>
        b.update(roomRef, {
          settings,
          playerCount: players.length,
          teamCount: teams.length,
          updatedAt: serverTimestamp(),
        }),
      );

      for (let i = 0; i < ops.length; i += 300) {
        const batch = writeBatch(db);
        for (const op of ops.slice(i, i + 300)) op(batch);
        await batch.commit();
      }
      return;
    }

    default:
      break;
  }
}
