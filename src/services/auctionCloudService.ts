import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AuctionPhase,
  AuctionSettings,
  AuctionState,
  BidEntry,
  CurrencyConfig,
  Player,
  Team,
} from '../types';

export interface CloudAuctionSummary {
  id: string;
  ownerId: string;
  title: string;
  sport: string;
  phase: AuctionPhase;
  status: 'active' | 'archived';
  currency: CurrencyConfig;
  playerCount: number;
  teamCount: number;
  soldCount: number;
  unsoldCount: number;
  totalSpend: number;
  lotCounter: number;
  roomCode?: string | null;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface AuctionPageResult {
  items: CloudAuctionSummary[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

function clampStr(value: string, maxLen: number, fallback: string): string {
  const trimmed = String(value ?? '').trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : fallback;
}

function clampNum(value: number, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 120);
  if (cleaned.length >= 1 && SAFE_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeColor(raw: string): string {
  return /^#[0-9A-Fa-f]{6}$/.test(raw) ? raw : '#047857';
}

function sanitizeCode(raw: string): string {
  const cleaned = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  return cleaned.length > 0 ? cleaned : 'TM';
}

function sanitizeCurrency(cur: CurrencyConfig): CurrencyConfig {
  return {
    mode: cur.mode === 'custom' ? 'custom' : 'world',
    code: clampStr(cur.code, 10, 'USD').toUpperCase(),
    name: clampStr(cur.name, 40, 'US Dollar'),
    symbol: String(cur.symbol ?? '$').slice(0, 8),
    position: cur.position === 'suffix' ? 'suffix' : 'prefix',
    decimals: cur.decimals === 2 ? 2 : 0,
    compact: Boolean(cur.compact),
  };
}

function buildAuctionMetaPayload(
  uid: string,
  state: AuctionState,
  roomCode: string | null,
  status: 'active' | 'archived' = 'active',
) {
  const soldPlayers = state.players.filter((p) => p.status === 'sold');
  const unsoldPlayers = state.players.filter((p) => p.status === 'unsold');
  const totalSpend = soldPlayers.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);

  return {
    ownerId: uid,
    title: clampStr(state.settings.title, 80, 'Live Sports Auction'),
    sport: clampStr(state.settings.sport, 30, 'Cricket'),
    phase: state.phase === 'spinning' ? 'wheel' : state.phase,
    defaultBasePrice: clampNum(state.settings.defaultBasePrice, 0, 1_000_000_000, 0),
    bidIncrement: clampNum(state.settings.bidIncrement, 1, 1_000_000_000, 100),
    countStepSeconds: clampNum(state.settings.countStepSeconds, 1, 15, 2.5),
    maxSquadSize: Math.floor(clampNum(state.settings.maxSquadSize, 0, 100, 0)),
    maxTeams: Math.floor(clampNum(state.settings.maxTeams ?? 8, 2, 32, 8)),
    defaultTeamBudget: clampNum(state.settings.defaultTeamBudget ?? 5000, 1, 10_000_000_000, 5000),
    allowOwnerSelfRegister: state.settings.allowOwnerSelfRegister !== false,
    autoStartAfterSpin: Boolean(state.settings.autoStartAfterSpin),
    soundEnabled: Boolean(state.settings.soundEnabled),
    currency: sanitizeCurrency(state.settings.currency),
    playerCount: Math.min(5000, state.players.length),
    teamCount: Math.min(200, state.teams.length),
    soldCount: Math.min(5000, soldPlayers.length),
    unsoldCount: Math.min(5000, unsoldPlayers.length),
    totalSpend: clampNum(totalSpend, 0, 1_000_000_000_000, 0),
    lotCounter: Math.floor(clampNum(state.lotCounter, 0, 10_000, 0)),
    currentPlayerId: state.currentPlayerId ? sanitizeId(state.currentPlayerId, 'p') : null,
    currentBid: clampNum(state.currentBid, 0, 10_000_000_000, 0),
    leadingTeamId: state.leadingTeamId ? sanitizeId(state.leadingTeamId, 't') : null,
    roomCode: roomCode ? roomCode.toUpperCase().slice(0, 10) : null,
    status,
  };
}

function buildPlayerPayload(uid: string, auctionId: string, p: Player) {
  return {
    ownerId: uid,
    auctionId,
    name: clampStr(p.name, 60, 'Player'),
    role: clampStr(p.role, 40, 'Player'),
    basePrice: clampNum(p.basePrice, 0, 1_000_000_000, 0),
    status: p.status === 'sold' || p.status === 'unsold' ? p.status : 'available',
    soldPrice:
      p.status === 'sold' && typeof p.soldPrice === 'number'
        ? clampNum(p.soldPrice, 0, 10_000_000_000, p.basePrice)
        : null,
    soldToTeamId: p.status === 'sold' && p.soldToTeamId ? sanitizeId(p.soldToTeamId, 't') : null,
    lotNumber:
      typeof p.lotNumber === 'number' && Number.isFinite(p.lotNumber)
        ? Math.floor(clampNum(p.lotNumber, 0, 10_000, 0))
        : null,
  };
}

function buildTeamPayload(uid: string, auctionId: string, t: Team) {
  const startingBudget = clampNum(t.startingBudget, 1, 10_000_000_000, 1000);
  const remainingBudget = clampNum(t.remainingBudget, 0, 10_000_000_000, startingBudget);
  return {
    ownerId: uid,
    auctionId,
    name: clampStr(t.name, 50, 'Team'),
    code: sanitizeCode(t.code),
    color: sanitizeColor(t.color),
    startingBudget,
    remainingBudget,
    ownerUid: t.ownerUid ? String(t.ownerUid).slice(0, 128) : null,
  };
}

function tsToMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function mapAuctionSummary(d: QueryDocumentSnapshot, fallbackUid: string): CloudAuctionSummary {
  const data = d.data();
  return {
    id: d.id,
    ownerId: String(data.ownerId ?? fallbackUid),
    title: String(data.title ?? 'Untitled Auction'),
    sport: String(data.sport ?? 'Cricket'),
    phase: (data.phase as AuctionPhase) ?? 'wheel',
    status: data.status === 'archived' ? 'archived' : 'active',
    currency: data.currency as CurrencyConfig,
    playerCount: Number(data.playerCount ?? 0),
    teamCount: Number(data.teamCount ?? 0),
    soldCount: Number(data.soldCount ?? 0),
    unsoldCount: Number(data.unsoldCount ?? 0),
    totalSpend: Number(data.totalSpend ?? 0),
    lotCounter: Number(data.lotCounter ?? 0),
    roomCode: (data.roomCode as string | null) ?? null,
    updatedAtMs: tsToMs(data.updatedAt),
    createdAtMs: tsToMs(data.createdAt),
  };
}

export async function listUserAuctions(
  uid: string,
  pageSize = 20,
  cursor: QueryDocumentSnapshot | null = null,
): Promise<AuctionPageResult> {
  const path = 'auctions';
  const safeLimit = Math.min(100, Math.max(1, pageSize));
  try {
    const baseConstraints = [
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId()),
      limit(safeLimit),
    ];
    const q = cursor
      ? query(collection(db, path), ...baseConstraints, startAfter(cursor))
      : query(collection(db, path), ...baseConstraints);

    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapAuctionSummary(d, uid));
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      items,
      lastDoc,
      hasMore: snap.docs.length === safeLimit,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string })?.code || '';
    if (!cursor && (code === 'failed-precondition' || /requires an index|index/i.test(msg))) {
      try {
        const fallbackQuery = query(
          collection(db, path),
          where('ownerId', '==', uid),
          limit(100),
        );
        const snap = await getDocs(fallbackQuery);
        const sorted = snap.docs
          .map((d) => mapAuctionSummary(d, uid))
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          .slice(0, safeLimit);
        return {
          items: sorted,
          lastDoc: null,
          hasMore: false,
        };
      } catch (fallbackError) {
        handleFirestoreError(fallbackError, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOrSaveFullAuction(
  uid: string,
  auctionId: string | null,
  state: AuctionState,
  roomCode: string | null,
): Promise<string> {
  const id = auctionId
    ? sanitizeId(auctionId, 'auc')
    : `auc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const auctionPath = `auctions/${id}`;

  try {
    const auctionRef = doc(db, 'auctions', id);
    const meta = buildAuctionMetaPayload(uid, state, roomCode, 'active');
    let isBrandNew = !auctionId;

    if (isBrandNew) {
      await setDoc(auctionRef, {
        ...meta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      try {
        await updateDoc(auctionRef, {
          title: meta.title,
          sport: meta.sport,
          defaultBasePrice: meta.defaultBasePrice,
          bidIncrement: meta.bidIncrement,
          countStepSeconds: meta.countStepSeconds,
          maxSquadSize: meta.maxSquadSize,
          maxTeams: meta.maxTeams,
          defaultTeamBudget: meta.defaultTeamBudget,
          allowOwnerSelfRegister: meta.allowOwnerSelfRegister,
          autoStartAfterSpin: meta.autoStartAfterSpin,
          soundEnabled: meta.soundEnabled,
          currency: meta.currency,
          phase: meta.phase,
          playerCount: meta.playerCount,
          teamCount: meta.teamCount,
          soldCount: meta.soldCount,
          unsoldCount: meta.unsoldCount,
          totalSpend: meta.totalSpend,
          lotCounter: meta.lotCounter,
          currentPlayerId: meta.currentPlayerId,
          currentBid: meta.currentBid,
          leadingTeamId: meta.leadingTeamId,
          roomCode: meta.roomCode,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        const uCode = (updateErr as { code?: string })?.code || '';
        const uMsg = updateErr instanceof Error ? updateErr.message : String(updateErr);
        if (uCode === 'not-found' || /no document to update|not-found/i.test(uMsg)) {
          isBrandNew = true;
          await setDoc(auctionRef, {
            ...meta,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          throw updateErr;
        }
      }
    }

    // For existing auctions, read current subcollection docs to upsert and prune removed items.
    // For brand-new auctions, skip the 2 extra reads and create all items directly.
    let existingPlayerIds = new Set<string>();
    let existingTeamIds = new Set<string>();
    if (!isBrandNew) {
      const [existingPlayersSnap, existingTeamsSnap] = await Promise.all([
        getDocs(query(collection(db, 'auctions', id, 'players'), where('ownerId', '==', uid), limit(500))),
        getDocs(query(collection(db, 'auctions', id, 'teams'), where('ownerId', '==', uid), limit(100))),
      ]);
      existingPlayerIds = new Set(existingPlayersSnap.docs.map((d) => d.id));
      existingTeamIds = new Set(existingTeamsSnap.docs.map((d) => d.id));
    }

    const keepPlayerIds = new Set<string>();
    const keepTeamIds = new Set<string>();

    const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    for (const p of state.players.slice(0, 500)) {
      const pid = sanitizeId(p.id, 'p');
      keepPlayerIds.add(pid);
      const pRef = doc(db, 'auctions', id, 'players', pid);
      const payload = buildPlayerPayload(uid, id, p);
      if (existingPlayerIds.has(pid)) {
        operations.push((b) =>
          b.update(pRef, {
            name: payload.name,
            role: payload.role,
            basePrice: payload.basePrice,
            status: payload.status,
            soldPrice: payload.soldPrice,
            soldToTeamId: payload.soldToTeamId,
            lotNumber: payload.lotNumber,
            updatedAt: serverTimestamp(),
          }),
        );
      } else {
        operations.push((b) =>
          b.set(pRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
    }

    for (const oldPid of existingPlayerIds) {
      if (!keepPlayerIds.has(oldPid)) {
        const pRef = doc(db, 'auctions', id, 'players', oldPid);
        operations.push((b) => b.delete(pRef));
      }
    }

    for (const t of state.teams.slice(0, 100)) {
      const tid = sanitizeId(t.id, 't');
      keepTeamIds.add(tid);
      const tRef = doc(db, 'auctions', id, 'teams', tid);
      const payload = buildTeamPayload(uid, id, t);
      if (existingTeamIds.has(tid)) {
        operations.push((b) =>
          b.update(tRef, {
            name: payload.name,
            code: payload.code,
            color: payload.color,
            startingBudget: payload.startingBudget,
            remainingBudget: payload.remainingBudget,
            ownerUid: payload.ownerUid,
            updatedAt: serverTimestamp(),
          }),
        );
      } else {
        operations.push((b) =>
          b.set(tRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
    }

    for (const oldTid of existingTeamIds) {
      if (!keepTeamIds.has(oldTid)) {
        const tRef = doc(db, 'auctions', id, 'teams', oldTid);
        operations.push((b) => b.delete(tRef));
      }
    }

    // Commit in safe chunks of 300 ops (well below Firestore's 500-op batch limit)
    for (let i = 0; i < operations.length; i += 300) {
      const batch = writeBatch(db);
      for (const op of operations.slice(i, i + 300)) {
        op(batch);
      }
      await batch.commit();
    }

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, auctionPath);
  }
}

export async function recordLotOutcomeToCloud(
  uid: string,
  auctionId: string,
  state: AuctionState,
  roomCode: string | null,
  player: Player,
  winningTeam: Team | null,
  winningBidEntry: BidEntry | null,
): Promise<void> {
  const id = sanitizeId(auctionId, 'auc');
  const auctionPath = `auctions/${id}`;
  try {
    const batch = writeBatch(db);
    const auctionRef = doc(db, 'auctions', id);
    const meta = buildAuctionMetaPayload(uid, state, roomCode, 'active');
    batch.update(auctionRef, {
      phase: meta.phase,
      playerCount: meta.playerCount,
      teamCount: meta.teamCount,
      soldCount: meta.soldCount,
      unsoldCount: meta.unsoldCount,
      totalSpend: meta.totalSpend,
      lotCounter: meta.lotCounter,
      currentPlayerId: meta.currentPlayerId,
      currentBid: meta.currentBid,
      leadingTeamId: meta.leadingTeamId,
      roomCode: meta.roomCode,
      updatedAt: serverTimestamp(),
    });

    const pid = sanitizeId(player.id, 'p');
    const pRef = doc(db, 'auctions', id, 'players', pid);
    const pPayload = buildPlayerPayload(uid, id, player);
    batch.update(pRef, {
      status: pPayload.status,
      soldPrice: pPayload.soldPrice,
      soldToTeamId: pPayload.soldToTeamId,
      lotNumber: pPayload.lotNumber,
      updatedAt: serverTimestamp(),
    });

    if (winningTeam) {
      const tid = sanitizeId(winningTeam.id, 't');
      const tRef = doc(db, 'auctions', id, 'teams', tid);
      batch.update(tRef, {
        remainingBudget: clampNum(winningTeam.remainingBudget, 0, 10_000_000_000, 0),
        updatedAt: serverTimestamp(),
      });
    }

    if (winningBidEntry && winningTeam) {
      const bidId = sanitizeId(winningBidEntry.id, 'bid');
      const bidRef = doc(db, 'auctions', id, 'bids', bidId);
      batch.set(bidRef, {
        ownerId: uid,
        auctionId: id,
        playerId: pid,
        teamId: sanitizeId(winningTeam.id, 't'),
        teamName: clampStr(winningBidEntry.teamName, 50, winningTeam.name),
        teamCode: sanitizeCode(winningBidEntry.teamCode),
        teamColor: sanitizeColor(winningBidEntry.teamColor),
        amount: clampNum(winningBidEntry.amount, 0, 10_000_000_000, 0),
        lotNumber: Math.floor(clampNum(state.lotCounter, 0, 10_000, 0)),
        resetFromCount: Math.floor(clampNum(winningBidEntry.resetFromCount, 0, 3, 0)),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found' || /no document to update|not-found/i.test(msg)) {
      await createOrSaveFullAuction(uid, id, state, roomCode);
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, auctionPath);
  }
}

export async function loadAuctionFromCloud(
  uid: string,
  auctionId: string,
): Promise<{ state: AuctionState; roomCode: string | null; status: 'active' | 'archived' }> {
  const id = sanitizeId(auctionId, 'auc');
  const auctionPath = `auctions/${id}`;
  try {
    const auctionSnap = await getDoc(doc(db, 'auctions', id));
    if (!auctionSnap.exists()) {
      throw new Error('Auction not found.');
    }
    const data = auctionSnap.data();

    const [playersSnap, teamsSnap] = await Promise.all([
      getDocs(query(collection(db, 'auctions', id, 'players'), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, 'auctions', id, 'teams'), where('ownerId', '==', uid), limit(100))),
    ]);

    const players: Player[] = playersSnap.docs.map((d) => {
      const p = d.data();
      const player: Player = {
        id: d.id,
        name: String(p.name ?? 'Player'),
        role: String(p.role ?? 'Player'),
        basePrice: Number(p.basePrice ?? 0),
        status: p.status === 'sold' || p.status === 'unsold' ? p.status : 'available',
      };
      if (player.status === 'sold' && typeof p.soldPrice === 'number') {
        player.soldPrice = p.soldPrice;
      }
      if (player.status === 'sold' && typeof p.soldToTeamId === 'string') {
        player.soldToTeamId = p.soldToTeamId;
      }
      if (typeof p.lotNumber === 'number') {
        player.lotNumber = p.lotNumber;
      }
      return player;
    });

    const teams: Team[] = teamsSnap.docs.map((d) => {
      const t = d.data();
      return {
        id: d.id,
        name: String(t.name ?? 'Team'),
        code: String(t.code ?? 'TM'),
        color: String(t.color ?? '#047857'),
        startingBudget: Number(t.startingBudget ?? 1000),
        remainingBudget: Number(t.remainingBudget ?? 0),
        ...(typeof t.ownerUid === 'string' && t.ownerUid ? { ownerUid: t.ownerUid } : {}),
      };
    });

    const settings: AuctionSettings = {
      title: String(data.title ?? 'Live Sports Auction'),
      sport: String(data.sport ?? 'Cricket'),
      defaultBasePrice: Number(data.defaultBasePrice ?? 500),
      bidIncrement: Number(data.bidIncrement ?? 100),
      countStepSeconds: Number(data.countStepSeconds ?? 2.5),
      maxSquadSize: Number(data.maxSquadSize ?? 0),
      maxTeams: Number(data.maxTeams ?? 8),
      defaultTeamBudget: Number(data.defaultTeamBudget ?? 5000),
      allowOwnerSelfRegister: data.allowOwnerSelfRegister !== false,
      autoStartAfterSpin: Boolean(data.autoStartAfterSpin),
      soundEnabled: data.soundEnabled !== false,
      currency: data.currency as CurrencyConfig,
    };

    const rawPhase = (data.phase as AuctionPhase) ?? 'wheel';
    const safePhase: AuctionPhase = rawPhase === 'spinning' ? 'wheel' : rawPhase;

    return {
      state: {
        settings,
        players,
        teams,
        phase: safePhase,
        currentPlayerId: typeof data.currentPlayerId === 'string' ? data.currentPlayerId : null,
        currentBid: Number(data.currentBid ?? 0),
        leadingTeamId: typeof data.leadingTeamId === 'string' ? data.leadingTeamId : null,
        bidHistory: [],
        lotCounter: Number(data.lotCounter ?? 0),
      },
      roomCode: typeof data.roomCode === 'string' ? data.roomCode : null,
      status: data.status === 'archived' ? 'archived' : 'active',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, auctionPath);
  }
}

export async function archiveAuctionInCloud(auctionId: string): Promise<void> {
  const id = sanitizeId(auctionId, 'auc');
  const auctionPath = `auctions/${id}`;
  try {
    await updateDoc(doc(db, 'auctions', id), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, auctionPath);
  }
}

export async function deleteAuctionFromCloud(uid: string, auctionId: string): Promise<void> {
  const id = sanitizeId(auctionId, 'auc');
  const auctionPath = `auctions/${id}`;
  try {
    const [playersSnap, teamsSnap, bidsSnap] = await Promise.all([
      getDocs(query(collection(db, 'auctions', id, 'players'), where('ownerId', '==', uid), limit(500))),
      getDocs(query(collection(db, 'auctions', id, 'teams'), where('ownerId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'auctions', id, 'bids'), where('ownerId', '==', uid), limit(500))),
    ]);

    const refs = [
      ...playersSnap.docs.map((d) => d.ref),
      ...teamsSnap.docs.map((d) => d.ref),
      ...bidsSnap.docs.map((d) => d.ref),
    ];

    for (let i = 0; i < refs.length; i += 350) {
      const batch = writeBatch(db);
      for (const r of refs.slice(i, i + 350)) {
        batch.delete(r);
      }
      await batch.commit();
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'auctions', id));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, auctionPath);
  }
}

export interface OwnerJoinedTeamRecord {
  roomCode: string;
  auctionTitle: string;
  teamId: string;
  teamName: string;
  teamCode: string;
  teamColor: string;
  startingBudget: number;
  updatedAtMs: number;
}

export async function saveOwnerJoinedTeam(
  uid: string,
  record: {
    roomCode: string;
    auctionTitle: string;
    teamId: string;
    teamName: string;
    teamCode: string;
    teamColor: string;
    startingBudget: number;
  },
): Promise<void> {
  const safeRoom = String(record.roomCode ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
  if (!safeRoom) return;
  const path = `users/${uid}/joinedTeams/${safeRoom}`;
  try {
    const ref = doc(db, 'users', uid, 'joinedTeams', safeRoom);
    const snap = await getDoc(ref);
    const payload = {
      auctionTitle: clampStr(record.auctionTitle, 80, 'Live Sports Auction'),
      teamId: sanitizeId(record.teamId, 't'),
      teamName: clampStr(record.teamName, 50, 'Team'),
      teamCode: sanitizeCode(record.teamCode),
      teamColor: sanitizeColor(record.teamColor),
      startingBudget: clampNum(record.startingBudget, 1, 10_000_000_000, 1000),
    };
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        roomCode: safeRoom,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listOwnerJoinedTeams(uid: string, maxItems = 20): Promise<OwnerJoinedTeamRecord[]> {
  const path = `users/${uid}/joinedTeams`;
  try {
    const q = query(
      collection(db, 'users', uid, 'joinedTeams'),
      orderBy('updatedAt', 'desc'),
      limit(Math.min(50, Math.max(1, maxItems))),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        roomCode: String(data.roomCode ?? d.id),
        auctionTitle: String(data.auctionTitle ?? 'Live Sports Auction'),
        teamId: String(data.teamId ?? ''),
        teamName: String(data.teamName ?? 'Team'),
        teamCode: String(data.teamCode ?? 'TM'),
        teamColor: String(data.teamColor ?? '#047857'),
        startingBudget: Number(data.startingBudget ?? 1000),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

