import type { RoomState } from '@beach-bingo/engine';

/** What wins, in the order it is played for: "Line wins 20%, then Two Lines 30%, then Blackout 50%." */
export function stagePrizes(config: RoomState['config']): string {
  const [only, ...more] = config.stages;
  if (only && !more.length) return `The first ${only.pattern.name} wins all the prizes.`;
  return `${config.stages.map((s, i) => `${s.pattern.name} ${i ? '' : 'wins '}${Math.round(s.share * 100)}%`).join(', then ')} of the prizes.`;
}
