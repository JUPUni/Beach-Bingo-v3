import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { grantUpgradeAuthority } from './litesvmSupport.ts';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  generateKeyPair,
  getAddressFromPublicKey,
  lamports,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransaction,
  type Address,
  type Instruction,
} from '@solana/kit';
import { commitSeed, createServerSeed, duelEntropy, rooms } from '@beach-bingo/engine';
import { buildRoom } from '../rooms/live/protocol.ts';
import {
  cancelRoomIx,
  claimTimeoutIx,
  configAddress,
  configureProgram,
  decodeConfig,
  decodeRoom,
  GUEST_TIMEOUT_SLOTS,
  initConfigIx,
  joinRoomIx,
  openRoomIx,
  revealGuestIx,
  roomAddress,
  roomDeadline,
  settleIx,
  TIMEOUT_SLOTS,
  type RoomAccount,
  setConfigIx,
  transferAdminIx,
  type ConfigTerms,
} from './waveDuel.ts';
import { ROOM_CU } from './computeUnits.ts';
import { openHallIx } from './waveHall.ts';

/**
 * The program, run in LiteSVM from the compiled .so: the client's encodings against the real
 * instruction handlers, the money paths, and the promise that matters most: the chain pays the
 * player the engine names when it replays the same seed and entropy.
 *
 * This is the build with staked rooms (`--features rooms`); mainnet's has none, which
 * waveToken.test.ts checks. Build the program first: `programs/wave_duel/build.sh`. Without the .so the suite
 * is skipped, so the rest of the tests run on a machine without the Solana toolchain.
 */
const SO = new URL('../../../../programs/wave_duel/target/deploy/wave_duel_rooms.so', import.meta.url).pathname;
const PROGRAM = '6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH' as Address;
const SOL = 1_000_000_000n;
const STAKE = 100_000_000n; // 0.1 SOL
const FEE_BPS = 500;
const TX_FEE = 5_000n;

interface Wallet {
  keyPair: CryptoKeyPair;
  address: Address;
}

