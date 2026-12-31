# Mainnet launch: the Coin Shop first

> **Decided by the owner on 2026-12-31: the coin shop first.** It replaces the decision of 2026-10-06
> to open staked rooms at the same time. The mainnet program is built without them, so nobody can
> stake through it, whatever client they use. "Adding staked rooms later" below is the way back in.

What goes live on mainnet is the **chain Coin Shop**: coin packs paid in SOL, USDC, PYUSD, JUP or
SKR through the `wave_duel` program at the list price, with the Seeker deals for a buyer whose
Seeker Genesis Token is proved on chain: 25% off with SKR, 5% off with the rest. **Staked rooms are
off in two places**: the site is built without `VITE_ENABLE_ONCHAIN_STAKES`, and the program is
built without its `rooms` feature. The second matters because one pause switch covers the whole
program: with rooms compiled in, an open shop would also have accepted stakes from anyone who called
the program directly. Shells stay free, coins stay in the game, and the 18+ gate, the Washington
block and the cool-off stay in front of the shop. This file is the runbook: what is ready, what only the owner can
supply, and the exact steps in order.

## Ready today

| Piece | State |
|---|---|
| Program | `programs/wave_duel`, one key pair for every cluster (`.secrets/wave_duel-keypair.json`), so the id is `6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH` on devnet and on mainnet. Built with `programs/wave_duel/build.sh` (platform-tools v1.57), no features: 399,776 bytes, sha256 `e4d442c67bb3e269ba723d6cf4fd545a6044817bdc22ccb1713110bb5ad25991`. It holds the config, the mint registry and the shop; a test sends it every room and hall instruction and each is refused as unknown. LiteSVM tests across `apps/web/src/solana/*.test.ts`; the whole of step 3 to 5 rehearsed on `apps/web/scripts/qa/local-chain.mjs`. |
| Admin model | `init_config` admits only the program's upgrade authority (nobody can claim the admin role in the seconds after a deployment); it makes that signer admin and pauser and takes the treasury; `set_config` moves treasury, pauser, fee, pause, SGT group, pack sizes and SOL prices; `transfer_admin` hands the admin role to any address (a multisig vault included); `pause` is open to the pauser; per mint `set_mint` changes prices, tiers and `enabled`. Token purchases pay the treasury of the moment (its associated token account for the mint, derived at purchase time), so moving the treasury moves every revenue stream at once; the per-mint discount caps at 4,900 bps and the Seeker discount at 5,000, so the two can never stack to a free pack. Rounds snapshot what they need, so a config change never reaches money already in flight. |
| Client | Knows the program through `VITE_WAVE_DUEL_PROGRAM`; knowing it opens the chain shop (`CHAIN_SHOP_ENABLED`) and nothing else. Staked rooms need `VITE_ENABLE_ONCHAIN_STAKES=true` as well, which the mainnet build leaves unset. Where it is on (devnet), a stake goes through the same 18+ declaration and Washington block as the coin tables, and none is taken during a cool-off (`requestStake` in `apps/web/src/state/store.ts`). The RPC comes from `VITE_SOLANA_RPC_URL`; the Seeker group defaults to the mainnet group `GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te`. Pack prices, discounts and the mint list are read from the chain each session, so repricing needs no release. Purchase safeguards from the audit: the registry is read with one `getMultipleAccounts` over the app's known mints (no `getProgramAccounts`, which the public endpoint throttles first); every purchase carries a compute limit of 60,000 units (a Token-2022 purchase with the Seeker proof measured 26,975) and a priority fee from recent fees, floored at 1,000 and capped at 20,000 micro-lamports per unit; a payment whose confirmation times out is kept as a pending record and credited once it lands (on the next shop open or wallet connection), never reported lost while its blockhash is live; the Seeker proof travels only when the chain's group equals the build's, otherwise the buyer pays full price rather than failing; Buy is off, with the reason, when the wallet lacks the token or about 0.003 SOL for fees; restores bypass the daily cap and the cool-off; and a guest on a shop-only build refuses a host's staked room instead of showing stake controls. |
| Operator tooling | `apps/web/scripts/wave-duel-admin.mjs` (`RPC_URL`, `KEYPAIR`, `WAVE_DUEL_PROGRAM`) for every instruction, explorer links following the cluster; `apps/web/scripts/mainnet/setup.mjs` with `plan`, `apply`, `reprice` and `handover`, driven by `apps/web/scripts/mainnet/registry.json`. |
| Site and legal | Terms (Coins and shells, purchases final, 18+, not in Washington State, play limits), privacy notice, the age gate and `/api/geo`, spend caps and cool-off, the "opens soon" state until the program is on mainnet. |

## What only the owner supplies

