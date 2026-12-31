/**
 * Compute-unit limits for the staked-room transactions, so a priority fee is priced on what each one
 * needs and not on the 200,000-unit default. Each is at least 1.3× the worst case measured in LiteSVM
 * (waveDuel.test.ts and waveToken.test.ts print the measurements and assert the headroom).
 */
export const ROOM_CU = {
  open: 30_000,
  openToken: 90_000,
  join: 30_000,
  joinToken: 60_000,
  reveal: 15_000,
  settle: 50_000,
  settleToken: 100_000,
  cancel: 20_000,
  cancelToken: 60_000,
  claim: 30_000,
  claimToken: 80_000,
  credit: 80_000,
  prove: 40_000,
} as const;
