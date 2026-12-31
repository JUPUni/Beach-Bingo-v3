import { useEffect, useMemo, useState } from 'react';
import { address } from '@solana/kit';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import { useWalletAccountTransactionSendingSigner } from '@solana/react';
import { commitSeed, createServerSeed } from '@beach-bingo/engine';
import { Segmented } from '../../games/common.tsx';
import { Badges } from '../../solana/Badges.tsx';
import { rpc, walletClient } from '../../solana/client.ts';
import { sendBudgeted } from '../../solana/computeBudget.ts';
import { ROOM_CU } from '../../solana/computeUnits.ts';
import { CHAIN, CLUSTER, HALLS_ENABLED, WAVE_DUEL_PROGRAM, shortAddress } from '../../solana/config.ts';
import { escrowStep, noteOtherSeed, readEscrows, saveEscrow, type EscrowRecord } from '../../solana/escrowRecords.ts';
import { formatAmount, formatStake } from '../../solana/tokens.ts';
import * as duel from '../../solana/waveDuel.ts';
import * as halls from '../../solana/waveHall.ts';
import * as tok from '../../solana/waveToken.ts';
import { useGame } from '../../state/store.ts';
import { GreenButton } from '../../ui/kit.tsx';
import { toast } from '../../ui/toast.ts';
import type { LiveRoomMachine } from './machine.ts';
import { HALL_CARDS, HALL_PLAYERS } from './protocol.ts';
import { stepCopy, stepIx } from './roomActions.ts';
import { stakeAllowed } from './stakeGate.ts';
import { minutesUntil, useAct, useRoomAccount, useStakeChoices } from './stakeChain.ts';
import { choiceFor, defaultChoice, feeLine, type StakeChoice } from './stakeTokens.ts';
import { VerifySeeker } from './VerifySeeker.tsx';

/**
 * The on-chain side of a staked Wave Rush room (programs/wave_duel): the host opens the escrow
 * with a stake in SOL or a registered token, the guest deposits the same, the machine gates the
 * start on the chain's `ready` state and plays the round with the escrow's entropy, and either
 * player settles by revealing the seed. Devnet only, behind VITE_ENABLE_ONCHAIN_STAKES and
 * VITE_WAVE_DUEL_PROGRAM.
 *
 * The host's picker also opens a hall (2 to 8 players, 1 to 4 cards each at a stake per card);
 * once one exists the room mounts HallStakePanel.tsx instead of this panel. The token picker is
 * the registry's enabled mints plus SOL (stakeTokens.ts); a token round's payouts that could not
 * be delivered stay as credits on the room, which "Claim your share" collects.
 */
type Connected = NonNullable<ReturnType<typeof useConnectedWallet>>;
type Mode = 'duel' | 'hall';
const MODES: readonly Mode[] = ['duel', 'hall'];
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);
const SEATS = range(HALL_PLAYERS.min, HALL_PLAYERS.max);
const CARDS = range(HALL_CARDS.min, HALL_CARDS.max);

/** How long a guest waits with both deposits in before the panel offers to publish its half of the draw. */
const QUIET_MS = 60_000;

export default function StakePanel({ m }: { m: LiveRoomMachine }) {
  const connected = useConnectedWallet(walletClient);
  const openPopup = useGame((s) => s.openPopup);
  // A stake on another program (another build, a crafted peer): this app cannot read or settle it, so no button.
  if (m.stake && m.stake.program !== WAVE_DUEL_PROGRAM) {
    return (
      <div className="stake">
        <p className="small-note">This stake is on a program this app does not know.</p>
      </div>
    );
  }
  if (m.stake?.kind === 'hall' && !HALLS_ENABLED) {
    return (
      <div className="stake">
        <p className="small-note">Staked tables of more than two are not played in this app.</p>
      </div>
    );
  }
  if (!connected) {
    return (
      <div className="stake">
        <p className="stake__title">{m.stake ? `Staked room · ${formatStake(BigInt(m.stake.lamports), m.stake.mint)} each` : `Play for SOL on ${CLUSTER}`}</p>
        <p className="small-note">
          {m.stake
            ? 'Connect a wallet to deposit the stake and take the seat. The winner takes the pot on chain.'
            : 'Open this room as an escrow: you and your friend each stake the same, in SOL, SKR, USDC, PYUSD or JUP, and the program pays the winner from the revealed seed.'}
        </p>
        <GreenButton tone="blue" onClick={() => openPopup('wallet')}>
          Connect wallet
        </GreenButton>
      </div>
    );
  }
  return <StakeActions m={m} account={connected.account} />;
}

