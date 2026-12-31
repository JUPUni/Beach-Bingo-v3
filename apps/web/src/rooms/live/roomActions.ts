import type { Address, Instruction } from '@solana/kit';
import { ROOM_CU } from '../../solana/computeUnits.ts';
import type { EscrowStep } from '../../solana/escrowRecords.ts';
import * as duel from '../../solana/waveDuel.ts';
import * as tok from '../../solana/waveToken.ts';

/** The transaction behind each way out of a 1v1 escrow, SOL or token: what the room and the Wallet window both send. */
export async function stepIx(room: duel.RoomAccount, step: EscrowStep, wallet: Address): Promise<{ ix: Instruction; units: number } | null> {
  const token = room.mint !== null;
  switch (step.kind) {
    case 'cancel':
      return token ? { ix: await tok.cancelRoomTokenIx(room), units: ROOM_CU.cancelToken } : { ix: await duel.cancelRoomIx(wallet, room.address), units: ROOM_CU.cancel };
    case 'settle':
      return token
        ? { ix: await tok.settleTokenIx(room, wallet, step.serverSeed, step.guestSeed), units: ROOM_CU.settleToken }
        : { ix: await duel.settleIx(room, wallet, step.serverSeed, step.guestSeed), units: ROOM_CU.settle };
    case 'claim':
      return token ? { ix: await tok.claimTimeoutTokenIx(room, wallet), units: ROOM_CU.claimToken } : { ix: await duel.claimTimeoutIx(room, wallet), units: ROOM_CU.claim };
    case 'reveal':
      return { ix: await duel.revealGuestIx(wallet, room.address, step.guestSeed), units: ROOM_CU.reveal };
    case 'credit':
      return { ix: await tok.claimCreditIx(room, step.index, wallet), units: ROOM_CU.credit };
    default:
      return null;
  }
}

/** The button and the line that go with each step. */
export function stepCopy(step: EscrowStep, minutesLeft: number | null): { button: string | null; note: string; done: string } {
  switch (step.kind) {
    case 'cancel':
      return { button: 'Cancel and take my stake back', note: 'Nobody has joined, so your whole stake comes back.', done: 'Escrow cancelled' };
    case 'settle':
      return { button: 'Settle on chain', note: 'Both halves of the draw are known: settling pays whoever won the round.', done: 'Settled on chain' };
    case 'claim':
      return { button: 'Claim the pot', note: 'The other player ran out of time, so the pot is yours.', done: 'Pot claimed' };
    case 'reveal':
      return {
        button: 'Publish my half of the draw',
        note: 'If the host has gone quiet, publish your half. The host then has about 20 minutes to finish the round, or the pot is yours.',
        done: 'Your half is on chain',
      };
    case 'credit':
      return { button: 'Claim your share', note: 'Your token account could not be paid at settlement; your share is waiting on the escrow.', done: 'Share claimed' };
    case 'wait':
      return {
        button: null,
        note: step.reason === 'landing' ? 'Looking for this stake on chain.' : `Waiting for the other player. If they never finish, the pot is yours${minutesLeft !== null ? ` in about ${minutesLeft} min` : ' after the deadline'}.`,
        done: '',
      };
    case 'gone':
      return { button: null, note: 'Nothing left on chain.', done: '' };
  }
}
