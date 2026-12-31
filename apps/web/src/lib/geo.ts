import type { Region } from '../state/store.ts';

/**
 * The region check behind the Coin Shop and the coin tables: one call to `/api/geo` per
 * session (apps/site/api/geo.js reads Vercel's country and region headers; nothing is logged
 * or kept). Anything but a clean answer is "unknown", and unknown fails open: the age
 * declaration stands on its own, so local dev, the devnet build and a flaky network never block
 * play. Only a positive Washington answer closes the shop and the coin tables.
 */
export const UNKNOWN_REGION: Region = { country: null, region: null };

/**
 * Where a real-money stake is refused outright, whatever licence the operator holds: the markets
 * docs/PRODUCTION.md section 3 says to block, and the comprehensively sanctioned countries. ISO
 * 3166-1 codes, as Vercel's header gives them. The coin tables keep their own, narrower rule.
 */
export const STAKE_BLOCKED_COUNTRIES: ReadonlySet<string> = new Set([
  ...['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'GB', 'NL', 'AU', 'FR', 'DE', 'IT', 'ES', 'CA', 'SE', 'DK'],
  ...['CU', 'IR', 'KP', 'SY'],
]);

/**
 * Why a stake cannot be placed from `region`, or null. Unlike the coin tables this fails closed: with
 * real money, not knowing where a player is means no. `strict` is off on devnet, where nothing is real.
 */
export function stakeRegionReason(region: Region | null, strict: boolean): string | null {
  if (region?.country && STAKE_BLOCKED_COUNTRIES.has(region.country)) return 'Staked rooms are not available where you are. Free play with shells is open.';
  if (strict && !region?.country) return 'Staked rooms need to know which country you are in, and that check did not answer. Try again in a moment.';
  return null;
}

let pending: Promise<Region> | null = null;

const field = (x: unknown): string | null => (typeof x === 'string' && /^[A-Z0-9-]{1,8}$/i.test(x) ? x.toUpperCase() : null);

export function lookupRegion(fetcher: typeof fetch = fetch): Promise<Region> {
  if (!pending) {
    pending = (async () => {
      try {
        const res = await fetcher('/api/geo', { cache: 'no-store', headers: { accept: 'application/json' } });
        if (!res.ok || !/json/.test(res.headers.get('content-type') ?? '')) return UNKNOWN_REGION;
        const body = (await res.json()) as { country?: unknown; region?: unknown };
        return { country: field(body.country), region: field(body.region) };
      } catch {
        return UNKNOWN_REGION;
      }
    })();
    // A failed check is not the session's answer: the next one that needs it asks again.
    void pending.then((r) => {
      if (!r.country) pending = null;
    });
  }
  return pending;
}

/** For tests: forget the cached answer. */
export function resetRegionLookup(): void {
  pending = null;
}