function StakeActions({ m, account }: { m: LiveRoomMachine; account: Connected['account'] }) {
  const signer = useWalletAccountTransactionSendingSigner(account, CHAIN as never);
  const wallet = address(account.address);
  const [busy, act] = useAct();
  const { config, choices } = useStakeChoices();
  const skrReady = useGame((s) => s.skrReady);
  const seekerToken = useGame((s) => s.walletStatus?.seeker ?? null);
  const [choiceKey, setChoiceKey] = useState<string | null>(null);
  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('duel');
  const [seats, setSeats] = useState<number>(4);
  const [hostCards, setHostCards] = useState<number>(1);
  const stake = m.stake;
  const chain = m.chain;
  const { room: onChain, slot, read } = useRoomAccount(m, stake?.room ?? null);

  const choice: StakeChoice = useMemo(() => choices.find((c) => c.key === choiceKey) ?? defaultChoice(choices, skrReady), [choices, choiceKey, skrReady]);
  const stakeAmount = useMemo(() => {
    const picked = presetKey ? choice.presets.find((v) => v.toString() === presetKey) : undefined;
    return picked ?? choice.presets[Math.min(2, choice.presets.length - 1)] ?? choice.min;
  }, [choice, presetKey]);
  // After an escrow exists its asset is the stake's, whatever the picker says.
  const staked = stake ? choiceFor(choices, stake.mint ?? null) : null;
  const fmt = (base: bigint) => (staked ? formatAmount(base, staked.decimals, staked.symbol) : formatAmount(base, choice.decimals, choice.symbol));
  const symbolCount = useMemo(() => choices.reduce<Record<string, number>>((n, c) => ({ ...n, [c.symbol]: (n[c.symbol] ?? 0) + 1 }), {}), [choices]);
  const tokenLabel = (key: string) => {
    const c = choices.find((x) => x.key === key)!;
    return (symbolCount[c.symbol] ?? 0) > 1 && c.mint ? `${c.symbol} ${c.mint.slice(0, 4)}` : c.symbol;
  };
  const proof = seekerToken ? { tokenAccount: address(seekerToken.tokenAccount), mint: address(seekerToken.mint) } : null;

  /** This side's secret and stake, stored before the wallet is asked to sign: without it the stake could not be settled after a reload. */
  const keep = (role: EscrowRecord['role'], room: string, seed: string, lamports: string, mint: string | null) => {
    const kept = saveEscrow({ room, program: duel.program(), cluster: CLUSTER, wallet, role, code: m.code, seed, lamports, ...(mint ? { mint } : {}), at: Date.now() });
    if (!kept) throw new Error('This browser cannot keep the key to your stake (private window or full storage). Nothing was sent.');
  };

  const openEscrow = () =>
    stakeAllowed() &&
    act('Escrow opened', async () => {
      const room = await duel.roomAddress(wallet, m.code);
      const announce = () =>
        m.setStake({ kind: 'room', lamports: stakeAmount.toString(), host: wallet, program: duel.program(), room, ...(choice.mint ? { mint: choice.mint } : {}) }, wallet);
      // An earlier tap may have landed after the wait ran out: the escrow is there already.
      const already = await duel.fetchRoom(rpc, room);
      if (already && already.commitment === m.commitment && already.stake === stakeAmount && already.mint === choice.mint) {
        announce();
        return null;
      }
      keep('host', room, m.hostSeed!, stakeAmount.toString(), choice.mint);
      const ix = choice.entry ? await tok.openRoomTokenIx(wallet, m.code, stakeAmount, m.commitment, choice.entry) : await duel.openRoomIx(wallet, m.code, stakeAmount, m.commitment);
      const sent = await sendBudgeted(rpc, signer, [ix], choice.entry ? ROOM_CU.openToken : ROOM_CU.open);
      announce();
      return sent.signature;
    });

  const openHall = () =>
    stakeAllowed() &&
    act('Table opened', async () => {
      const ix = choice.entry
        ? await tok.openHallTokenIx(wallet, m.code, stakeAmount, seats, hostCards, m.commitment, choice.entry)
        : await halls.openHallIx(wallet, m.code, stakeAmount, seats, hostCards, m.commitment);
      const sent = await duel.send(rpc, signer, [ix]);
      const lamports = stakeAmount.toString();
      m.setStake(
        { kind: 'hall', lamports, stakePerCard: lamports, maxPlayers: seats, host: wallet, program: duel.program(), room: await halls.hallAddress(wallet, m.code), ...(choice.mint ? { mint: choice.mint } : {}) },
        wallet,
        hostCards,
      );
      return sent.signature;
    });

  /** The escrow as it stands right now; every write starts from a fresh read. */
  const current = async (): Promise<duel.RoomAccount | null> => (stake ? duel.fetchRoom(rpc, address(stake.room)) : null);

  const takeSeat = () =>
    stakeAllowed() &&
    act('Seat taken', async () => {
      const room = await current();
      if (!room || room.state !== 'open') throw new Error('The escrow is not open any more');
      // What this screen showed is what gets signed; the program holds the room to the same terms when the join lands.
      if (room.stake !== BigInt(stake!.lamports) || room.commitment !== m.commitment || room.host !== stake!.host || (room.mint ?? undefined) !== stake!.mint) {
        throw new Error('This escrow is not the one your friend announced. Nothing was sent.');
      }
      const seed = createServerSeed();
      keep('guest', room.address, seed, stake!.lamports, room.mint);
      const sent = await sendBudgeted(rpc, signer, [room.mint ? await tok.joinRoomTokenIx(wallet, room, seed) : await duel.joinRoomIx(wallet, room, seed)], room.mint ? ROOM_CU.joinToken : ROOM_CU.join);
      m.seatTaken(wallet, 1, seed);
      await read().catch(() => undefined);
      return sent.signature;
    });

  // A deposit that landed after the wait ran out, or before a reload: take the seat it bought.
  const guestCommitment = onChain?.guest === wallet ? onChain.guestCommitment : null;
  useEffect(() => {
    if (m.host || m.myWallet || !stake || !guestCommitment) return;
    const mine = readEscrows().find((r) => r.room === stake.room && r.role === 'guest' && commitSeed(r.seed) === guestCommitment);
    if (mine) m.seatTaken(wallet, 1, mine.seed);
  }, [m, m.myWallet, stake, guestCommitment, wallet]);

  // With the other side's half stored too, this device can settle by itself later.
  const theirs = m.host ? m.guestSeed : m.revealedSeed;
  useEffect(() => {
    if (stake && theirs) noteOtherSeed(stake.room, theirs);
  }, [stake, theirs]);

  /** My record of this stake, as the escrow stands: what I can do about it now. */
  const mySeed = m.host ? m.hostSeed : m.guestSeed;
  const mine: EscrowRecord | null =
    stake && m.myWallet === wallet && mySeed
      ? { room: stake.room, program: stake.program, cluster: CLUSTER, wallet, role: m.host ? 'host' : 'guest', code: m.code, seed: mySeed, ...(theirs ? { otherSeed: theirs } : {}), lamports: stake.lamports, at: 0 }
      : null;
  const step = mine && onChain && slot !== null ? escrowStep(mine, onChain, slot) : null;

  /** Do what the escrow allows this side right now; every write starts from a fresh read. */
  const doStep = (label: string) =>
    act(label, async () => {
      if (!mine) return null;
      const { rooms, slot: at } = await duel.fetchRooms(rpc, [address(mine.room)]);
      const room = rooms[0] ?? null;
      const now = escrowStep(mine, room, at);
      if (!room || now.kind === 'gone') {
        if (m.status === 'lobby' && m.host) m.clearStake();
        else m.settled('closed');
        toast('Already closed on chain');
        return null;
      }
      const todo = await stepIx(room, now, wallet);
      if (!todo) return null;
      const sent = await sendBudgeted(rpc, signer, [todo.ix], todo.units);
      if (now.kind === 'cancel') m.clearStake();
      else if (now.kind === 'settle' || now.kind === 'claim') m.settled(sent.signature);
      await read().catch(() => undefined);
      return sent.signature;
    });

  const proveSeeker = () =>
    act('Seeker verified', async () => {
      const room = await current();
      if (!room || !proof) return null;
      const sent = await sendBudgeted(rpc, signer, [await tok.proveSeekerRoomIx(room, proof)], ROOM_CU.prove);
      await read().catch(() => undefined);
      return sent.signature;
    });

  const link = (signature: string) =>
    signature === 'closed' ? null : (
      <a href={duel.explorerUrl(signature, CLUSTER)} target="_blank" rel="noopener noreferrer">
        view on the explorer
      </a>
    );
  const pct = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

  const ready = chain?.kind === 'room' && chain.state === 'ready' && m.status === 'lobby';
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => setQuiet(true), QUIET_MS);
    return () => {
      window.clearTimeout(id);
      setQuiet(false);
    };
  }, [ready]);

  /* ---------- Before an escrow exists: the host picks an asset and a stake, as a duel or a hall ---------- */
  if (!stake) {
    if (!m.host || m.status !== 'lobby') return null;
    const hall = HALLS_ENABLED && mode === 'hall';
    const fee = config ? feeLine(choice, false) : 'reading the fee…';
    return (
      <div className="stake">
        <p className="stake__title">Play for {choice.symbol} on {CLUSTER}</p>
        {HALLS_ENABLED && <Segmented options={MODES} value={mode} onChange={setMode} render={(v) => (v === 'duel' ? 'Duel (1v1)' : 'Hall')} disabled={busy !== null} />}
        {choices.length > 1 && (
          <div className="stake__row">
            <span>Token</span>
            <Segmented
              options={choices.map((c) => c.key)}
              value={choice.key}
              onChange={(k) => {
                setChoiceKey(k);
                setPresetKey(null);
              }}
              render={tokenLabel}
              disabled={busy !== null}
            />
          </div>
        )}
        <Segmented options={choice.presets.map((v) => v.toString())} value={stakeAmount.toString()} onChange={setPresetKey} render={(v) => fmt(BigInt(v))} disabled={busy !== null} />
        {hall && (
          <>
            <div className="stake__row">
              <span>Seats</span>
              <Segmented options={SEATS} value={seats} onChange={setSeats} disabled={busy !== null} />
            </div>
            <div className="stake__row">
              <span>My cards</span>
              <Segmented options={CARDS} value={hostCards} onChange={setHostCards} disabled={busy !== null} />
            </div>
          </>
        )}
        <p className="small-note">
          {hall
            ? `Up to ${seats} players with 1 to 4 cards each at ${fmt(stakeAmount)} a card. A guest locks the table, you start, and every card full on the winning ball takes an equal share of the pot. ${fee}.`
            : `You and your friend each stake the same. The program pays the winner from the revealed seed; a tie splits the pot. ${fee}.`}
          {seekerToken ? ` Verify your Seeker once the table is open and the fee drops to ${pct(choice.seekerFeeBps)}.` : ''} Wallet {shortAddress(wallet)}.
        </p>
        <Badges />
        <GreenButton tone="gold" disabled={busy !== null || config?.paused} onClick={hall ? openHall : openEscrow}>
          {busy ?? (hall ? `Open a table · ${hostCards} card${hostCards > 1 ? 's' : ''} · ${fmt(stakeAmount * BigInt(hostCards))}` : `Open escrow · ${fmt(stakeAmount)}`)}
        </GreenButton>
      </div>
    );
  }

  /* ---------- An escrow exists ---------- */
  const amount = fmt(BigInt(stake.lamports));
  const state = chain?.kind === 'room' ? chain.state : 'reading';
  const iAmSeated = m.myWallet !== null;
  const minutesLeft = step?.kind === 'wait' && step.until !== undefined && slot !== null ? minutesUntil(step.until - slot) : null;
  const copy = step ? stepCopy(step, minutesLeft) : null;
  /** Both deposits are in and the round is not moving: a guest whose host is quiet, or a host whose guest never sent its half. */
  const stuck = state === 'ready' && !onChain?.settled && iAmSeated && m.status !== 'finished' && (m.status === 'error' || m.hostLeft || (m.status === 'lobby' && quiet));
  const feeNow = onChain ? `${feeLine({ symbol: staked?.symbol ?? 'SOL', feeBps: onChain.feeBps, seekerFeeBps: onChain.feeBps }, onChain.seeker)}` : 'reading the fee…';
  const myCredit = onChain?.settled ? (onChain.host === wallet ? onChain.credits[0] : onChain.guest === wallet ? onChain.credits[1] : 0n) : 0n;
  const othersCredit = onChain?.settled ? onChain.credits[0] + onChain.credits[1] + onChain.treasuryCredit - myCredit : 0n;

  return (
    <div className="stake">
      <p className="stake__title">
        Escrow {shortAddress(stake.room)} · {amount} each · {onChain?.settled ? 'settled' : state}
      </p>
      {m.status === 'lobby' && m.host && state === 'open' && (
        <>
          <p className="small-note">
            Waiting for your friend's deposit. Share the code; they will see this stake in their lobby. {feeNow}.
          </p>
          <VerifySeeker proved={onChain?.seeker ?? false} available={!!proof} busy={busy !== null} onProve={proveSeeker} />
          <GreenButton tone="red" disabled={busy !== null} onClick={() => doStep('Escrow cancelled')}>
            {busy ?? 'Cancel and take my stake back'}
          </GreenButton>
        </>
      )}
      {m.status === 'lobby' && m.host && state === 'ready' && (
        <p className="small-note">
          {m.roundEntropy ? 'Both deposits are in. Start when you are ready; the round plays on both screens and settles on chain.' : "Both deposits are in. Waiting for your friend's half of the draw."} {feeNow}.
        </p>
      )}
      {m.status === 'lobby' && !m.host && !iAmSeated && (
        <>
          <p className="small-note">
            {state === 'open' ? `Deposit ${amount} to take the seat. ${feeNow}.` : state === 'ready' ? 'The seat is taken by another wallet.' : 'The escrow is not open.'}
          </p>
          <GreenButton tone="gold" disabled={busy !== null || state !== 'open'} onClick={takeSeat}>
            {busy ?? `Deposit ${amount} and play`}
          </GreenButton>
        </>
      )}
      {m.status === 'lobby' && !m.host && iAmSeated && <p className="small-note">Your deposit is in ✓ — waiting for {m.hostName} to start.</p>}

      {m.status === 'finished' && (
        <>
          <p className="small-note">
            {m.iWon ? 'Your card finished first: the pot is yours.' : 'Your friend finished first: the pot is theirs.'} Settling gives both seeds to the program, which replays
            the round and pays. Either player can do it.
          </p>
          {m.settleTx ? (
            <p className="small-note">Settled ✓ {link(m.settleTx)}</p>
          ) : (
            <GreenButton tone="gold" disabled={busy !== null || state === 'closed' || onChain?.settled} onClick={() => doStep('Settled on chain')}>
              {busy ?? (state === 'closed' || onChain?.settled ? 'Settled by the other player' : 'Settle on chain')}
            </GreenButton>
          )}
        </>
      )}

      {onChain?.settled && (
        <>
          {myCredit > 0n ? (
            <>
              <p className="small-note">Your share of {fmt(myCredit)} is waiting on the escrow: your token account could not be paid at settlement. Claim it to any account of yours for this token.</p>
              <GreenButton tone="gold" disabled={busy !== null} onClick={() => doStep('Share claimed')}>
                {busy ?? `Claim your share · ${fmt(myCredit)}`}
              </GreenButton>
            </>
          ) : othersCredit > 0n ? (
            <p className="small-note">Settled; a share for another account is still waiting to be claimed, then the escrow closes.</p>
          ) : null}
        </>
      )}

      {stuck && copy && (
        <>
          <p className="small-note">
            {m.host ? "Your friend's app has not sent its half of the draw yet." : 'Both deposits are in, but the round has not started.'} {copy.note} You can also do this later from the Wallet window.
          </p>
          {copy.button && (
            <GreenButton tone="gold" disabled={busy !== null} onClick={() => doStep(copy.done)}>
              {busy ?? copy.button}
            </GreenButton>
          )}
        </>
      )}
      {m.settleTx && m.status !== 'finished' && <p className="small-note">Done ✓ {link(m.settleTx)}</p>}
      <Badges provedThisRound={onChain?.seeker ?? false} />
    </div>
  );
}