1. **Funding.** The mainnet deployer created in this checkout is `Bt6c83p9KGKUwPWExmMUFgHrnDBXq4XyhSx55XsMtYMR` (`.secrets/mainnet-deployer.json`, never committed). Send it **5 SOL**: about 2.3 SOL stays as the program account's rent (450,000 bytes of space, recoverable only by closing the program), the buffer's rent (about 2.1 SOL) comes back once the deploy lands (both at the rate the October figures were taken at; `solana rent 450000` gives today's, so check it before sending), and the configuration transactions cost well under 0.1 SOL. Alternatively run the deploy steps below from a machine holding your own keys and skip this address entirely.
2. **Addresses.** Decided 2026-10-06, both Seeker wallets, looked up from their Seeker IDs on mainnet and checked in reverse (each wallet's own Seeker ID is the name given):
   - `ADMIN` = **jola.skr** `Dox9t9toz7BwwHJaqqsTpt9J74DWkXidP921FJQgWGE5`: prices, pause and resume, fees, mints, and the program's upgrade authority after the handover.
   - `PAUSER` = **solsurfers.skr** `ErPdwCQZAujo8TM6PZVvZkd1gdoxwDXnk3GFhAkBVbbD`: may only pause.
   - `TREASURY`: receives every pack payment and every fee. **Not chosen yet.** It must hold a little SOL (0.01 is plenty) before the first payment.

   A Seeker wallet signs in an app, not from a key file, so day-to-day operation is the **Admin panel in the game** (`apps/web/src/admin/`): connect the admin or pauser wallet, open the wallet popup, and an "Admin" button appears for that wallet only. It shows the state, the roles and every price, pauses and resumes, and reprices every pack from Jupiter's live quotes after showing old and new side by side. `node apps/web/scripts/qa/admin-e2e.mjs` drives it in a browser against devnet. The admin script below is still how the program is configured the first time, from the deployer key, before the handover. A program upgrade after the handover is signed by the jola.skr wallet; it is rare, and the transaction is built for that wallet to sign when one is needed.
3. **RPC.** A provider URL (Helius, Triton, QuickNode) for `VITE_SOLANA_RPC_URL` and for the operator scripts. Give two, separated by a comma, and the app fails over between them. The URL ships in the public bundle: restrict its key to beachbingo.xyz at the provider. The public endpoint rate-limits and is not meant for a launch.
4. **Later, for the dApp Store build:** the release keystore (`android/README.md`) and the publisher wallet; the web shell loads the live site, so the shop reaches it without a rebuild.

## Steps, in order

All commands run at the repo root with the Solana CLI on the path
(`export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"`) and
`ADMIN="pnpm --filter @beach-bingo/engine exec tsx ../../apps/web/scripts/wave-duel-admin.mjs"`,
`SETUP="pnpm --filter @beach-bingo/engine exec tsx ../../apps/web/scripts/mainnet/setup.mjs"`.
Export once: `RPC_URL=<provider url> KEYPAIR=.secrets/mainnet-deployer.json WAVE_DUEL_PROGRAM=6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH TREASURY=<address>`. The admin and the pauser are in `registry.json` (`roles`): on mainnet `apply` sets the pauser to solsurfers.skr unless `PAUSER` says otherwise, and `handover` refuses any admin but jola.skr unless given `--other-admin`.

1. **Preflight.** `$SETUP plan` prints the deployer's balance, whether the program and the config exist, the treasury token accounts that would be created, and the pack prices computed from `registry.json` (SOL, JUP and SKR from their USD prices; `--live` refreshes them from Jupiter's price API). Nothing is sent.
2. **Deploy the program** (about 2.3 SOL of rent stays):
   ```bash
   solana program deploy programs/wave_duel/target/deploy/wave_duel.so \
     --program-id .secrets/wave_duel-keypair.json \
     --upgrade-authority .secrets/mainnet-deployer.json \
     -k .secrets/mainnet-deployer.json -u mainnet-beta --max-len 450000 --use-rpc --max-sign-attempts 60
   solana program show 6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH -u mainnet-beta
   ```
   The build is deterministic for the same toolchain: `sha256sum` of the `.so` must match the table above before deploying, and it must be `wave_duel.so`, not `wave_duel_rooms.so` or `wave_duel_halls.so`.
3. **Configure.** `$SETUP apply` runs, idempotently and in this order: `init-config` (fee 500 bps, `TREASURY`; signed by the deployer, which must still hold the upgrade authority at that moment, because the program admits no one else); `set-config` (SGT group, pack sizes 5,000 / 15,000 / 40,000 / 100,000, Seeker discount 500 bps, SOL pack prices, SOL Seeker fee 400 bps, `PAUSER`); `register-mint` for USDC, PYUSD, JUP and SKR (creating the treasury's token account for each; USDC and PYUSD at fee 500 / Seeker 400, JUP the same, SKR at 250 / 200 with the 2,000 bps shop discount). It prints the config and the four entries at the end. A step that already matches the chain is skipped.
4. **Prove one purchase.** From any funded wallet's key pair: `KEYPAIR=<test key> $ADMIN shop-buy EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v 0` buys the 4.99 USDC pack and prints the Buyer PDA, the event and the treasury credit. (Or wait for step 6 and buy through the site.)
5. **Hand over.** `$SETUP handover Dox9t9toz7BwwHJaqqsTpt9J74DWkXidP921FJQgWGE5 --confirm Dox9t9toz7BwwHJaqqsTpt9J74DWkXidP921FJQgWGE5` runs `transfer-admin`, then moves the upgrade authority:
   ```bash
   solana program set-upgrade-authority 6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH \
     --new-upgrade-authority Dox9t9toz7BwwHJaqqsTpt9J74DWkXidP921FJQgWGE5 --skip-new-upgrade-authority-signer-check \
     -k .secrets/mainnet-deployer.json -u mainnet-beta
   ```
   After this the deployer key holds nothing but leftover SOL; sweep it to your wallet.
6. **Switch the site on.** Build the game with the program and the RPC, commit the bundle and deploy production:
   ```bash
   VITE_WAVE_DUEL_PROGRAM=6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH VITE_SOLANA_RPC_URL=<provider url>[,<second url>] pnpm site:app
   ```
   Leave `VITE_ENABLE_ONCHAIN_STAKES` out: the mainnet program has no rooms for it to open.
   Then: open the Coin Shop with a wallet connected, see the five tokens and live prices, buy a pack, watch the treasury receive it, reload and see the coins kept, and run "Restore purchases" in a fresh browser to see the same total credited once.
7. **Reprice when markets move.** `$SETUP reprice --live` rewrites the SOL, JUP and SKR prices from Jupiter's quotes (the stablecoins stay at the USD list), or edit `registry.json` and run `$SETUP reprice`. The app reads prices from the chain, so no release is needed.

## Operations

- **Pause the shop:** `$ADMIN set-config paused=true` (or `pause` from the pauser key). `paused` blocks every purchase. `set-mint <mint> enabled=false` retires one token.
- **Watch:** the treasury's balances; `show-mints`; the `CoinsBought` events; the deployer and admin balances; the RPC provider's error rate.
- **Rollback:** pause, then rebuild the site without `VITE_WAVE_DUEL_PROGRAM` and deploy: the shop returns to "opens soon" and nothing else changes.

## Adding staked rooms later

Not before an outside audit of the rooms, legal advice and a licence where one is needed
(docs/SECURITY-REVIEW.md, docs/PRODUCTION.md), and on the owner's word. The shop, the prices and every
buyer's record stay as they are:

1. `solana program extend 6fvQTYJPaP6cTKxoF2Sp2zbKWRkhd2kwEMksnYEJnxaH 250000` (about 1.3 SOL more rent;
   the rooms build is 636,104 bytes today).
2. Deploy `wave_duel_rooms.so` over the same program, signed by the upgrade authority (jola.skr after
   the handover). Rehearse on `local-chain.mjs --rooms` first.
3. Build the site with `VITE_ENABLE_ONCHAIN_STAKES=true`, and change the dApp Store answer on
   real-money wagering before the update goes out (docs/DAPP_STORE.md).

## Residual risks, stated plainly

- **The coin ledger lives in the player's browser.** Coins cannot be cashed out, so the house never loses money to an edited balance, but a player who edits storage can play coin rooms against people who paid. A server-side ledger (accounts) is the fix and a product decision; until then coin rooms are play among friends.
- **One admin key.** Until the handover lands on a multisig with a time-lock (Squads v4), a stolen admin key could reprice the shop or pause it; it could not take funds already paid (they go straight to the treasury).
- **Upgrade authority.** Same: move it to the multisig, publish a verifiable build (`solana-verify`) and consider freezing the program once the shop has run for a while.
- **Prices.** Volatile tokens are priced in USD terms at the moment of repricing; a 10% move between repricings is a 10% discount or premium. Reprice on a schedule.
- **Law.** The social-casino model (no cash-out, 18+, Washington blocked) is the position taken in docs/PRODUCTION.md; it is not a licence, and counsel has not reviewed other states.

## Costs

| Item | SOL |
|---|---|
| Program account rent, 450,000 bytes (stays; recoverable by closing the program) | 2.3 |
| Buffer during deploy (returned when the deploy lands) | 2.1 |
| Config, four mint entries, four treasury token accounts, transactions | < 0.1 |
| Each pack purchase (payer's fee) | 0.000005 to 0.00001 |
