import { KENO_RTP } from './keno.ts';
import { RIPTIDE_LEVELS } from './cashout.ts';
import { ROOM_PRESETS } from './room.ts';
import { tideRtp } from './tidePool.ts';
import { DIG_RTP } from './crabDig.ts';
import { BLITZ_MAX_TARGET, BLITZ_MIN_TARGET, BLITZ_RTP, blitzMultiplier } from './blitz.ts';
import { ROYALE_PAYOUT_RATE } from './royale.ts';

/**
 * Player-facing catalogue of every mode. `wager` modes take a stake; they run on free
 * play-money (COINS) everywhere and only accept on-chain currencies where the
 * compliance layer (geo, age, licensing) allows it — see docs/GAME_MODES.md.
 */
export type ModeKind = 'adventure' | 'house' | 'pvp';

export type ModeId =
  | 'adventure'
  | 'tidePool'
  | 'crabDig'
  | 'blitz'
  | 'lastCastle'
  | 'shellSpin'
  | 'riptide'
  | 'videoBingo'
  | 'keno'
  | 'sunsetHall'
  | 'pierHall'
  | 'waveRush'
  | 'riptideDuel';

export interface ModeInfo {
  id: ModeId;
  name: string;
  tagline: string;
  kind: ModeKind;
  players: string;
  roundTime: string;
  /** RTP for house games, prize-pool share for PvP rooms. */
  returnToPlayer: string;
  wager: boolean;
  volatility: 'none' | 'low' | 'medium' | 'high' | 'extreme';
}

const pct = (x: number) => `${(x * 100).toFixed(x * 100 % 1 === 0 ? 0 : 1)}%`;
const times = (x: number) => `${x.toLocaleString('en-US', { maximumFractionDigits: 2 })}×`;

/** In the order the lists show them: the ones that open the launch come first (docs/GAME_MODES.md). */
export const MODES: readonly ModeInfo[] = [
  {
    id: 'adventure',
    name: 'Beach Adventure',
    tagline: '40 island levels, boosters and stars. Free to play.',
    kind: 'adventure',
    players: 'Solo',
    roundTime: '1–3 min',
    returnToPlayer: 'Free to play',
    wager: false,
    volatility: 'none',
  },
  {
    id: 'riptide',
    name: 'Riptide',
    tagline: 'Every hit pumps the multiplier. Bank it before the shark bites.',
    kind: 'house',
    players: 'Solo',
    roundTime: '10–60 s',
    returnToPlayer: pct(RIPTIDE_LEVELS.calm.rtp),
    wager: true,
    volatility: 'extreme',
  },
  {
    id: 'crabDig',
    name: 'Crab Dig',
    tagline: 'Dig the card square by square, dodge the crabs and bank your winnings.',
    kind: 'house',
    players: 'Solo',
    roundTime: '10–40 s',
    returnToPlayer: pct(DIG_RTP),
    wager: true,
    volatility: 'high',
  },
  {
    id: 'tidePool',
    name: 'Tide Pool',
    tagline: 'Balls splash down on up to 4 cards, and every line pays, up to 10,000×.',
    kind: 'house',
    players: 'Solo',
    roundTime: '5 s',
    returnToPlayer: `≈${pct(Math.min(tideRtp('calm'), tideRtp('choppy'), tideRtp('storm')))}`,
    wager: true,
    volatility: 'high',
  },
  {
    id: 'shellSpin',
    name: 'Shell Spin',
    tagline: 'Slots meet bingo: spin the reels, daub the card, chase all 12 lines.',
    kind: 'house',
    players: 'Solo',
    roundTime: '1 min',
    returnToPlayer: '≈90%',
    wager: true,
    volatility: 'high',
  },
  {
    id: 'blitz',
    name: 'Beach Ball Blitz',
    // The range the slider really pays: the slowest target and the fastest, from the engine's table.
    tagline: `Call how fast your 9 numbers fill up: ${times(blitzMultiplier(BLITZ_MAX_TARGET))} to ${times(Math.floor(blitzMultiplier(BLITZ_MIN_TARGET)))}.`,
    kind: 'house',
    players: 'Solo',
    roundTime: '5 s',
    returnToPlayer: pct(BLITZ_RTP),
    wager: true,
    volatility: 'extreme',
  },
  {
    id: 'videoBingo',
    name: 'Tiki Video Bingo',
    tagline: '4 cards, 30 balls, 13 patterns, then buy extra balls for the big one.',
    kind: 'house',
    players: 'Solo',
    roundTime: '20 s',
    returnToPlayer: '92.3%',
    wager: true,
    volatility: 'medium',
  },
  {
    id: 'keno',
    name: 'Keno Cove',
    tagline: 'Pick up to 10 shells, 10 are drawn. Low, medium or high risk.',
    kind: 'house',
    players: 'Solo',
    roundTime: '5 s',
    returnToPlayer: pct(KENO_RTP),
    wager: true,
    volatility: 'medium',
  },
  {
    id: 'waveRush',
    name: 'Wave Rush',
    tagline: '30-ball speed bingo. A full house every minute.',
    kind: 'pvp',
    players: '2–200',
    roundTime: '45 s',
    returnToPlayer: `${pct(ROOM_PRESETS.waveRush.payoutRate)} of ticket sales`,
    wager: true,
    volatility: 'low',
  },
  {
    id: 'sunsetHall',
    name: 'Sunset Hall',
    tagline: '75-ball room: Line → Two Lines → Blackout, plus a progressive jackpot.',
    kind: 'pvp',
    players: '2–500',
    roundTime: '2–3 min',
    returnToPlayer: `${pct(ROOM_PRESETS.sunsetHall.payoutRate)} of ticket sales`,
    wager: true,
    volatility: 'medium',
  },
  {
    id: 'riptideDuel',
    name: 'Riptide Duel',
    tagline: '1v1, same balls, no auto-daub. First valid BINGO takes the pot.',
    kind: 'pvp',
    players: '2',
    roundTime: '1–2 min',
    returnToPlayer: `${pct(ROOM_PRESETS.riptideDuel.payoutRate)} of the pot`,
    wager: true,
    volatility: 'low',
  },
  {
    id: 'lastCastle',
    name: 'Last Castle Standing',
    tagline: 'Battle-royale bingo: 5-ball waves wash away the bottom half until one castle stands.',
    kind: 'pvp',
    players: '8–64',
    roundTime: '1 min',
    returnToPlayer: `${pct(ROYALE_PAYOUT_RATE)} of buy-ins`,
    wager: true,
    volatility: 'medium',
  },
  {
    id: 'pierHall',
    name: 'Pier Hall',
    tagline: 'Classic UK 90-ball: One Line, Two Lines, Full House.',
    kind: 'pvp',
    players: '2–500',
    roundTime: '3 min',
    returnToPlayer: `${pct(ROOM_PRESETS.pierHall.payoutRate)} of ticket sales`,
    wager: true,
    volatility: 'medium',
  },
];

export function modeInfo(id: ModeId): ModeInfo {
  const mode = MODES.find((m) => m.id === id);
  if (!mode) throw new Error(`unknown mode ${id}`);
  return mode;
}
