import { describe, expect, it } from 'vitest';
import type { Address } from '@solana/kit';
import { commitSeed, createServerSeed } from '@beach-bingo/engine';
import { dropEscrow, ESCROW_RECORDS_KEY, escrowStep, noteOtherSeed, readEscrows, RECORD_GRACE_MS, saveEscrow, type EscrowRecord, type RecordStorage } from './escrowRecords.ts';
import { GUEST_TIMEOUT_SLOTS, TIMEOUT_SLOTS, type RoomAccount } from './waveDuel.ts';

const HOST = '2'.repeat(32);
const GUEST = '5'.repeat(32);
const memory = (): RecordStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const hostSeed = createServerSeed();
const guestSeed = createServerSeed();
const record = (role: 'host' | 'guest', extra: Partial<EscrowRecord> = {}): EscrowRecord => ({
  room: '4'.repeat(32),
  program: '3'.repeat(32),
  cluster: 'mainnet',
  wallet: role === 'host' ? HOST : GUEST,
  role,
  code: 'KRT7W',
  seed: role === 'host' ? hostSeed : guestSeed,
  lamports: '10000000',
  at: 1_000,
  ...extra,
});
const room = (extra: Partial<RoomAccount> = {}): RoomAccount => ({
  address: '4'.repeat(32) as Address,
  host: HOST as Address,
  guest: GUEST as Address,
  stake: 10_000_000n,
  commitment: commitSeed(hostSeed),
  guestCommitment: commitSeed(guestSeed),
  code: 'KRT7W',
  state: 'ready',
  settled: false,
  createdSlot: 1n,
  joinedSlot: 100n,
  revealedSlot: 0n,
  entropy: null,
  lamports: 0n,
  feeBps: 500,
  treasury: HOST as Address,
  mint: null,
  tokenProgram: null,
  seeker: false,
  credits: [0n, 0n],
  treasuryCredit: 0n,
  ...extra,
});
const step = (r: EscrowRecord, on: RoomAccount | null, slot = 200n, now = 2_000) => escrowStep(r, on, slot, now);

describe('escrow records', () => {
  it('keeps, completes and forgets a record, and survives a corrupt store', () => {
    const s = memory();
    expect(saveEscrow(record('host'), s)).toBe(true);
    expect(saveEscrow(record('host'), s)).toBe(true); // the same room again replaces itself
    expect(readEscrows(s)).toHaveLength(1);
    noteOtherSeed(record('host').room, guestSeed, s);
    expect(readEscrows(s)[0]!.otherSeed).toBe(guestSeed);
    dropEscrow(record('host'), s);
    expect(readEscrows(s)).toEqual([]);
    s.setItem(ESCROW_RECORDS_KEY, '{nope');
    expect(readEscrows(s)).toEqual([]);
    s.setItem(ESCROW_RECORDS_KEY, JSON.stringify([{ ...record('host'), seed: 'short' }, record('guest')]));
    expect(readEscrows(s)).toEqual([record('guest')]);
  });

  it('says so when the browser will not store it', () => {
    expect(saveEscrow(record('host'), null)).toBe(false);
    expect(saveEscrow(record('host'), { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toBe(false);
  });

  it('gives the host a way out of every state', () => {
    const r = record('host');
    expect(step(r, room({ state: 'open', guest: null, guestCommitment: null, joinedSlot: 0n }))).toEqual({ kind: 'cancel' });
    expect(step(r, room())).toEqual({ kind: 'wait', reason: 'opponent', until: 100n + GUEST_TIMEOUT_SLOTS });
    expect(step(r, room(), 100n + GUEST_TIMEOUT_SLOTS)).toEqual({ kind: 'claim' });
    expect(step({ ...r, otherSeed: guestSeed }, room())).toEqual({ kind: 'settle', serverSeed: hostSeed, guestSeed });
    expect(step({ ...r, otherSeed: 'ef'.repeat(32) }, room())).toMatchObject({ kind: 'wait' }); // not the guest's seed
    expect(step(r, room({ revealedSlot: 150n, entropy: 'ab'.repeat(32) }))).toEqual({ kind: 'settle', serverSeed: hostSeed, guestSeed: null });
    expect(step(r, room({ settled: true, credits: [5n, 0n] }))).toEqual({ kind: 'credit', index: 0 });
  });

  it('gives the guest a way out of every state', () => {
    const r = record('guest');
    expect(step(r, room())).toEqual({ kind: 'reveal', guestSeed });
    const revealed = room({ revealedSlot: 150n, entropy: 'ab'.repeat(32) });
    expect(step(r, revealed)).toEqual({ kind: 'wait', reason: 'opponent', until: 150n + TIMEOUT_SLOTS });
    expect(step(r, revealed, 150n + TIMEOUT_SLOTS)).toEqual({ kind: 'claim' });
    expect(step({ ...r, otherSeed: hostSeed }, room())).toEqual({ kind: 'settle', serverSeed: hostSeed, guestSeed });
    expect(step({ ...r, otherSeed: hostSeed }, revealed)).toEqual({ kind: 'settle', serverSeed: hostSeed, guestSeed: null });
    expect(step(r, room({ settled: true, credits: [0n, 7n] }))).toEqual({ kind: 'credit', index: 1 });
  });

  it('never throws a record away while its transaction may still land', () => {
    const r = record('guest');
    expect(step(r, null)).toEqual({ kind: 'wait', reason: 'landing' });
    expect(step(r, null, 200n, 1_001 + RECORD_GRACE_MS)).toEqual({ kind: 'gone' });
    // The seat went to somebody else, or the host reopened the code on other terms.
    expect(step(r, room({ guest: HOST as Address }))).toEqual({ kind: 'wait', reason: 'landing' });
    expect(step(record('host'), room({ commitment: 'cd'.repeat(32) }), 200n, 1_001 + RECORD_GRACE_MS)).toEqual({ kind: 'gone' });
  });
});
