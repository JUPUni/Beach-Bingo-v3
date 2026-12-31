import { useCallback, useId, useSyncExternalStore } from 'react';
import type { RoomPresetId } from '@beach-bingo/engine';
import { callBall, say, sfx } from '../../lib/audio.ts';
import { logExternalRound } from '../../lib/fair.ts';
import { ONCHAIN_STAKES_ENABLED } from '../../solana/config.ts';
import { playerName, useGame } from '../../state/store.ts';
import { toast } from '../../ui/toast.ts';
import { announceClosed } from '../../games/wager.ts';
import { LiveRoomMachine, type LiveEvent } from './machine.ts';
import { connectRoom } from './net.ts';

interface Snapshot {
  machine: LiveRoomMachine | null;
  tick: number;
}

interface Store {
  snapshot: Snapshot;
  listeners: Set<() => void>;
}

const EMPTY: Snapshot = { machine: null, tick: 0 };
/** One store per mounted screen, keyed by React's id for it; mutated only inside subscriptions. */
const stores = new Map<string, Store>();

/**
 * The live room behind a screen. The machine lives for as long as something is subscribed to it
 * (React's strict-mode double mount opens and leaves a first machine cleanly) and is `null` until
 * the first subscription lands, which is one paint.
 */
export function useLiveRoom(opts: { code: string; host: boolean; preset?: RoomPresetId }): LiveRoomMachine | null {
  const { code, host, preset } = opts;
  const id = useId();
  const subscribe = useCallback(
    (listener: () => void) => {
      let store = stores.get(id);
      if (!store) {
        store = { snapshot: EMPTY, listeners: new Set() };
        stores.set(id, store);
      }
      const s = store;
      s.listeners.add(listener);
      if (!s.snapshot.machine) {
        const machine: LiveRoomMachine = new LiveRoomMachine({
          code,
          host,
          preset,
          // The host's table when the room opens is the room's currency for everyone in it.
          currency: useGame.getState().table,
          // Only a build with staked rooms takes a host's stake; the shop build refuses it.
          acceptStakes: ONCHAIN_STAKES_ENABLED,
          name: playerName(useGame.getState()),
          wallet: {
            blocked: (currency) => {
              const s = useGame.getState();
              if (currency === 'coins' && !s.coinsReady()) return s.coinsBlockedReason() ?? 'Confirm you are 18 or older to play a coin room';
              return s.wagerBlockedReason(currency);
            },
            // One card at the hall's price is a coin-table entry a free-game ticket pays for.
            spend: (amount, currency) => useGame.getState().charge(amount, { wager: true, table: currency, base: machine.config?.cardPrice }),
            refund: (amount, currency) => useGame.getState().refund(amount, { table: currency }),
            win: (amount, currency) => useGame.getState().recordWin(amount, { table: currency }),
            hold: (amount, currency, refund) => {
              const mode = machine.preset;
              if (mode) useGame.getState().holdRound({ id: `live:${id}`, mode, table: currency, owed: amount, refund });
            },
          },
          connect: connectRoom,
          onEvent: (event) => react(machine, event),
        });
        const notify = () => {
          s.snapshot = { machine, tick: s.snapshot.tick + 1 };
          for (const l of s.listeners) l();
        };
        machine.subscribe(notify);
        s.snapshot = { machine, tick: 1 };
        void machine.open();
        queueMicrotask(notify);
      }
      return () => {
        s.listeners.delete(listener);
        if (s.listeners.size === 0) {
          s.snapshot.machine?.leave();
          stores.delete(id);
          // Walked out of a round already dealt: the cards play on for the others, and for you.
          announceClosed(useGame.getState().closeRound(`live:${id}`));
        }
      };
    },
    [id, code, host, preset],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    () => stores.get(id)?.snapshot ?? EMPTY,
    () => EMPTY,
  );
  return snapshot.machine;
}

/** Sounds, toasts and the fairness log for what happens in the room. */
function react(machine: LiveRoomMachine, event: LiveEvent): void {
  const game = useGame.getState();
  switch (event.kind) {
    case 'ball':
      sfx.ball();
      callBall(event.ball, machine.config?.variant ?? '75');
      return;
    case 'stage':
      if (event.mine) {
        sfx.bingo();
        say('Bingo!');
        game.track('bingo');
      } else {
        sfx.win();
      }
      return;
    case 'countdown':
      say('Get ready');
      return;
    case 'drawing':
      say(machine.isDuel ? 'Duel on!' : 'Eyes down!');
      return;
    case 'finished':
      logExternalRound({
        mode: event.record.preset,
        nonce: 0,
        commitment: event.record.commitment,
        // A staked round's client seed is the escrow's entropy; a friends room hashes its roster.
        clientSeed: event.record.entropy ?? event.record.rosterHash,
        serverSeed: event.record.serverSeed,
        room: event.record.code,
        summary: event.record.summary,
      });
      return;
    case 'peer':
      toast(`${event.name} ${event.joined ? 'joined' : 'left'}`);
      return;
    case 'claimed':
      if (event.mine) {
        sfx.bingo();
        toast('BINGO claimed! Checking…', 'win');
      } else {
        sfx.win();
      }
      return;
    case 'coin':
      sfx.coin();
      return;
    case 'toast':
      if (event.tone === 'warn') sfx.miss();
      toast(event.text, event.tone);
      return;
  }
}
