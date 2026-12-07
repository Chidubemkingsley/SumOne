# SumOne

**Probability-integrity and execution layer for PREDICT pm-AMM multi-outcome markets on Solana devnet.**

SumOne reads a real `GroupMarket` and every attached leg directly from the PREDICT program, sums the time-adjusted YES probabilities, and reports whether the group satisfies the categorical-market invariant:

```
Σ P(YESᵢ) = 1
```

When the aggregate drifts away from 100%, SumOne shows the exact deviation, simulates a fee-aware corrective swap with the official pm-AMM math, and lets a human approve a real devnet transaction from a connected Solana wallet or a disposable browser burner.

> Devnet only. mUSDC and outcome tokens are test assets with **no monetary value**. A coherence signal is **not** risk-free arbitrage: the chosen leg can still lose at resolution.

---

## What it does

| Area | Behaviour |
| --- | --- |
| **Read path** | Server-side `PmAmmClient` fetches the configured group, then batch-reads every leg market in one RPC call. Reserves are rescaled to `now` with `L_eff = L_0·√(T−t)`. |
| **Aggregate** | Sums YES probabilities only when every attached leg is active and decodable. Resolved, expired, or missing legs suppress the aggregate instead of producing a misleading partial sum. |
| **Coherence status** | `coherent` inside ±1 pp, `warning` from ±1 pp to ±2 pp, `incoherent` at ±2 pp or more. Thresholds are configurable. |
| **Keeper** | Scans every active leg in both directions, quotes each candidate with the 2% fee removed before the curve, and picks the trade that moves the aggregate closest to 100%. |
| **Quote** | Browser-side fresh read of all legs, exact `quoteSwap()` output, `minOutput = quote × (1 − slippageBps)`, quote TTL, and a mandatory re-quote immediately before signing. |
| **Execution** | Official `send.swap()` with raw 6-dp units, real signature, confirmation check, Solscan link, balance refresh, and a post-trade group re-read. Two signing modes: a connected Wallet Standard wallet or a disposable burner. |
| **Stress test** | Optional path to trade *away* from coherence, with an explicit acknowledgement, so the monitor can be demonstrated on real state. |
| **Activity ledger** | Session-only record of scans, quotes, swaps, confirmations, and coherence changes. It never invents a signature. |

The dashboard sections are **Market Monitor**, **Aggregate Probability**, **Coherence Status**, **Keeper Recommendations**, **Trade Preview**, and **Transaction Activity**, plus a live session trace and on-chain reference cards.

---

## Stack

- Next.js `16.5.0` App Router + React `19.3.1` + TypeScript strict
- Tailwind CSS v4
- `@pm-amm/sdk` `0.2.0` (`marketState`, `quoteSwap`, `minOutput`, `estimateSwapOutput`, `flows.createGroup`, `send.swap`)
- `@solana/wallet-adapter-react` + `@solana/wallet-adapter-react-ui` for Wallet Standard discovery and the connect modal
- `@solana/web3.js` v1.x, `@anchor-lang/core`, `@solana/spl-token`, `lucide-react`
- Vitest for deterministic quote/keeper tests

No separate AMM, no external oracle, no Anchor program, no mainnet, no `@solana/kit`.

---

## Quickstart

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Configure the read path

The committed `config/demo-group.json` points at a real, independently created public PREDICT devnet group. You can also set an explicit group in `.env.local`:

```dotenv
PM_AMM_GROUP_PDA="2xy9yUG3k5KbXTmF5ZxXuBxSqk1UCD5Z6VqujiXZHPQR"
```

`PM_AMM_GROUP_PDA` wins over `config/demo-group.json`.

**OrbitFlare (optional, server-side only):**

```dotenv
ORBITFLARE_RPC_URL="https://<your-devnet-endpoint>"
ORBITFLARE_WS_URL="wss://<your-devnet-websocket>"
```

Never prefix these with `NEXT_PUBLIC_`. The browser uses the public devnet RPC for burner trades; the UI shows which provider actually served each read and never claims OrbitFlare when it is not configured.

