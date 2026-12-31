#!/usr/bin/env node
// Bundles the peer-to-peer library of /play (trystero, the version the game itself is locked to) into
// public/assets/play-net.js, so the page runs no code from another server.
//   pnpm --filter @beach-bingo/engine exec tsx ../../apps/site/scripts/play-net.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const engine = createRequire(new URL('../../../packages/engine/package.json', import.meta.url));
const esbuild = createRequire(engine.resolve('tsx/package.json'))('esbuild');
const out = fileURLToPath(new URL('../public/assets/play-net.js', import.meta.url));
await esbuild.build({
  stdin: { contents: "export { joinRoom, selfId } from 'trystero/nostr';", resolveDir: fileURLToPath(new URL('../../web/', import.meta.url)) },
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'none',
  outfile: out,
});
console.log(`wrote ${out}`);
