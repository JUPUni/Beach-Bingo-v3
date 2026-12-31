import { describe, expect, it, vi } from 'vitest';
import type { RpcTransport } from '@solana/kit';
import { COOL_DOWN_MS, failover } from './rpcFailover.ts';

const good = (name: string) => vi.fn(async () => name) as unknown as RpcTransport & ReturnType<typeof vi.fn>;
const bad = (message: string) =>
  vi.fn(async () => {
    throw new Error(message);
  }) as unknown as RpcTransport & ReturnType<typeof vi.fn>;
const request = { payload: {} };

describe('the RPC failover', () => {
  it('uses the first endpoint while it answers', async () => {
    const [a, b] = [good('a'), good('b')];
    expect(await failover([a, b])(request)).toBe('a');
    expect(b).not.toHaveBeenCalled();
  });

  it('moves on when one fails, leaves it alone for a while, then tries it again', async () => {
    let clock = 1_000;
    const [a, b] = [bad('429'), good('b')];
    const rpc = failover([a, b], () => clock);
    expect(await rpc(request)).toBe('b');
    expect(await rpc(request)).toBe('b');
    expect(a).toHaveBeenCalledTimes(1);
    clock += COOL_DOWN_MS + 1;
    expect(await rpc(request)).toBe('b');
    expect(a).toHaveBeenCalledTimes(2);
  });

  it('reports the last error when none answers, and stops when the caller gave up', async () => {
    await expect(failover([bad('one'), bad('two')])(request)).rejects.toThrow('two');
    const b = good('b');
    const gone = new AbortController();
    gone.abort();
    await expect(failover([bad('one'), b])({ ...request, signal: gone.signal })).rejects.toThrow('one');
    expect(b).not.toHaveBeenCalled();
  });
});