### 3. Run

```bash
npm run dev
```

Open `http://localhost:3000`.

If no group is configured, the dashboard renders a setup state instead of fabricated probabilities.

---

## Wallet modes

SumOne supports two signing modes over the same PREDICT program and devnet mUSDC:

| Mode | How it works | Key handling |
| --- | --- | --- |
| **Connected wallet** | Discovers Phantom, Solflare, Backpack, and other Wallet Standard wallets. Connect from the sidebar, the mobile header, or the Connected tab in the wallet card. Transactions are approved in the wallet extension. | The private key never enters SumOne. `WalletProvider` exposes only the public key and signing methods, and the client is built with an `AnchorProvider` around the adapter. |
| **Burner** | Creates a disposable devnet keypair on first load so a judge can quote and trade with no extension. It is the default mode. `New wallet` replaces it after confirmation. | Base58 secret in browser `localStorage` under `sumone-burner`. Devnet only; never use this pattern for mainnet funds. |

Connecting an installed wallet automatically makes it the active signer. Disconnecting falls back to the burner. Both modes read balances from the public devnet RPC in the browser, and both call the same `send.swap()` path; there is no mock-signature branch.

A connected wallet still needs devnet mUSDC and SOL. If it has neither, the card shows an unfunded state with a faucet button and a link to the Solana devnet faucet. If no extension is installed, the Connected tab shows a prompt instead of failing.

OrbitFlare credentials stay on the server. Wallet Adapter is configured with the public devnet endpoint (`NEXT_PUBLIC_SOLANA_DEVNET_RPC` or `https://api.devnet.solana.com`), never the paid server RPC.

---

## Funding and creating a demo group

PREDICT's faucet gives **1,000 mUSDC** per wallet (one claim per wallet per hour, plus IP/global daily caps) and may drip devnet SOL during events.

```bash
npm run wallet:new       # creates .secrets/devnet-wallet.json (gitignored)
npm run wallet:fund      # claims mUSDC (+ SOL if the faucet drips it)
npm run wallet:info      # address, balances, configured group
```

Create a real 4-leg group on devnet:

```bash
npm run group:create -- \
  --name "SumOne Demo Cup" \
  --legs SOL,ETH,BTC,HYPE \
  --hours 72 \
  --budget 10
```

This signs real transactions: one group header plus one market per leg, each with a real mUSDC deposit. It writes public metadata to `config/demo-group.json` and prints the `PM_AMM_GROUP_PDA` line to add to `.env.local`.

Inspect it any time:

```bash
npm run group:show
npm run group:show -- --json
```

Create drift (or correct it) with a real swap. The script always quotes first and **refuses to send without `--yes`**:

```bash
npm run group:distort -- --leg 0 --side yes --amount 10
npm run group:distort -- --leg 0 --side yes --amount 10 --yes
```

Buying YES on one leg pushes `Σ YES` up; buying NO pushes it down. Each iteration re-quotes from fresh accounts.

---

## Execution safety

The active signer is either a connected Wallet Standard wallet or the browser burner. The burner is a real devnet keypair stored in `localStorage` under `sumone-burner`; it is not secure for mainnet funds. A connected wallet keeps its private key inside the extension.

Every trade follows this sequence:

1. Stage a keeper recommendation or a manual/stress intent.
2. Fetch every leg fresh in the browser.
3. Build the exact quote, fee, impact, post-trade aggregate, and `minOutput`.
4. Require explicit human approval in the ticket.
5. Rebuild the quote from a **new** batch read immediately before submission.
6. Call `send.swap(market, direction, amountRaw, minOutputRaw)`.
7. Confirm the signature, link to Solscan, refresh balances, and re-read the group.

Execution is disabled when the wallet lacks mUSDC/SOL; quotes still work in quote-only mode. Quotes expire after 15 seconds.

