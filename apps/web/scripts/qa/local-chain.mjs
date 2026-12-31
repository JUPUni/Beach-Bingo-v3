#!/usr/bin/env node
// A Solana cluster in one process, for rehearsals without devnet SOL or a network: LiteSVM behind
// the handful of JSON-RPC methods the app and the scripts use. The program is loaded from
// programs/wave_duel/target/deploy, its upgrade authority is a fresh key pair that starts with
// 1,000 SOL, and the key pair is written to a file the scripts can read.
//
//   node scripts/qa/local-chain.mjs [--rooms | --halls] [--port 8899] [--keypair /tmp/local-deployer.json]
//
//   RPC_URL=http://127.0.0.1:8899 KEYPAIR=/tmp/local-deployer.json pnpm --filter @beach-bingo/engine \
//     exec tsx ../../apps/web/scripts/mainnet/setup.mjs plan
//
// Nothing here talks to a real cluster, and it listens on loopback only.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { address, getAddressDecoder, getAddressEncoder, getBase58Decoder, getBase64Decoder, getBase64Encoder, getTransactionDecoder, lamports } from '@solana/kit';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import { configureProgram, programDataAddress } from '../../src/solana/waveDuel.ts';
import { ataAddress, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../../src/solana/waveToken.ts';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
/** Mainnet's build, the shop alone, unless a rehearsal asks for staked rooms, or for rooms and halls. */
const build = args.includes('--halls') ? 'wave_duel_halls' : args.includes('--rooms') ? 'wave_duel_rooms' : 'wave_duel';
const port = Number(opt('--port', 8899));
const keypairFile = opt('--keypair', '/tmp/local-deployer.json');
const PROGRAM = address('6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH');
const SO = new URL(`../../../../programs/wave_duel/target/deploy/${build}.so`, import.meta.url).pathname;

const svm = new LiteSVM().withTransactionHistory(0n);
svm.addProgramFromFile(PROGRAM, SO);
configureProgram(PROGRAM);
const seed = crypto.getRandomValues(new Uint8Array(32));
const pkcs8 = new Uint8Array([...Buffer.from('302e020100300506032b657004220420', 'hex'), ...seed]);
const jwk = await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', true, ['sign']));
const publicBytes = new Uint8Array(Buffer.from(jwk.x, 'base64url'));
const deployer = getAddressDecoder().decode(publicBytes);
writeFileSync(keypairFile, JSON.stringify([...seed, ...publicBytes]), { mode: 0o600 });
svm.airdrop(deployer, lamports(1_000_000_000_000n));
{
  // As on a real cluster: the deployer holds the upgrade authority until the handover.
  const pda = await programDataAddress();
  const account = svm.getAccount(pda);
  const data = new Uint8Array(account.data);
  data[12] = 1;
  data.set(getAddressEncoder().encode(deployer), 13);
  svm.setAccount({ ...account, data });
}

// Stand-ins at the real mainnet mint addresses of mainnet/registry.json (plain mints, the deployer as
// mint authority), so setup.mjs can rehearse the whole mainnet configuration.
const registry = JSON.parse(readFileSync(new URL('../mainnet/registry.json', import.meta.url), 'utf8'));
for (const m of registry.mints) {
  const data = new Uint8Array(82);
  const view = new DataView(data.buffer);
  view.setUint32(0, 1, true); // mint authority: Some
  data.set(publicBytes, 4);
  view.setBigUint64(36, 0n, true);
  data[44] = m.decimals;
  data[45] = 1; // initialised
  const tokenProgram = m.symbol === 'PYUSD' ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM;
  svm.setAccount({ address: address(m.mint), data, executable: false, lamports: lamports(1_461_600n), programAddress: tokenProgram, space: 82n });
  // A million of each for the deployer: the shop and token-room commands pay out of its account.
  const held = new Uint8Array(165);
  held.set(getAddressEncoder().encode(address(m.mint)), 0);
  held.set(publicBytes, 32);
  new DataView(held.buffer).setBigUint64(64, 1_000_000n * 10n ** BigInt(m.decimals), true);
  held[108] = 1; // initialised
  svm.setAccount({ address: await ataAddress(deployer, address(m.mint), tokenProgram), data: held, executable: false, lamports: lamports(2_039_280n), programAddress: tokenProgram, space: 165n });
}

let slot = svm.getClock().slot || 1n;
const seen = new Map();
const accountJson = (addr) => {
  const a = svm.getAccount(address(addr));
  if (!a.exists) return null;
  return { data: [getBase64Decoder().decode(a.data), 'base64'], executable: a.executable, lamports: Number(a.lamports), owner: a.programAddress, rentEpoch: 0, space: a.data.length };
};
const at = (value) => ({ context: { apiVersion: '3.0.0', slot: Number(slot) }, value });
const methods = {
  getGenesisHash: () => '11111111111111111111111111111111',
  getSlot: () => Number(slot),
  getBlockHeight: () => Number(slot),
  getVersion: () => ({ 'solana-core': '3.0.0', 'feature-set': 0 }),
  getBalance: ([a]) => at(Number(svm.getBalance(address(a)) ?? 0n)),
  getAccountInfo: ([a]) => at(accountJson(a)),
  getMultipleAccounts: ([list]) => at(list.map(accountJson)),
  getMinimumBalanceForRentExemption: ([n]) => Number(svm.minimumBalanceForRentExemption(BigInt(n))),
  getRecentPrioritizationFees: () => [],
  getLatestBlockhash: () => at({ blockhash: svm.latestBlockhash(), lastValidBlockHeight: Number(slot + 150n) }),
  getSignatureStatuses: ([list]) => at(list.map((s) => (seen.has(s) ? { slot: seen.get(s).slot, confirmations: null, err: seen.get(s).err, confirmationStatus: 'finalized', status: { Ok: null } } : null))),
  getTransaction: ([s]) => {
    const t = seen.get(s);
    return t ? { slot: t.slot, blockTime: null, meta: { err: t.err, logMessages: t.logs, fee: 5000, computeUnitsConsumed: t.units, preBalances: [], postBalances: [], innerInstructions: [] }, transaction: [t.wire, 'base64'], version: 0 } : null;
  },
  sendTransaction: ([wire]) => {
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
    const signature = getBase58Decoder().decode(Object.values(tx.signatures)[0]);
    const result = svm.sendTransaction(tx);
    const failed = result instanceof FailedTransactionMetadata;
    const meta = failed ? result.meta() : result;
    if (failed) {
      // What a preflight would say.
      console.log(`  ✗ ${signature.slice(0, 8)}… ${meta.logs().filter((l) => /Error|failed/.test(l)).at(0) ?? ''}`);
      throw { code: -32002, message: `Transaction simulation failed: ${meta.logs().filter((l) => /Error|failed/.test(l)).join(' | ') || String(result.err())}`, data: { err: 'AccountInUse', logs: meta.logs(), accounts: null, unitsConsumed: 0, returnData: null } };
    }
    svm.expireBlockhash();
    seen.set(signature, { slot: Number(slot), err: null, logs: meta.logs(), units: Number(meta.computeUnitsConsumed()), wire });
    return signature;
  },
  /** Test only: move the clock to a slot, for the timeouts. */
  warp: ([to]) => {
    slot = BigInt(to);
    svm.warpToSlot(slot);
    return Number(slot);
  },
  requestAirdrop: ([a, n]) => {
    svm.airdrop(address(a), lamports(BigInt(n)));
    return '1'.repeat(64);
  },
};
setInterval(() => {
  slot += 1n;
  svm.warpToSlot(slot);
}, 400).unref();

createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const answer = ({ id, method, params = [] }) => {
      if (!methods[method]) return { jsonrpc: '2.0', id, error: { code: -32601, message: `local-chain has no ${method}` } };
      try {
        return { jsonrpc: '2.0', id, result: methods[method](params) };
      } catch (e) {
        return { jsonrpc: '2.0', id, error: e?.code ? e : { code: -32000, message: String(e?.message ?? e) } };
      }
    };
    const parsed = JSON.parse(body);
    res.writeHead(200, cors).end(JSON.stringify(Array.isArray(parsed) ? parsed.map(answer) : answer(parsed)));
  });
}).listen(port, '127.0.0.1', () => console.log(`local chain on http://127.0.0.1:${port} · ${build} · deployer ${deployer} (${keypairFile})`));
