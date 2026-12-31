import { commitSeed } from '@beach-bingo/engine';
import type { RoomAccount } from './waveDuel.ts';
import { roomDeadline } from './waveDuel.ts';

/**
 * This device's record of the 1v1 stakes it has on chain. Written before the wallet is asked to
 * sign and kept until the escrow is gone, so that a reload, a closed tab or a phone call never
 * strands a stake: the secret seed a player needs to settle, or to claim a room the other side left,
 * exists nowhere else. A seed is worth nothing without a stake behind it and is thrown away with it.
 */
export const ESCROW_RECORDS_KEY = 'beach-bingo:escrows';

export interface EscrowRecord {
  /** The Room PDA. */
  room: string;
  program: string;
  cluster: string;
  wallet: string;
  role: 'host' | 'guest';
  code: string;
  /** The seed this side committed to (hex). */
  seed: string;
  /** The other side's seed, once it was heard (hex): with both, this device can settle alone. */
  otherSeed?: string;
  lamports: string;
  mint?: string;
  at: number;
}

export type RecordStorage = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): RecordStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const HEX_64 = /^[0-9a-f]{64}$/;
const isRecord = (r: unknown): r is EscrowRecord => {
  const x = r as Partial<EscrowRecord> | null;
  return (
    !!x &&
    typeof x.room === 'string' &&
    typeof x.program === 'string' &&
    typeof x.cluster === 'string' &&
    typeof x.wallet === 'string' &&
    (x.role === 'host' || x.role === 'guest') &&
    typeof x.code === 'string' &&
    typeof x.seed === 'string' &&
    HEX_64.test(x.seed) &&
    (x.otherSeed === undefined || (typeof x.otherSeed === 'string' && HEX_64.test(x.otherSeed))) &&
    typeof x.lamports === 'string' &&
    /^\d{1,20}$/.test(x.lamports) &&
    (x.mint === undefined || typeof x.mint === 'string') &&
    typeof x.at === 'number'
  );
};

export function readEscrows(storage: RecordStorage | null = browserStorage()): EscrowRecord[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(ESCROW_RECORDS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
}

const write = (records: EscrowRecord[], storage: RecordStorage | null): boolean => {
  if (!storage) return false;
  try {
    const text = JSON.stringify(records);
    storage.setItem(ESCROW_RECORDS_KEY, text);
    return storage.getItem(ESCROW_RECORDS_KEY) === text;
  } catch {
    return false;
  }
};

const same = (a: Pick<EscrowRecord, 'room' | 'seed'>, b: Pick<EscrowRecord, 'room' | 'seed'>) => a.room === b.room && a.seed === b.seed;

/** Keep a record; false when this browser will not store it, and then no stake may be sent. */
export function saveEscrow(record: EscrowRecord, storage: RecordStorage | null = browserStorage()): boolean {
  return write([...readEscrows(storage).filter((r) => !same(r, record)), record], storage);
}

export function noteOtherSeed(room: string, otherSeed: string, storage: RecordStorage | null = browserStorage()): void {
  const records = readEscrows(storage);
  if (records.some((r) => r.room === room && r.otherSeed !== otherSeed)) write(records.map((r) => (r.room === room ? { ...r, otherSeed } : r)), storage);
}

export function dropEscrow(record: Pick<EscrowRecord, 'room' | 'seed'>, storage: RecordStorage | null = browserStorage()): void {
  write(readEscrows(storage).filter((r) => !same(r, record)), storage);
}

/** How long a record outlives an escrow the chain does not show: past any transaction still in flight. */
export const RECORD_GRACE_MS = 10 * 60_000;

/**
 * How long a finished record is kept all the same: one lagging RPC node that shows no account must
 * not cost a player the only copy of the seed.
 */
export const RECORD_KEEP_MS = 30 * 24 * 3_600_000;

export type EscrowStep =
  /** Nothing of this stake is left on chain. */
  | { kind: 'gone' }
  /** The account at this address is another round's, or nothing is on chain yet: look again later. */
  | { kind: 'wait'; reason: 'landing' | 'opponent'; until?: bigint }
  | { kind: 'cancel' }
  | { kind: 'settle'; serverSeed: string; guestSeed: string | null }
  /** Guest: put my seed on chain, which starts the host's last 20 minutes. */
  | { kind: 'reveal'; guestSeed: string }
  | { kind: 'claim' }
  | { kind: 'credit'; index: 0 | 1 };

/**
 * What this side can do now about a stake it has on chain. Pure, so every branch is tested: money
 * that can come back must always have a button.
 */
export function escrowStep(record: EscrowRecord, room: RoomAccount | null, slot: bigint, now = Date.now()): EscrowStep {
  if (!room) return now - record.at > RECORD_GRACE_MS ? { kind: 'gone' } : { kind: 'wait', reason: 'landing' };
  const host = record.role === 'host';
  const commitment = commitSeed(record.seed);
  const mine = host ? room.host === record.wallet && room.commitment === commitment : room.guest === record.wallet && room.guestCommitment === commitment;
  if (!mine) return now - record.at > RECORD_GRACE_MS ? { kind: 'gone' } : { kind: 'wait', reason: 'landing' };
  if (room.settled) return room.credits[host ? 0 : 1] > 0n ? { kind: 'credit', index: host ? 0 : 1 } : { kind: 'gone' };
  if (room.state === 'open') return { kind: 'cancel' };
  const revealed = room.revealedSlot > 0n;
  // Only a seed the chain holds the commitment to: a stale or wrong one would just fail the settlement.
  const otherSeed = record.otherSeed && commitSeed(record.otherSeed) === (host ? room.guestCommitment : room.commitment) ? record.otherSeed : null;
  if (host) {
    if (revealed) return { kind: 'settle', serverSeed: record.seed, guestSeed: null };
    if (otherSeed) return { kind: 'settle', serverSeed: record.seed, guestSeed: otherSeed };
  } else {
    if (otherSeed) return { kind: 'settle', serverSeed: otherSeed, guestSeed: revealed ? null : record.seed };
    if (!revealed) return { kind: 'reveal', guestSeed: record.seed };
  }
  const deadline = roomDeadline(room);
  return slot >= deadline.slot ? { kind: 'claim' } : { kind: 'wait', reason: 'opponent', until: deadline.slot };
}