---

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the dashboard |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript strict check |
| `npm test` | Vitest suite |
| `npm run wallet:new` | Create/reuse the devnet burner wallet |
| `npm run wallet:fund` | Fund via the PREDICT faucet |
| `npm run wallet:info` | Wallet balances + configured group |
| `npm run group:create` | Create a real multi-outcome group |
| `npm run group:show` | Read aggregate, status, and best corrective swap |
| `npm run group:distort` | Quote/execute a real drift or correction swap |

---

## API

| Route | Description |
| --- | --- |
| `GET /api/group` | Cached (4s) group snapshot, aggregate, status, recommendation. `?fresh=1` bypasses the cache. |
| `GET /api/health` | RPC provider, block height, latency, program/mint, group-configured flag, OrbitFlare-configured flag. |

The server read path never returns a fake probability. If the group is missing, misconfigured, partially readable, or contains inactive legs, it returns a typed error or suppresses the aggregate with an explanatory note (`Warning: 110`, `x-sumone-stale: 1`).

On a transient RPC failure, the group route serves the last successful snapshot for up to **120 seconds** and marks it explicitly with `stale: true`, `staleSince`, and `staleReason`. The dashboard shows a stale banner and a "last good read" timestamp; it never presents old reserves as a live read. After 120 seconds the route returns the RPC error instead of stale data.

---

## Testing

```bash
npm test
```

The suite contains **27 tests** and covers:

- coherence boundaries and status classification
- fee-aware post-trade probability
- recommendation ranking and tie-breaking
- exact quote direction, aggregate improvement, min-output rounding, TTL, and leg validation
- reserve rescaling from `lastAccrualTs`
- resolved-market terminal prices
- RPC credential redaction in API errors

No test hits the network. Browser quote execution was also verified against the live devnet group with the real SDK.

---

## Current demo target

`config/demo-group.json` points to the public PREDICT devnet group:

- Group: `2xy9yUG3k5KbXTmF5ZxXuBxSqk1UCD5Z6VqujiXZHPQR`
- Name: *Which asset performs best over the next 7 days?*
- Legs: SOL / ETH / BTC / HYPE
- Observed aggregate: **122.96%** (incoherent, +22.96 pp)
- Best corrective quote: BUY NO 10 mUSDC on SOL → roughly **101.1–101.4%**, about 21.6–21.9 pp closer (the exact post-trade value moves with the time-adjusted curve)

This is an independently created PREDICT market, not a SumOne-created market. It is used as a live read-only target so the dashboard can be evaluated without fabricating data.

> The PREDICT faucet has a **global daily cap**. When it is exhausted, no wallet can claim mUSDC until the cap resets; `wallet:fund` and `group:distort --yes` will fail clearly rather than pretending to trade.

---

## Security notes

- OrbitFlare credentials are server-only. `NEXT_PUBLIC_*` is limited to the public devnet RPC and faucet URL, which Wallet Adapter also uses.
- A connected wallet signs inside its extension; SumOne never receives its private key. The client is built from the adapter's `AnchorProvider` and the public key only.
- The burner key lives in browser `localStorage`; this is a devnet demo pattern, not a production custody model.
- `.env.local`, `.secrets/`, and the two HTML reference captures are gitignored.
- No mainnet RPC or mainnet USDC mint is accepted in devnet mode; `getServerConfig()` throws on obvious misconfiguration.
- Every displayed signature comes from a submitted transaction. The activity ledger does not generate placeholder hashes.

---

## Repository layout

```
src/
  app/                 App Router page, API routes, global styles
  components/          Dashboard, panels, tables, chart, ledger, wallet UI
  lib/
    burner/            Official PREDICT burner + React hook
    client/            Polling feed and session activity hooks
    pmamm/             Config-aware reads, keeper, quotes, SDK helpers
    wallet/            Unified burner/connected execution-wallet hook
config/
  demo-group.json      Public group metadata (no secrets)
scripts/
  _lib.cjs             Shared CJS wallet/group/quote helpers
  create-wallet.cjs
  fund-wallet.cjs
  wallet-info.cjs
  create-demo-group.cjs
  show-group.cjs
  distort-group.cjs
tests/                 Deterministic quote/keeper/security tests
```
