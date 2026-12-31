# Security and launch review, 2026-12-31

An internal review of the program, the app, the site and the Android shell, made by reading the code
and by running it: the compiled program in LiteSVM, and the whole mainnet setup on a local chain
(`apps/web/scripts/qa/local-chain.mjs`). **It is not an independent audit.** An outside audit of
`programs/wave_duel` is still needed before anyone stakes real money (docs/PRODUCTION.md, Phase A).

## Where each part stands

| Part | State |
|---|---|
| Free play with shells | Ready. |
| Coin Shop on mainnet | Ready to configure and switch on once the owner's inputs are in (docs/MAINNET.md). |
| Staked 1v1 rooms | Reworked and tested, and not in the mainnet build (the owner chose the shop first, 2026-12-31): they wait for the outside audit, legal advice and a licence. |
| Staked tables of 3 to 8 (halls) | Not in the mainnet build. A table needs randomness that nobody at it can influence (a VRF such as ORAO); until then they are a devnet demonstration. |
| Android shell | Changed in this review and not yet rebuilt; test it on a Seeker before submitting. |

## What changed in the program

1. **Both players make the luck.** Host and guest each commit to a secret seed; the round's client seed
   is `sha256(host commitment ‖ guest seed)`. The chain's slot hash is no longer used for rooms, so
   neither a player, a validator nor an RPC provider has anything to steer. (docs/ESCROW.md)
2. **A guest joins the room it saw.** `join_room` carries the stake and the host's commitment, and the
   program refuses a room that no longer matches (`TermsChanged`).
3. **Either side can always get out.** A guest whose host goes quiet publishes its seed
   (`reveal_guest`) and takes the pot 3,000 slots later; a host whose guest goes quiet takes it 9,000
   slots after the join.
4. **A buyer pays the price it was shown.** `buy_pack` carries the highest price and the fewest coins
   the buyer accepts (`PackTermsChanged`).
5. **It runs when built with today's tools.** Token accounts are boxed so every stack frame fits;
   `build.sh` fails if one ever does not again. With rooms the binary is 636,104 bytes (was 889,360).
6. **Smaller stakes at the start:** `MAX_STAKE` is 1 SOL, as docs/PRODUCTION.md proposed (was 100).
7. **Mainnet's build is the shop alone.** Rooms are behind the `rooms` build feature and halls behind
   `halls`; without them the program has no instruction that takes a stake (399,776 bytes).

## What changed in the app and the site

- Seeds are stored on the device before the wallet signs, and the Wallet window lists every open stake
  with its way out, so a reload or a closed tab strands nothing.
- Transactions carry a compute limit from measured use and a priority fee bid for the accounts they
  write; waiting ends when the chain says a transaction can no longer land, not after a fixed time.
- Several RPC endpoints with failover; one request per poll instead of two, none in the background.
- Stakes follow the block list in docs/PRODUCTION.md and refuse an unknown country. This check runs
  in the browser: it is a courtesy, not a compliance control. Phase B is still to be built.
- Security headers on every page, and no code from other servers on `/play`.

## Accepted for now

- **Coins live in the player's browser** and can be edited. They have no cash value.
- **`transfer_admin` is one step.** The tools ask for the address twice; move the role and the upgrade
  authority to a multisig.
- **A treasury must hold a little SOL** before the first settlement: a fee smaller than an empty
  account's rent minimum cannot be paid into it.
- **Players in a live room see each other's IP address**, as in any peer-to-peer game; the
  privacy page says so.
- **`pnpm audit`** lists advisories (`ws`, `cross-spawn`, `terser`, `semver`) under React Native tooling
  and the Node side of `@solana/kit`, both named by the wallet adapter. None of it is in the built game:
  a browser uses its own WebSocket.

## Added with the launch polish, checked the same day

- **A paid round is kept in the save (`openRound`)** and closed once: the record is cleared before it is
  paid, so a reload, a second screen or a crash cannot pay it twice. A round is refunded only while its
  result is unknown; after that it pays what the result says, so leaving never dodges a loss. It lives in
  the player's browser like the balance does and carries the same limit: no cash value.
- **The rooms page (`/play`) calls no other host for its look.** Its two fonts are served from the site, so
  Google no longer sees a visitor's address there, and the page draws without waiting for them.
- **No new network calls, storage keys, HTML injection or permissions** in the game's changes; the
  content security policy is as strict as before.
- **Android's Back** goes back inside the game and closes the app from the first screen. It opens no address.

## Compute, measured

| Instruction | SOL | Token | Limit sent (SOL / token) |
|---|---|---|---|
| open | 13,926 | 61,299 | 30,000 / 160,000 |
| join | 9,506 | 23,325 | 30,000 / 60,000 |
| reveal_guest | 5,536 | 5,536 | 15,000 |
| settle | 19,230 | 42,823 | 50,000 / 100,000 |
| claim_timeout | 8,012 | 21,500 | 30,000 / 80,000 |
| cancel | 3,871 | 26,469 | 20,000 / 60,000 |

## How to repeat it

```bash
programs/wave_duel/build.sh                      # all three builds; fails on a stack overflow
(cd programs/wave_duel && cargo test --release)
pnpm typecheck && pnpm lint && pnpm test         # LiteSVM suites included
node apps/web/scripts/qa/local-chain.mjs &       # mainnet's build (--rooms, --halls for the others);
                                                 # then setup.mjs plan / apply / handover against it
```
