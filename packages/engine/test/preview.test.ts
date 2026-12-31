import { describe, expect, it } from 'vitest';
import { FairRng, rooms, royale, shellSpin, type FairSeed } from '../src/index.ts';

const seedOf = (nonce: number): FairSeed => ({ serverSeed: 'ab'.repeat(32), clientSeed: 'preview', nonce });

describe('what a round pays, known before it is played', () => {
  it.each(['sunsetHall', 'pierHall', 'waveRush'] as const)('%s: the preview is the result, and previewing changes nothing', (preset) => {
    for (let n = 0; n < 12; n++) {
      const rng = (domain: string) => new FairRng(seedOf(n), domain);
      const room = rooms.createRoom(rooms.ROOM_PRESETS[preset], 'c', preset === 'sunsetHall' ? 5000 : 0);
      for (const id of ['me', 'a', 'b', 'c']) {
        rooms.joinRoom(room, { id, name: id });
        rooms.buyCards(room, id, 2, (i) => rng(`card:${i}`));
      }
      const before = JSON.stringify(room);
      const early = rooms.previewRoom(room, rng('draw'));
      expect(JSON.stringify(room)).toBe(before);
      rooms.startDrawing(room, rng('draw'));
      const late = rooms.previewRoom(room);
      while (room.phase === 'drawing') rooms.drawNext(room);
      const played = rooms.settleRoom(room);
      expect(early).toEqual(played);
      expect(late).toEqual(played);
    }
  });

  it('refuses a duel, which its players decide', () => {
    const room = rooms.createRoom(rooms.ROOM_PRESETS.riptideDuel, 'c');
    expect(() => rooms.previewRoom(room)).toThrow(/claimed round/);
  });

  it('Last Castle Standing: the preview is the result', () => {
    for (let n = 0; n < 10; n++) {
      const state = royale.createRoyale(
        Array.from({ length: 32 }, (_, i) => ({ id: `p${i}`, name: `p${i}` })),
        50,
        new FairRng(seedOf(n), 'cards'),
        new FairRng(seedOf(n), 'draw'),
      );
      const preview = royale.previewRoyale(state);
      expect(state.wave).toBe(0);
      while (!state.finished) royale.playWave(state);
      expect(royale.royalePayouts(state)).toEqual(preview);
    }
  });

  it('Shell Spin: the reels a player leaves behind are the ones they would have spun', () => {
    const fresh = () => shellSpin.startSpin(shellSpin.SHELL_SPIN, 50, new FairRng(seedOf(7), 'card'));
    const left = fresh();
    shellSpin.autoPlayBaseGame(left, new FairRng(seedOf(7), 'reels'));
    const played = fresh();
    const reels = new FairRng(seedOf(7), 'reels');
    while (played.spinsLeft > 0) {
      shellSpin.spin(played, reels);
      shellSpin.autoPlaceWilds(played);
    }
    expect(shellSpin.spinWinnings(left)).toBe(shellSpin.spinWinnings(played));
    expect(left.lastReels).toEqual(played.lastReels);
  });
});
