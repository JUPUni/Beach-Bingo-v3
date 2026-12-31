import { modeInfo } from '@beach-bingo/engine';
import { joinCodeFromHash } from '../rooms/live/protocol.ts';
import { useGame, type GameState, type Screen } from '../state/store.ts';

/**
 * The phone's Back button (and the browser's). The game is one page, so without help Back would
 * close it in the middle of a round. One extra history entry stands behind every screen that has
 * somewhere to go back to: Back closes the open window, or goes up a screen, and only from the
 * splash or the home screen does it leave the game.
 */

/** The screen above this one; null when Back should leave the game. */
export function parentOf(screen: Screen): Screen | null {
  switch (screen.name) {
    case 'splash':
    case 'home':
      return null;
    case 'map':
    case 'casino':
    case 'rooms':
      return { name: 'home' };
    case 'adventure':
      return { name: 'map' };
    case 'live':
      return { name: 'rooms' };
    case 'game':
      return { name: modeInfo(screen.mode).kind === 'house' ? 'casino' : 'rooms' };
  }
}

const hasBack = (s: Pick<GameState, 'screen' | 'popup'>) => s.popup !== null || parentOf(s.screen) !== null;

/** Start handling Back; returns the stop function. */
export function handleBack(win: Window = window): () => void {
  let armed = (win.history.state as { bb?: number } | null)?.bb === 1;
  /** We are walking back over our own entry, not answering the player. */
  let undoing = false;

  const sync = () => {
    if (undoing) return;
    const wanted = hasBack(useGame.getState());
    if (wanted === armed) return;
    if (wanted) {
      win.history.pushState({ bb: 1 }, '');
      armed = true;
    } else {
      undoing = true;
      armed = false;
      win.history.back();
    }
  };

  const onPop = () => {
    // An invite link opened in this tab also fires popstate; App opens its room.
    if (joinCodeFromHash(win.location.hash)) return;
    if (undoing) {
      undoing = false;
      sync();
      return;
    }
    armed = false;
    const s = useGame.getState();
    if (s.popup) {
      s.closePopup();
    } else {
      const up = parentOf(s.screen);
      if (up) s.go(up);
    }
    sync();
  };

  win.addEventListener('popstate', onPop);
  const stop = useGame.subscribe(sync);
  sync();
  return () => {
    stop();
    win.removeEventListener('popstate', onPop);
  };
}
