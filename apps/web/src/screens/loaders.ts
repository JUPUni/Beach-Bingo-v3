/**
 * The screens that are downloaded when first needed. App makes a lazy component of each; `warm`
 * fetches them ahead of the tap, once the first screen is up and the phone has nothing to do.
 */
export const load = {
  AdventureMap: () => import('./AdventureMap.tsx'),
  AdventureGame: () => import('./AdventureGame.tsx'),
  ModeList: () => import('./ModeList.tsx'),
  TidePool: () => import('../games/TidePool.tsx'),
  Riptide: () => import('../games/Riptide.tsx'),
  CrabDig: () => import('../games/CrabDig.tsx'),
  ShellSpin: () => import('../games/ShellSpin.tsx'),
  VideoBingo: () => import('../games/VideoBingo.tsx'),
  Keno: () => import('../games/Keno.tsx'),
  Blitz: () => import('../games/Blitz.tsx'),
  RoomGame: () => import('../rooms/RoomGame.tsx'),
  LiveRoom: () => import('../rooms/LiveRoom.tsx'),
  Royale: () => import('../rooms/Royale.tsx'),
} as const;

const idle = (fn: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 3000 }) : window.setTimeout(fn, 400));

let warmed = false;
/** Fetch every screen, one after another, the likely ones first. A failure is left for the tap to report. */
export function warm(): void {
  if (warmed) return;
  warmed = true;
  const first: (keyof typeof load)[] = ['ModeList', 'AdventureMap', 'AdventureGame'];
  const rest = (Object.keys(load) as (keyof typeof load)[]).filter((k) => !first.includes(k));
  const queue = [...first, ...rest];
  const next = () => {
    const name = queue.shift();
    if (name) idle(() => void load[name]().then(next, () => undefined));
  };
  next();
}