describe.skipIf(!existsSync(SO))('wave_duel on LiteSVM', () => {
  let svm: LiteSVM;
  let admin: Wallet;
  let treasury: Wallet;
  let host: Wallet;
  let guest: Wallet;
  let stranger: Wallet;

  const wallet = async (): Promise<Wallet> => {
    const keyPair = await generateKeyPair();
    return { keyPair, address: await getAddressFromPublicKey(keyPair.publicKey) };
  };
  const balance = (w: Wallet): bigint => svm.getBalance(w.address) ?? 0n;
  const run = async (payer: Wallet, ixs: Instruction[], others: Wallet[] = []) => {
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(payer.address, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: svm.latestBlockhash(), lastValidBlockHeight: 1_000_000n }, m),
      (m) => appendTransactionMessageInstructions(ixs, m),
    );
    const tx = await signTransaction([payer.keyPair, ...others.map((w) => w.keyPair)], compileTransaction(message));
    const result = svm.sendTransaction(tx);
    svm.expireBlockhash();
    return result;
  };
  const ok = async (payer: Wallet, ixs: Instruction[], others: Wallet[] = []) => {
    const result = await run(payer, ixs, others);
    if (result instanceof FailedTransactionMetadata) throw new Error(`${JSON.stringify(result.err())}\n${result.meta().logs().join('\n')}`);
    return result;
  };
  const fails = async (payer: Wallet, ixs: Instruction[], code: string) => {
    const result = await run(payer, ixs);
    expect(result).toBeInstanceOf(FailedTransactionMetadata);
    expect((result as FailedTransactionMetadata).meta().logs().join('\n')).toContain(code);
  };
  /** Print what an instruction used and hold the client's limit to at least 1.3× of it. */
  const cu = (name: string, result: { computeUnitsConsumed(): bigint }, limit: number) => {
    const used = Number(result.computeUnitsConsumed());
    console.log(`${name}: ${used} CU, limit ${limit}`);
    expect(used * 1.3).toBeLessThanOrEqual(limit);
  };
  const readRoom = async (hostWallet: Wallet, code: string): Promise<RoomAccount | null> => {
    const pda = await roomAddress(hostWallet.address, code);
    const account = svm.getAccount(pda);
    return account.exists ? decodeRoom(pda, new Uint8Array(account.data), BigInt(account.lamports)) : null;
  };
  /** What the engine says about this room's round: the winners (0 host, 1 guest). */
  const engineWinners = (room: RoomAccount, serverSeed: string, guestSeed: string): number[] => {
    const state = buildRoom(
      rooms.ROOM_PRESETS.waveRush,
      room.commitment,
      serverSeed,
      [
        { id: 'host', name: 'Host', cards: 1 },
        { id: 'guest', name: 'Guest', cards: 1 },
      ],
      duelEntropy(room.commitment, guestSeed),
    );
    while (state.phase === 'drawing') rooms.drawNext(state);
    return state.wins[0]!.winners.map((w) => (w.playerId === 'host' ? 0 : 1));
  };

  beforeAll(async () => {
    svm = new LiteSVM();
    svm.addProgramFromFile(PROGRAM, SO);
    configureProgram(PROGRAM);
    [admin, treasury, host, guest, stranger] = await Promise.all([wallet(), wallet(), wallet(), wallet(), wallet()]);
    for (const w of [admin, treasury, host, guest, stranger]) svm.airdrop(w.address, lamports(10n * SOL));
    await grantUpgradeAuthority(svm, PROGRAM, admin.address);
  });

  it('admits init_config only from the upgrade authority', async () => {
    await fails(stranger, [await initConfigIx(stranger.address, treasury.address, FEE_BPS)], 'NotAdmin');
  });

  it('initialises the config with a fee and a treasury', async () => {
    await ok(admin, [await initConfigIx(admin.address, treasury.address, FEE_BPS)]);
    const account = svm.getAccount(await configAddress());
    expect(account.exists).toBe(true);
    const config = decodeConfig(new Uint8Array((account as { data: Uint8Array }).data));
    // The fields added for tokens, the Seeker tier and the shop start at their defaults.
    expect(config).toEqual({
      admin: admin.address,
      treasury: treasury.address,
      feeBps: FEE_BPS,
      paused: false,
      pauser: admin.address,
      sgtGroup: '11111111111111111111111111111111',
      packCoins: [5_000, 15_000, 40_000, 100_000],
      seekerDiscountBps: 0,
      solPackPrices: [0n, 0n, 0n, 0n],
      solSeekerFeeBps: FEE_BPS,
    });
  });

  it('hands the admin role to another wallet and back; only the admin of the moment may change the config', async () => {
    const readConfig = async () => {
      const config = decodeConfig(new Uint8Array((svm.getAccount(await configAddress()) as { data: Uint8Array }).data));
      if (!config) throw new Error('no config');
      return config;
    };
    const before = await readConfig();
    const terms: ConfigTerms = {
      feeBps: before.feeBps,
      paused: before.paused,
      pauser: before.pauser,
      sgtGroup: before.sgtGroup,
      packCoins: before.packCoins,
      seekerDiscountBps: before.seekerDiscountBps,
      solPackPrices: before.solPackPrices,
      solSeekerFeeBps: before.solSeekerFeeBps,
    };
    // A stranger cannot take the role; the admin cannot hand it to itself.
    await fails(stranger, [await transferAdminIx(stranger.address, stranger.address)], 'NotAdmin');
    await fails(admin, [await transferAdminIx(admin.address, admin.address)], 'BadConfig');
    await ok(admin, [await transferAdminIx(admin.address, stranger.address)]);
    expect((await readConfig()).admin).toBe(stranger.address);
    // The old admin keeps the pauser role but can no longer write the config (SetConfig's has_one
    // reports Anchor's generic constraint error); the new one can.
    expect((await readConfig()).pauser).toBe(admin.address);
    await fails(admin, [await setConfigIx(admin.address, treasury.address, terms)], 'ConstraintHasOne');
    await ok(stranger, [await setConfigIx(stranger.address, treasury.address, terms)]);
    // And back, so the rest of the suite keeps its admin.
    await ok(stranger, [await transferAdminIx(stranger.address, admin.address)]);
    expect((await readConfig()).admin).toBe(admin.address);
  });

  it('guards the stake range and the code alphabet', async () => {
    await fails(host, [await openRoomIx(host.address, 'ABCDE', 1n, commitSeed(createServerSeed()))], 'StakeOutOfRange');
    await fails(host, [await openRoomIx(host.address, 'ABCD0', STAKE, commitSeed(createServerSeed()))], 'BadCode');
  });

  it('plays a staked round: open, join, settle, and the chain pays whom the engine names', async () => {
    const seed = createServerSeed();
    const commitment = commitSeed(seed);
    const code = 'KRT7W';
    const hostBefore = balance(host);
    await ok(host, [await openRoomIx(host.address, code, STAKE, commitment)]);
    let room = (await readRoom(host, code))!;
    expect(room.state).toBe('open');
    expect(room.host).toBe(host.address);
    expect(room.guest).toBeNull();
    expect(room.stake).toBe(STAKE);
    expect(room.commitment).toBe(commitment);
    expect(room.code).toBe(code);
    expect(room.lamports).toBeGreaterThan(STAKE);
    expect(hostBefore - balance(host)).toBeGreaterThan(STAKE); // stake plus rent plus the fee

    const guestSeed = createServerSeed();
    await fails(host, [await joinRoomIx(host.address, room, guestSeed)], 'SameWallet');
    // The guest signs the terms it saw: any other stake or commitment at this address is refused.
    await fails(guest, [await joinRoomIx(guest.address, { ...room, stake: STAKE / 2n }, guestSeed)], 'TermsChanged');
    await fails(guest, [await joinRoomIx(guest.address, { ...room, commitment: 'cd'.repeat(32) }, guestSeed)], 'TermsChanged');

    const guestBefore = balance(guest);
    cu('join_room', await ok(guest, [await joinRoomIx(guest.address, room, guestSeed)]), ROOM_CU.join);
    room = (await readRoom(host, code))!;
    expect(room.state).toBe('ready');
    expect(room.guest).toBe(guest.address);
    expect(room.guestCommitment).toBe(commitSeed(guestSeed));
    expect(room.entropy).toBeNull(); // nobody can work the round out from the chain yet
    expect(room.joinedSlot).toBeGreaterThan(0n);
    expect(guestBefore - balance(guest)).toBe(STAKE + TX_FEE);

    await fails(host, [await cancelRoomIx(host.address, room.address)], 'NotOpen');
    await fails(stranger, [await settleIx(room, stranger.address, 'ab'.repeat(32), guestSeed)], 'BadReveal');
    await fails(stranger, [await settleIx(room, stranger.address, seed, 'ab'.repeat(32))], 'BadGuestReveal');
    await fails(stranger, [await settleIx(room, stranger.address, seed, null)], 'GuestSeedMissing');
    await fails(stranger, [await settleIx(room, stranger.address, seed, guestSeed, stranger.address)], 'TreasuryMismatch');
    await fails(stranger, [await claimTimeoutIx(room, stranger.address)], 'TooEarly');

    // Anyone may settle with the real seed; a stranger does, so neither player pays for it.
    const before = { host: balance(host), guest: balance(guest), treasury: balance(treasury) };
    const result = await ok(stranger, [await settleIx(room, stranger.address, seed, guestSeed)]);
    cu('settle', result, ROOM_CU.settle);
    expect(result.logs().join('\n')).toContain('Instruction: Settle');
    expect(await readRoom(host, code)).toBeNull();

    const pot = STAKE * 2n;
    const fee = (pot * BigInt(FEE_BPS)) / 10_000n;
    const prize = pot - fee;
    const rent = room.lamports - pot; // the account's rent comes back to the host who paid it
    const gained = {
      host: balance(host) - before.host - rent,
      guest: balance(guest) - before.guest,
      treasury: balance(treasury) - before.treasury,
    };
    const winners = engineWinners(room, seed, guestSeed);
    if (winners.length === 2) {
      expect(gained).toEqual({ host: prize / 2n, guest: prize / 2n, treasury: fee + (prize % 2n) });
    } else if (winners[0] === 0) {
      expect(gained).toEqual({ host: prize, guest: 0n, treasury: fee });
    } else {
      expect(gained).toEqual({ host: 0n, guest: prize, treasury: fee });
    }
  });

  /** A joined 1v1 room and both seeds. */
  const joined = async (code: string) => {
    const seed = createServerSeed();
    const guestSeed = createServerSeed();
    cu('open_room', await ok(host, [await openRoomIx(host.address, code, STAKE, commitSeed(seed))]), ROOM_CU.open);
    await ok(guest, [await joinRoomIx(guest.address, (await readRoom(host, code))!, guestSeed)]);
    return { seed, guestSeed, room: (await readRoom(host, code))! };
  };
  const pot = STAKE * 2n;
  const fee = (pot * BigInt(FEE_BPS)) / 10_000n;

  it('gives the guest the pot when the host never reveals, once the guest published its half', async () => {
    const code = 'TMQUT';
    const { guestSeed, room: before0 } = await joined(code);
    await fails(stranger, [await revealGuestIx(stranger.address, before0.address, 'ab'.repeat(32))], 'BadGuestReveal');
    cu('reveal_guest', await ok(guest, [await revealGuestIx(guest.address, before0.address, guestSeed)]), ROOM_CU.reveal);
    const room = (await readRoom(host, code))!;
    expect(room.entropy).toBe(duelEntropy(room.commitment, guestSeed));
    // Publishing again cannot restart the host's clock.
    await fails(guest, [await revealGuestIx(guest.address, room.address, guestSeed)], 'AlreadyRevealed');
    expect(roomDeadline(room)).toEqual({ winner: 'guest', slot: room.revealedSlot + TIMEOUT_SLOTS });
    await fails(guest, [await claimTimeoutIx(room, guest.address)], 'TooEarly');
    svm.warpToSlot(roomDeadline(room).slot - 1n);
    await fails(guest, [await claimTimeoutIx(room, guest.address)], 'TooEarly');
    svm.warpToSlot(roomDeadline(room).slot + 1n);
    const before = { guest: balance(guest), treasury: balance(treasury) };
    cu('claim_timeout', await ok(guest, [await claimTimeoutIx(room, guest.address)]), ROOM_CU.claim);
    expect(balance(guest) - before.guest).toBe(pot - fee - TX_FEE);
    expect(balance(treasury) - before.treasury).toBe(fee);
    expect(await readRoom(host, code)).toBeNull();
  });

  it('settles with the host seed alone once the guest half is on chain, and pays whom the engine names', async () => {
    const { seed, guestSeed, room: r0 } = await joined('RVADX');
    await ok(guest, [await revealGuestIx(guest.address, r0.address, guestSeed)]);
    const room = (await readRoom(host, 'RVADX'))!;
    const before = { host: balance(host), guest: balance(guest) };
    await ok(stranger, [await settleIx(room, stranger.address, seed, null)]);
    const winners = engineWinners(room, seed, guestSeed);
    const share = (pot - fee) / BigInt(winners.length);
    expect(balance(host) - before.host - (room.lamports - pot)).toBe(winners.includes(0) ? share : 0n);
    expect(balance(guest) - before.guest).toBe(winners.includes(1) ? share : 0n);
  });

  it('gives the host the pot when the guest never publishes its half, and not a slot sooner', async () => {
    const { room } = await joined('GQNEX');
    expect(roomDeadline(room)).toEqual({ winner: 'host', slot: room.joinedSlot + GUEST_TIMEOUT_SLOTS });
    svm.warpToSlot(room.joinedSlot + TIMEOUT_SLOTS + 1n);
    await fails(host, [await claimTimeoutIx(room, host.address)], 'TooEarly');
    svm.warpToSlot(roomDeadline(room).slot + 1n);
    const before = { host: balance(host), guest: balance(guest) };
    await ok(host, [await claimTimeoutIx(room, host.address)]);
    expect(balance(host) - before.host).toBe(pot - fee + (room.lamports - pot) - TX_FEE);
    expect(balance(guest)).toBe(before.guest);
  });

  it('refuses a join signed for a room the host has since reopened on other terms', async () => {
    // The attack: cancel while the guest's join is in flight and reopen the same address, dearer and with a chosen seed.
    const code = 'SWAPX';
    await ok(host, [await openRoomIx(host.address, code, 10_000_000n, commitSeed(createServerSeed()))]);
    const agreed = (await readRoom(host, code))!;
    const join = await joinRoomIx(guest.address, agreed, createServerSeed());
    await ok(host, [await cancelRoomIx(host.address, agreed.address)]);
    await ok(host, [await openRoomIx(host.address, code, SOL, commitSeed(createServerSeed()))]);
    const before = balance(guest);
    await fails(guest, [join], 'TermsChanged');
    expect(before - balance(guest)).toBe(TX_FEE);
    await ok(host, [await cancelRoomIx(host.address, agreed.address)]);
    // Same stake, another seed: refused as well.
    await ok(host, [await openRoomIx(host.address, code, 10_000_000n, commitSeed(createServerSeed()))]);
    await fails(guest, [join], 'TermsChanged');
    await ok(host, [await cancelRoomIx(host.address, agreed.address)]);
  });

  it('lets the host cancel before anyone joins, and nobody else', async () => {
    const code = 'CANCX';
    const before = balance(host);
    await ok(host, [await openRoomIx(host.address, code, STAKE, commitSeed(createServerSeed()))]);
    const room = (await readRoom(host, code))!;
    await fails(stranger, [await cancelRoomIx(stranger.address, room.address)], 'ConstraintHasOne');
    cu('cancel_room', await ok(host, [await cancelRoomIx(host.address, room.address)]), ROOM_CU.cancel);
    expect(await readRoom(host, code)).toBeNull();
    expect(before - balance(host)).toBe(2n * TX_FEE); // two transaction fees, nothing else
  });

  it('is built without halls: the instruction does not exist on mainnet', async () => {
    await fails(host, [await openHallIx(host.address, 'NQHAX', STAKE, 4, 1, commitSeed(createServerSeed()))], 'InstructionFallbackNotFound');
  });
});
