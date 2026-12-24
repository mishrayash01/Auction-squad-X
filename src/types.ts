export type PlayerStatus = 'available' | 'sold' | 'unsold';

export interface Player {
  id: string;
  name: string;
  role: string;
  basePrice: number;
  status: PlayerStatus;
  soldPrice?: number;
  soldToTeamId?: string;
  lotNumber?: number;
}

export interface Team {
  id: string;
  name: string;
  code: string;
  color: string;
  startingBudget: number;
  remainingBudget: number;
  ownerUid?: string;
}

export interface CurrencyConfig {
  mode: 'world' | 'custom';
  code: string;
  name: string;
  symbol: string;
  position: 'prefix' | 'suffix';
  decimals: number;
  compact: boolean;
}

export interface BidEntry {
  id: string;
  teamId: string;
  teamName: string;
  teamCode: string;
  teamColor: string;
  amount: number;
  timestamp: number;
  resetFromCount: number;
}

export interface AuctionSettings {
  title: string;
  sport: string;
  defaultBasePrice: number;
  bidIncrement: number;
  countStepSeconds: number; // Seconds per count step (1 -> 2 -> 3)
  maxSquadSize: number; // 0 = unlimited
  maxTeams: number; // 2..32 limit on total teams allowed to join
  defaultTeamBudget: number; // Starting budget assigned to self-registered owner teams
  allowOwnerSelfRegister: boolean; // Allow signed-in owners to register their own team name
  autoStartAfterSpin: boolean;
  soundEnabled: boolean;
  currency: CurrencyConfig;
}

export type AuctionPhase =
  | 'wheel'      // Ready to spin the wheel for the next player
  | 'spinning'   // Wheel is currently spinning
  | 'spotlight'  // Player selected from wheel, waiting to start bidding
  | 'bidding'    // Live auto 1-2-3 countdown bidding active
  | 'sold'       // Hammer fell with a winning team
  | 'unsold'     // Hammer fell with no bids
  | 'complete';  // All players auctioned

export type ActiveTab = 'setup' | 'live' | 'teams' | 'results' | 'history';

export interface AuctionState {
  settings: AuctionSettings;
  players: Player[];
  teams: Team[];
  phase: AuctionPhase;
  currentPlayerId: string | null;
  currentBid: number;
  leadingTeamId: string | null;
  bidHistory: BidEntry[];
  lotCounter: number;
}

export interface TeamPresence {
  teamId: string;
  claimed: boolean;
  connected: boolean;
  ownerDisplayName?: string;
  ownerEmail?: string; // Included only for authenticated host view
}

export interface RoomSnapshot extends AuctionState {
  roomCode: string;
  spectatorCode?: string;
  countProgress: number;
  countStartedAtMs?: number | null;
  countPausedProgress?: number;
  isPaused: boolean;
  resetPulseKey: number;
  serverTime: number;
  presence: TeamPresence[];
  spectatorCount?: number;
  spinTargetPlayerId?: string | null;
  spinNonce?: number;
}

