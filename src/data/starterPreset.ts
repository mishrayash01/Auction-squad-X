import { AuctionState } from '../types';

export const TEAM_COLOR_PALETTE = [
  '#047857', // Stadium Emerald
  '#1D4ED8', // Royal Cobalt
  '#B45309', // Championship Amber
  '#BE123C', // Crimson
  '#4338CA', // Deep Indigo
  '#0F766E', // Slate Teal
  '#7E22CE', // Regal Plum
  '#334155', // Graphite Navy
];

export const SPORTS_PRESETS = [
  'Cricket',
  'Football',
  'Basketball',
  'Volleyball',
  'Kabaddi',
  'Badminton',
  'Tennis',
  'Hockey',
  'Esports',
  'Multi-Sport',
];

export function createStarterState(): AuctionState {
  return {
    settings: {
      title: 'Premier Club Draft',
      sport: 'Cricket',
      defaultBasePrice: 500,
      bidIncrement: 100,
      countStepSeconds: 2.5,
      maxSquadSize: 0,
      maxTeams: 8,
      defaultTeamBudget: 5000,
      allowOwnerSelfRegister: true,
      autoStartAfterSpin: false,
      soundEnabled: true,
      currency: {
        mode: 'world',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
        position: 'prefix',
        decimals: 0,
        compact: false,
      },
    },
    players: [
      { id: 'p-1', name: 'Marcus Silva', role: 'All-Rounder', basePrice: 800, status: 'available' },
      { id: 'p-2', name: 'Aarav Mehta', role: 'Top-Order Batter', basePrice: 700, status: 'available' },
      { id: 'p-3', name: 'Liam O’Connor', role: 'Fast Bowler', basePrice: 600, status: 'available' },
      { id: 'p-4', name: 'Tariq Hassan', role: 'Wicketkeeper', basePrice: 500, status: 'available' },
      { id: 'p-5', name: 'Noah Brooks', role: 'Leg Spinner', basePrice: 500, status: 'available' },
      { id: 'p-6', name: 'Rohan Kulkarni', role: 'Power Hitter', basePrice: 650, status: 'available' },
      { id: 'p-7', name: 'Diego Morales', role: 'Pace All-Rounder', basePrice: 550, status: 'available' },
      { id: 'p-8', name: 'Kofi Mensah', role: 'Opening Batter', basePrice: 600, status: 'available' },
    ],
    teams: [
      { id: 't-1', name: 'Harbor Kings', code: 'HBK', color: '#047857', startingBudget: 5000, remainingBudget: 5000 },
      { id: 't-2', name: 'Metro Falcons', code: 'MTF', color: '#1D4ED8', startingBudget: 5000, remainingBudget: 5000 },
      { id: 't-3', name: 'Apex Strikers', code: 'APX', color: '#B45309', startingBudget: 5000, remainingBudget: 5000 },
      { id: 't-4', name: 'Northside Wolves', code: 'NSW', color: '#BE123C', startingBudget: 5000, remainingBudget: 5000 },
    ],
    phase: 'wheel',
    currentPlayerId: null,
    currentBid: 0,
    leadingTeamId: null,
    bidHistory: [],
    lotCounter: 0,
  };
}
