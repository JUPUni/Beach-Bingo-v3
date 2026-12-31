import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useGame } from '../state/store.ts';
import { handleBack, parentOf } from './back.ts';

/** Just enough of a browser's history: entries with a state, and a popstate after each step back. */
function fakeWindow() {
  const entries: unknown[] = [null];
  let left = false;
  let pop: (() => void) | null = null;
  const win = {
    location: { hash: '' },
    history: {
      get state() {
        return entries.at(-1);
      },
      pushState: (s: unknown) => void entries.push(s),
      back: () => {
        if (entries.length === 1) left = true;
        else {
          entries.pop();
          pop?.();
        }
      },
    },
    addEventListener: (_: string, f: () => void) => void (pop = f),
    removeEventListener: () => void (pop = null),
  };
  return { win: win as unknown as Window, press: () => win.history.back(), depth: () => entries.length, left: () => left };
}

describe('the Back button', () => {
  let stop = () => {};
  beforeEach(() => useGame.setState({ screen: { name: 'home' }, popup: null }));
  afterEach(() => stop());

  it('goes up one screen at a time and leaves the game only from home', () => {
    const b = fakeWindow();
    stop = handleBack(b.win);
    useGame.getState().go({ name: 'casino' });
    useGame.getState().go({ name: 'game', mode: 'riptide' });
    b.press();
    expect(useGame.getState().screen).toEqual({ name: 'casino' });
    b.press();
    expect(useGame.getState().screen).toEqual({ name: 'home' });
    expect(b.left()).toBe(false);
    b.press();
    expect(b.left()).toBe(true);
  });

  it('closes an open window before it leaves the screen', () => {
    const b = fakeWindow();
    stop = handleBack(b.win);
    useGame.getState().openPopup('settings');
    b.press();
    expect(useGame.getState().popup).toBeNull();
    expect(useGame.getState().screen).toEqual({ name: 'home' });
    useGame.getState().go({ name: 'rooms' });
    useGame.getState().openPopup('faucet');
    b.press();
    expect(useGame.getState().popup).toBeNull();
    expect(useGame.getState().screen).toEqual({ name: 'rooms' });
    expect(b.left()).toBe(false);
  });

  it('leaves no spare entry behind when the player goes home by the buttons', () => {
    const b = fakeWindow();
    stop = handleBack(b.win);
    useGame.getState().go({ name: 'map' });
    useGame.getState().go({ name: 'home' });
    expect(b.depth()).toBe(1);
    useGame.getState().go({ name: 'casino' });
    expect(b.depth()).toBe(2);
  });

  it('sends every mode back to its own list', () => {
    expect(parentOf({ name: 'game', mode: 'waveRush' })).toEqual({ name: 'rooms' });
    expect(parentOf({ name: 'game', mode: 'keno' })).toEqual({ name: 'casino' });
    expect(parentOf({ name: 'adventure', level: 3 })).toEqual({ name: 'map' });
    expect(parentOf({ name: 'live', code: 'ABC23', host: true })).toEqual({ name: 'rooms' });
  });
});
