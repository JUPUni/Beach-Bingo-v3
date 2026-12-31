import { useCallback, useEffect, useState } from 'react';
import { address } from '@solana/kit';
import { useWalletAccountTransactionSendingSigner } from '@solana/react';
import { rpc } from '../../solana/client.ts';
import { sendBudgeted } from '../../solana/computeBudget.ts';
import { CHAIN, CLUSTER, WAVE_DUEL_PROGRAM } from '../../solana/config.ts';
import { dropEscrow, escrowStep, readEscrows, RECORD_KEEP_MS, type EscrowRecord, type EscrowStep } from '../../solana/escrowRecords.ts';
import { formatStake } from '../../solana/tokens.ts';
import { fetchRooms, type RoomAccount } from '../../solana/waveDuel.ts';
import { GreenButton } from '../../ui/kit.tsx';
import { stepCopy, stepIx } from './roomActions.ts';
import { minutesUntil, useAct } from './stakeChain.ts';

type Account = Parameters<typeof useWalletAccountTransactionSendingSigner>[0];
interface Row {
  record: EscrowRecord;
  room: RoomAccount | null;
  step: EscrowStep;
  slot: bigint;
}

/**
 * Every stake this device still has on chain for the connected wallet, each with its way out. It
 * works without the room it was made in: after a reload, a crash, or a friend who left. No age or
 * region gate here: money may always come back out.
 */
export default function EscrowList({ account }: { account: Account }) {
  const signer = useWalletAccountTransactionSendingSigner(account, CHAIN as never);
  const wallet = address(account.address);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, act] = useAct();

  const read = useCallback(async () => {
    const records = readEscrows().filter((r) => r.wallet === wallet && r.cluster === CLUSTER && r.program === WAVE_DUEL_PROGRAM);
    if (!records.length) return setRows([]);
    const found: Row[] = [];
    for (let i = 0; i < records.length; i += 100) {
      const page = records.slice(i, i + 100);
      const { rooms, slot } = await fetchRooms(rpc, page.map((r) => address(r.room)));
      page.forEach((record, j) => {
        const room = rooms[j] ?? null;
        const step = escrowStep(record, room, slot);
        if (step.kind !== 'gone') found.push({ record, room, step, slot });
        else if (Date.now() - record.at > RECORD_KEEP_MS) dropEscrow(record);
      });
    }
    setRows(found);
  }, [wallet]);

  useEffect(() => {
    const go = () => void read().catch(() => undefined);
    go();
    const id = window.setInterval(go, 15_000);
    return () => window.clearInterval(id);
  }, [read]);

  if (!rows.length) return null;
  return (
    <>
      <div className="divider" />
      <h3>Your open stakes</h3>
      {rows.map(({ record, room, step, slot }) => {
        const copy = stepCopy(step, step.kind === 'wait' && step.until !== undefined ? minutesUntil(step.until - slot) : null);
        return (
          <div className="stake" key={`${record.room}:${record.seed}`}>
            <p className="stake__title">
              Room {record.code} · {formatStake(BigInt(record.lamports), record.mint)} · {record.role === 'host' ? 'you opened it' : 'you joined it'}
            </p>
            <p className="small-note">{copy.note}</p>
            {copy.button && room && (
              <GreenButton
                tone="gold"
                disabled={busy !== null}
                onClick={() =>
                  act(copy.done, async () => {
                    const todo = await stepIx(room, step, wallet);
                    if (!todo) return null;
                    const sent = await sendBudgeted(rpc, signer, [todo.ix], todo.units);
                    await read().catch(() => undefined);
                    return sent.signature;
                  })
                }
              >
                {busy ?? copy.button}
              </GreenButton>
            )}
          </div>
        );
      })}
    </>
  );
}
