import { useCallback, useEffect, useRef, useState } from 'react';
import { modeInfo, type ModeId } from '@beach-bingo/engine';
import { TABLE_NAME, useGame, type OpenRound, type Table } from '../state/store.ts';
import { toast } from '../ui/toast.ts';

export const COIN_STAKES = [10, 25, 50, 100, 250, 500, 1000] as const;
/** The smallest entry: what a free-game ticket pays for on a coin table. */
export const BASE_STAKE: number = COIN_STAKES[0];

let rounds = 0;
/** An id for an open round: unique in this page and, by its time, across reloads. */
export const roundId = () => `${Date.now().toString(36)}-${(rounds += 1)}`;

/** Tell the player what a round they walked away from came to; quiet when it came to nothing. */
export function announceClosed(round: OpenRound | null): void {
  if (!round) return;
  const name = modeInfo(round.mode).name;
  if (round.refund && (round.owed > 0 || round.tickets)) {
    toast(`${name}: your ${round.owed > 0 ? `${round.owed.toLocaleString('en-US')} ${TABLE_NAME[round.table]}` : 'free game'} came back`);
  } else if (round.owed > 0) {
    toast(`${name} finished without you: +${round.owed.toLocaleString('en-US')} ${TABLE_NAME[round.table]}`, 'win');
  }
}

/**
 * Stake handling for the house games on either table: limits, cool-off, task tracking. The
 * table is read when the bet is placed and kept for the round, so an extra ball or spin and
 * the prize land on the ledger the stake came from. Between the bet and the prize the round is
 * held in the store (`owe` keeps its worth up to date), and leaving the screen pays it out.
 */
export function useWager(mode: ModeId, initial = 50) {
  const table = useGame((s) => s.table);
  const balance = useGame((s) => s[s.table]);
  const freeGame = useGame((s) => s.table === 'coins' && s.freeGames > 0);
  const recordWin = useGame((s) => s.recordWin);
  const track = useGame((s) => s.track);
  const playedMode = useGame((s) => s.playedMode);
  const openPopup = useGame((s) => s.openPopup);
  const [stake, setStake] = useState<number>(initial);
  const roundTable = useRef<Table>(table);
  const open = useRef<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => playedMode(mode), [mode, playedMode]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (open.current) announceClosed(useGame.getState().closeRound(open.current));
      open.current = null;
    };
  }, []);

  /** Is the screen still there? A round's animation stops when it is not (the store has paid it). */
  const alive = useCallback(() => mounted.current, []);

  /** What the running round pays if the player leaves right now. */
  const owe = useCallback(
    (amount: number) => {
      if (open.current) useGame.getState().holdRound({ id: open.current, mode, table: roundTable.current, owed: amount, refund: false });
    },
    [mode],
  );

  /** Take `amount` from the active table; false (with a toast) if unaffordable or limited. */
  const placeBet = (amount: number): boolean => {
    const s = useGame.getState();
    const t = s.table;
    const blocked = s.wagerBlockedReason(t);
    if (blocked) {
      toast(blocked, 'warn');
      return false;
    }
    if (!s.freeGameCovers(amount, BASE_STAKE, t) && s.balance(t) < amount) {
      if (t === 'shells') {
        // The free path never sees a purchase prompt: shells come from the tide.
        toast('Not enough shells — the tide brings more at the + button', 'warn');
        openPopup('faucet');
      } else {
        toast('Not enough coins', 'warn');
        openPopup('shop');
      }
      return false;
    }
    roundTable.current = t;
    const ticket = s.freeGameCovers(amount, BASE_STAKE, t);
    if (!s.charge(amount, { wager: true, table: t, base: BASE_STAKE })) return false;
    open.current = roundId();
    useGame.getState().holdRound({ id: open.current, mode, table: t, owed: ticket ? 0 : amount, refund: true, ...(ticket ? { tickets: 1 } : {}) });
    return true;
  };

  /** An extra bought inside the round (a ball, a spin), on the round's table. */
  const buyExtra = (price: number, what: string): boolean => {
    const t = roundTable.current;
    if (useGame.getState().charge(price, { wager: true, table: t })) return true;
    toast(`Not enough ${TABLE_NAME[t]} for ${what}`, 'warn');
    return false;
  };

  /** Settle a round: credit winnings (0 allowed) on the round's table and count it for daily tasks. */
  const settle = (payout: number) => {
    const id = open.current;
    open.current = null;
    // Already paid when the screen went away.
    if (!id || useGame.getState().openRound?.id !== id) return;
    recordWin(payout, { table: roundTable.current });
    track('spins');
  };

  /** True when the free-game ticket pays this entry (the base stake on the coins table). */
  const covers = (amount: number) => freeGame && amount === BASE_STAKE;

  return { table, balance, stake, setStake, placeBet, buyExtra, owe, alive, settle, covers };
}

export const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
