import type { RpcTransport } from '@solana/kit';

/** How long an endpoint that failed is left alone before it is tried first again. */
export const COOL_DOWN_MS = 30_000;

/**
 * One transport over several RPC endpoints: each request goes to the first healthy one, and on to
 * the next when it is unreachable, rate-limits (429) or errs (5xx). An answer that is itself a
 * JSON-RPC error is an answer and is not asked twice. Only reads go through here: the wallet sends
 * the transactions, so a repeat never pays twice. The last error is the one reported.
 */
export function failover(transports: readonly RpcTransport[], now: () => number = Date.now): RpcTransport {
  if (transports.length === 1) return transports[0]!;
  const downUntil = transports.map(() => 0);
  return (async (config) => {
    const order = transports.map((_, i) => i).sort((a, b) => Number(downUntil[a]! > now()) - Number(downUntil[b]! > now()) || a - b);
    let last: unknown;
    for (const i of order) {
      try {
        const response = await transports[i]!(config);
        downUntil[i] = 0;
        return response;
      } catch (e) {
        if (config.signal?.aborted) throw e;
        downUntil[i] = now() + COOL_DOWN_MS;
        last = e;
      }
    }
    throw last;
  }) as RpcTransport;
}
