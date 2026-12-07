# SumOne

**Probability-integrity, coherence monitoring, and bounded execution layer for PREDICT pm-AMM multi-outcome markets on Solana devnet.**

SumOne reads a live `GroupMarket` and every attached outcome leg directly from the PREDICT pm-AMM program on Solana devnet, rescales stored reserves to current chain time using the official time-decay liquidity curve, and checks whether the categorical group satisfies the fundamental probability invariant:

```text
Σ P(YESᵢ) = 1
```

When outcomes in a mutually exclusive, exhaustive group drift above or below `100%`, SumOne quantifies the exact deviation, evaluates every active leg using fee-aware pm-AMM swap math, surfaces the most capital-efficient corrective trade, and lets a human review a freshly re-read quote and approve a real devnet swap from either a connected Solana wallet (Phantom, Solflare, or any Wallet Standard wallet) or a disposable browser burner.

> **Devnet only.** `mUSDC` and outcome tokens are Solana devnet test assets with **no real monetary value**. A probability coherence deviation is **not** risk-free arbitrage—even a coherence-improving trade can lose value if the selected outcome loses at resolution.

---

## Table of contents

- [What SumOne does](#what-sumone-does)
- [Why PREDICT pm-AMM & SDK integration](#why-predict-pm-amm--sdk-integration)
- [Architecture](#architecture)
- [OrbitFlare infrastructure & usage](#orbitflare-infrastructure--usage)
- [Wallet modes & signing architecture](#wallet-modes--signing-architecture)
- [Execution safety pipeline](#execution-safety-pipeline)
- [Environment variables & Vercel deployment](#environment-variables--vercel-deployment)
- [Quickstart (local development)](#quickstart-local-development)
- [Funding and creating a demo group (CLI scripts)](#funding-and-creating-a-demo-group-cli-scripts)
- [API routes](#api-routes)
- [Testing & verification](#testing--verification)
- [Security & integrity guarantees](#security--integrity-guarantees)
- [Repository layout](#repository-layout)
- [License](#license)

---

## What SumOne does

| Area | Behavior |
| --- | --- |
| **Multi-market discovery** | Discovers all categorical PREDICT `GroupMarket` accounts (2–32 legs) on devnet via `client.fetchAllGroups()` (`GET /api/groups`), lets users filter active/expired/resolved groups or paste any custom Group PDA in the **Market group** switcher, and syncs selection via `?group=` URL params. |
| **Read path** | Server-side `PmAmmClient` fetches the active `GroupMarket` (default or `?group=<PDA>`), then batch-reads every leg `Market` account in a single `fetchMultiple` RPC call via OrbitFlare. Reserves are rescaled to `now` using $L_{\text{eff}} = L_0 \cdot \sqrt{T - t}$. |
| **Aggregate invariant** | Sums YES probabilities only when **every** attached leg is active and decodable. Resolved, expired, or undecodable legs suppress the aggregate instead of computing a misleading partial sum. |
| **Coherence classification** | `coherent` within `±1.00 pp`, `warning` from `±1.00 pp` to `±2.00 pp`, `incoherent` at `±2.00 pp` or more (all configurable via `KEEPER_*` environment variables). |
| **Keeper analysis** | Scans every active leg across a bounded USDC ladder (`0.25` to `maxTradeUsdc`), strips the 2% protocol fee before curve evaluation, simulates post-trade probability with `@pm-amm/sdk/math`, and ranks trades by proximity to `100%` and capital efficiency. |
| **Browser quote** | Re-reads all active legs in the browser, computes `quoteSwap()`, `minOutput = quote × (1 − slippageBps)`, price impact, fee, and post-trade aggregate with a 15-second quote TTL. |
| **Execution** | Requires explicit human approval, rebuilds the quote from a fresh batch read immediately before submission, submits `send.swap(market, direction, amountRaw, minOutputRaw)`, confirms the signature, refreshes balances, and re-reads the group. |
| **Stress lab** | Optional devnet control to stage a real trade *away* from `100%` (requiring explicit risk acknowledgment) so drift detection and rebalancing can be demonstrated on live state. |
| **Activity ledger** | Session-only log (`sessionStorage`) of real scans, observed drift, quotes, signatures, confirmations, and errors. Never invents placeholder hashes. |

---

## Why PREDICT pm-AMM & SDK integration

SumOne is built natively on the **[PREDICT pm-AMM](https://predict-pm-amm.dev)** (`@pm-amm/sdk` `0.2.0` and `@pm-amm/sdk/math`) rather than wrapping a generic DEX or off-chain feed.

### Why pm-AMM fits categorical probability coherence better than alternatives

| Market mechanism | Limitation for multi-outcome coherence | Why PREDICT pm-AMM works |
| --- | --- | --- |
| **Order books** | Liquidity fragments across separate YES/NO order books for each of 4–32 legs, leaving wide spreads or empty depth when a leg drifts. | Continuous analytical liquidity on every leg allows SumOne to quote and execute bounded corrective swaps at any time. |
| **Constant-product AMM ($x \cdot y = k$)** | Ignores time-to-expiry, causing severe mispricing and toxic LVR as outcome tokens approach binary settlement. | Uses a Gaussian-score curve $P = \Phi((y - x)/L_{\text{eff}})$ with dynamic liquidity decay $L_{\text{eff}} = L_0 \cdot \sqrt{T - t}$, keeping probabilities naturally bounded in $[0, 1]$. |
| **LMSR** | Requires unbounded subsidized collateral and manual $b$-parameter tuning rather than self-sustaining fee capture. | Charges an explicit 2% (`200 bps`) protocol fee on the USDC leg (`FEE_BPS = 200`) and bounds sell-side $z$ to $\pm 5.9$ while maintaining analytical reserve invariants. |
| **Parimutuel pools** | Locks pooled odds until final resolution, making intra-period probability rebalancing impossible. | Each leg in a `GroupMarket` is an independent live pm-AMM pool, so external flow creates real $\sum P(\text{YES}_i) \neq 1$ drift that SumOne can detect, quote, and correct before resolution. |

### Depth of `@pm-amm/sdk` integration in SumOne

1. **Full group & market discovery ([`src/lib/pmamm/snapshot.ts`](src/lib/pmamm/snapshot.ts))**: Uses `client.fetchAllGroups()`, `client.fetchGroup(pda)`, and `PmAmmClient.readOnly(...)` to monitor any 2–32 leg `GroupMarket` on devnet.
2. **Time-decay reserve rescaling ([`src/lib/pmamm/pm-amm-helpers.ts`](src/lib/pmamm/pm-amm-helpers.ts))**: Because on-chain reserves are stored as of `lastAccrualTs`, `marketState()` rescales `reserveYes`, `reserveNo`, and `lZero` to `now` using $L_{\text{eff}} = L_0 \cdot \sqrt{T - t}$ and `capitalPhi` / `phi` / `i80f48ToNumber` from `@pm-amm/sdk/math`—preventing stale-reserve over-quoting (`SlippageExceeded 6007`).
3. **Fee-aware curve quoting & keeper optimization ([`src/lib/pmamm/keeper.ts`](src/lib/pmamm/keeper.ts), [`src/lib/pmamm/live-quote.ts`](src/lib/pmamm/live-quote.ts))**: Strips the 2% USDC fee before curve evaluation, simulates exact post-trade probabilities via `estimateSwapOutput()`, solves exact swap output via `quoteSwap()`, and enforces `minOutput` slippage protection.
4. **Non-custodial & instant devnet execution ([`src/hooks/use-pmamm-client.ts`](src/hooks/use-pmamm-client.ts), [`src/components/trade-preview.tsx`](src/components/trade-preview.tsx))**: Builds `PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT)` for Phantom/Solflare via `AnchorProvider` (or the burner client) and submits real `client.send.swap(...)` instructions after a mandatory pre-sign batch re-read.
5. **On-chain group creation & testing ([`scripts/create-demo-group.cjs`](scripts/create-demo-group.cjs), [`scripts/distort-group.cjs`](scripts/distort-group.cjs))**: Uses `client.flows.createGroup(...)` and `client.send.swap(...)` to deploy and test real multi-outcome groups on Solana devnet.

---

## Architecture

SumOne cleanly separates **server-side OrbitFlare monitoring** from **browser-side transaction signing**:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Browser (Next.js Client)                                                │
│                                                                         │
│  Dashboard / Market Switcher / Coherence / Keeper / TradePreview        │
│   ├── Polls GET /api/group?group=... & GET /api/groups & GET /api/health  │
│   ├── Connected Wallet (Phantom / Solflare / Wallet Standard)           │
│   │     └── AnchorProvider + usePmAmmClient() ──┐                       │
│   └── Instant Burner (localStorage devnet Keypair)                      │
│         └── keypairWallet + createBurnerClient() ─┴─► Public Devnet RPC │
│                                                       (api.devnet...)   │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │ HTTP (same-origin)
                                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Next.js Server (Node.js runtime — credentials isolated here)            │
│                                                                         │
│  GET /api/group  ──► readGroupSnapshot() ──► getPmAmmStack()            │
│  GET /api/health ──► getBlockHeight / getSlot / getLatestBlockhash      │
│                                                                         │
│  config.ts: ORBITFLARE_RPC_URL + ORBITFLARE_WS_URL + LICENSE_KEY        │
│  redact.ts: strips api_key / api-key / URLs from all error responses    │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │ Authenticated HTTPS + WSS
                                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ OrbitFlare Solana Devnet RPC & WebSocket                                │
│  https://devnet.rpc.orbitflare.com  /  wss://devnet.rpc.orbitflare.com  │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │
                                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Solana Devnet · PREDICT pm-AMM Program                                  │
│  Program: GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y                  │
│  mUSDC:   3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ                  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## OrbitFlare infrastructure & usage

SumOne relies on **[OrbitFlare](https://orbitflare.com)** ([Docs](https://docs.orbitflare.com)) as its dedicated Solana Devnet RPC and WebSocket provider for all server-side market monitoring, multi-group discovery, keeper reads, and chain health telemetry.

### Why OrbitFlare is essential for SumOne

Monitoring probability integrity across multi-outcome prediction markets is far more RPC-intensive than reading a single token balance:
- **Multi-group discovery**: SumOne scans every `GroupMarket` account on the PREDICT program (`fetchAllGroups()`) and batch-verifies every attached leg `Market` account (`getMultipleAccountsInfo` in chunks of 100) so the **Markets** switcher surfaces only complete, tradeable categorical groups.
- **Zero-skew multi-leg batch reads**: Whenever SumOne evaluates $\sum P(\text{YES}_i) = 1$, it must fetch the group header and every leg reserve in one consistent snapshot before rescaling $L_{\text{eff}} = L_0 \cdot \sqrt{T - t}$. If public devnet rate-limits (`429 Too Many Requests`) or drops legs, coherence detection must suppress the aggregate rather than guess.
- **Continuous keeper & health telemetry**: Background polling, manual `?fresh=1` re-scans after swaps, and `GET /api/health` (`getBlockHeight`, `getSlot`, `getLatestBlockhash`) require reliable, low-latency devnet RPC capacity.

OrbitFlare solves these bottlenecks by giving SumOne's backend:
- **Dedicated Devnet JSON-RPC throughput** (`ORBITFLARE_RPC_URL`) for deterministic `fetchAllGroups()`, `fetchGroup()`, and batched `getMultipleAccountsInfo()` market reads.
- **Dedicated WebSocket transport** (`ORBITFLARE_WS_URL`) passed into `@solana/web3.js`'s `Connection` (`wsEndpoint`) for confirmed commitment subscriptions.
- **Server-side credential isolation**: Your OrbitFlare license key stays strictly in server environment variables (`ORBITFLARE_RPC_URL`, `ORBITFLARE_WS_URL`, `ORBITFLARE_LICENSE_KEY`), never exposed in browser JavaScript, `NEXT_PUBLIC_*` variables, or client logs.
- **SDK compatibility note**: Because `@pm-amm/sdk`'s `PmAmmClient` requires a standard `@solana/web3.js` `Connection`, SumOne routes all server-side `@pm-amm/sdk` reads and health checks over OrbitFlare's authenticated HTTPS + WSS endpoints through `@solana/web3.js`. If real-time Yellowstone gRPC streaming is added later for an autonomous keeper, the official [`@orbitflare/sdk`](https://github.com/orbitflare/orbitflare-sdk-ts) can be layered alongside `Connection`.

### How OrbitFlare is wired in the codebase

1. **Credential parsing & Devnet safety ([`src/lib/config.ts`](src/lib/config.ts))**:
   - `getServerConfig()` accepts OrbitFlare credentials in **either** format:
     - **Separate URL + key (recommended)**:
       ```dotenv
       ORBITFLARE_RPC_URL="https://devnet.rpc.orbitflare.com"
       ORBITFLARE_WS_URL="wss://devnet.rpc.orbitflare.com"
       ORBITFLARE_LICENSE_KEY="YOUR_ORBITFLARE_LICENSE_KEY"
       ```
     - **Inline query parameter**:
       ```dotenv
       ORBITFLARE_RPC_URL="https://devnet.rpc.orbitflare.com?api_key=YOUR_ORBITFLARE_LICENSE_KEY"
       ORBITFLARE_WS_URL="wss://devnet.rpc.orbitflare.com?api_key=YOUR_ORBITFLARE_LICENSE_KEY"
       ```
   - `parseOrbitflareCredentials()` extracts `baseUrl` and `licenseKey` and constructs the authenticated `rpcUrl` (`?api_key=...`), while `attachWsLicenseKey()` ensures `ORBITFLARE_WS_URL` carries `api_key` when provided separately.
   - `assertDevnetSafety()` explicitly refuses to start in devnet mode if a mainnet RPC URL or the mainnet USDC mint (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) is configured by mistake.
   - If `ORBITFLARE_RPC_URL` is omitted, `getServerConfig()` falls back to `SOLANA_RPC_URL` or `https://api.devnet.solana.com` and marks `orbitflareConfigured: false` so the dashboard never misreports fallback reads as OrbitFlare.

2. **Cached server client ([`src/lib/pmamm/client.server.ts`](src/lib/pmamm/client.server.ts))**:
   - `getPmAmmStack(config)` instantiates a `Connection(config.rpcUrl, { commitment: "confirmed", wsEndpoint: config.wsUrl })` and wraps it with `PmAmmClient.readOnly(connection, programId, collateralMint)`.
   - The client instance is cached on `globalThis.__sumonePmClient` keyed by `rpcUrl | wsUrl | programId | collateralMint` so Next.js hot reloads and concurrent requests reuse connections without leaking sockets.

3. **Multi-market directory, per-group caching, and stale-data honesty ([`src/lib/pmamm/snapshot.ts`](src/lib/pmamm/snapshot.ts))**:
   - `readGroupDirectory()` calls `client.fetchAllGroups()` through OrbitFlare to discover every 2–32 leg `GroupMarket` on the configured PREDICT program, batch-verifies attached leg `Market` accounts via `fetchMarkets()` so uninitialized/incomplete groups are filtered out of **Active**, sorts active groups first, and caches the directory for **15 seconds** (`DIRECTORY_CACHE_TTL_MS = 15_000`) with single-flight coalescing.
   - `readGroupSnapshot()` accepts an optional `groupPda` override, deduplicates concurrent polls per group via `__sumoneSnapshotInFlightMap`, and caches fresh reads per group (up to 32 groups) for **4 seconds** (`CACHE_TTL_MS = 4_000`; bypassed with `?fresh=1` after trade execution or manual refresh).
   - `retryRpc()` retries transient OrbitFlare/RPC failures up to **3 times** with linear backoff (`250ms`, `500ms`).
   - If a fresh read fails after retries, `withStaleFallback()` serves the last confirmed snapshot for up to **120 seconds** (`STALE_TTL_MS = 120_000`) tagged with `stale: true`, `staleSince`, `staleReason`, HTTP `Warning: 110`, and `X-SumOne-Stale: 1`. After 120 seconds, it returns an error rather than masquerading old reserves as live.

4. **Health telemetry & UI visibility ([`src/app/api/health/route.ts`](src/app/api/health/route.ts), [`src/components/sidebar.tsx`](src/components/sidebar.tsx), [`src/components/dashboard.tsx`](src/components/dashboard.tsx))**:
   - `GET /api/health` queries `getBlockHeight("confirmed")`, `getSlot("confirmed")`, and `getLatestBlockhash("confirmed")` with an 8-second timeout through the OrbitFlare connection, reporting latency, provider (`"orbitflare"` vs `"public-devnet"`), and sanitized host (`devnet.rpc.orbitflare.com`).
   - The sidebar **System** card and **Read path** card show live block height, RPC latency, `OrbitFlare` provider status, and a real-time **Browser leak check** (`clean` vs `warning` if `/api[_-]?key=/i` ever appears in `NEXT_PUBLIC_SOLANA_DEVNET_RPC`).

5. **Secret redaction ([`src/lib/pmamm/redact.ts`](src/lib/pmamm/redact.ts))**:
   - `redactRpcSecrets()` strips `api_key=...`, `api-key=...`, and full URL paths/query strings from any error before returning JSON to the client or rendering error banners, keeping only the hostname for debugging.

### OrbitFlare setup checklist (important for Vercel & local dev)

1. **Use Devnet endpoints—not Mainnet regional nodes**:
   - OrbitFlare regional hosts like `ny.rpc.orbitflare.com` serve Solana **Mainnet** by default; SumOne requires **Devnet**:
     - HTTP: `https://devnet.rpc.orbitflare.com`
     - WebSocket: `wss://devnet.rpc.orbitflare.com`
2. **Choose `API Key Only` authentication mode in the OrbitFlare dashboard**:
   - OrbitFlare licenses support two authentication modes: **IP Whitelist** and **API Key Only ("Access from any IP")**.
   - Use **`API Key Only`** for SumOne—especially when deploying to **Vercel**, whose serverless functions execute from rotating AWS IP addresses. Using `IP Whitelist` on Vercel or a rotating ISP IP causes OrbitFlare to reject requests with `403 Forbidden (-32404: IP not whitelisted)`.
3. **Verify OrbitFlare directly via `curl`**:
   ```bash
   set -a
   source .env.local
   set +a

   curl -sS -X POST "${ORBITFLARE_RPC_URL}?api_key=${ORBITFLARE_LICENSE_KEY}" \
     -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","id":1,"method":"getBlockHeight","params":[]}'
   ```
   A healthy response returns a JSON-RPC `result` containing the current Solana devnet block height.

---

## Wallet modes & signing architecture

SumOne keeps three wallet roles strictly separated:

| Role | Purpose | Key handling |
| --- | --- | --- |
| **Creator / CLI wallet** | Optional local script wallet for creating or distorting demo groups (`scripts/`). | Stored in `.secrets/devnet-wallet.json` (gitignored). |
| **Connected wallet** | Primary Web3 mode for Phantom, Solflare, Backpack, and other Wallet Standard extensions. | Private key **never** enters SumOne; signing happens inside the user's extension via `AnchorProvider`. |
| **Burner wallet** | Zero-friction devnet fallback so hackathon judges can test quotes and swaps immediately with no extension install. | Disposable devnet `Keypair` persisted in browser `localStorage` under `sumone-burner`. |

### How Wallet Standard & PREDICT integration work

- **Provider & custom picker ([`src/components/solana-provider.tsx`](src/components/solana-provider.tsx))**:
  - Wraps the app in `ConnectionProvider` (using public devnet `endpoint`), `WalletProvider` (`wallets={[]}`, `autoConnect={false}`), `WalletModalProvider`, and an explicit `WalletPickerModal`.
  - Wallet Standard automatically discovers installed **Phantom**, **Solflare**, Backpack, and other compatible extensions.
  - Selecting a wallet explicitly triggers `select(name)` followed by `connect()` once the adapter binds, displays inline `WalletError` feedback if a connection is rejected or an extension is locked, and never triggers unexpected popups on page reload (`autoConnect={false}`).
- **PREDICT SDK client hook ([`src/hooks/use-pmamm-client.ts`](src/hooks/use-pmamm-client.ts))**:
  - Uses `useConnection()` and `useAnchorWallet()` to construct an `AnchorProvider` and returns `PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint)` (`{ client, connected, walletAddress }`).
- **Unified execution interface ([`src/lib/wallet/use-execution-wallet.ts`](src/lib/wallet/use-execution-wallet.ts))**:
  - Combines the connected wallet and the burner wallet behind one `ExecutionWallet` interface. Connecting a wallet automatically switches the active mode to `connected`; disconnecting falls back cleanly to `burner`.
  - Both modes read devnet SOL and mUSDC balances in the browser from the public Solana devnet RPC (`getMultipleAccountsInfo` + SPL `unpackAccount`), and both expose a faucet top-up button for devnet testing.

---

## Execution safety pipeline

Every swap executed through SumOne's **03 Execution** panel ([`src/components/trade-preview.tsx`](src/components/trade-preview.tsx)) follows this deterministic sequence:

1. **Stage intent**: Select a keeper recommendation, a manual leg trade, or a Stress lab drift trade (`0.25` to `10` mUSDC).
2. **Fetch fresh browser accounts**: Batch-read all active leg markets via `fetchMarkets(wallet.client, pdas)` so the quote reflects current on-chain state.
3. **Compute exact curve quote**: Rescale reserves with `L_eff = L_0·√(T−t)`, deduct the 2% fee on USDC input (`quoteSwap()`), simulate post-trade probability (`estimateSwapOutput()`), and compute `minOutput = quote × (1 − slippageBps)` with a 15-second TTL.
4. **Enforce coherence guardrails**: If a quote moves the group *away* from `100%` (or comes from Stress lab), execution requires an explicit risk-acknowledgment checkbox.
5. **Re-quote immediately before signing**: When the user clicks **Approve & execute**, SumOne performs a brand-new batch RPC read and re-verifies `improves` and `minOutput` before calling `wallet.client.send.swap(marketPda, direction, amountRaw, minOutputRaw)`.
6. **Confirm & re-measure**: Polls `getSignatureStatus` until `confirmed`/`finalized`, displays the Solscan devnet transaction link, refreshes wallet balances, triggers a fresh server snapshot (`?fresh=1`), and logs `Σ before → Σ after` in the **Activity ledger**.

---

## Environment variables & Vercel deployment

### Environment variables reference

| Variable | Scope | Required | Default / Example |
| --- | --- | --- | --- |
| `ORBITFLARE_RPC_URL` | Server only | Recommended | `https://devnet.rpc.orbitflare.com` |
| `ORBITFLARE_WS_URL` | Server only | Recommended | `wss://devnet.rpc.orbitflare.com` |
| `ORBITFLARE_LICENSE_KEY` | Server only | If not in URL | `YOUR_ORBITFLARE_LICENSE_KEY` |
| `SOLANA_RPC_URL` | Server only | Optional fallback | `https://api.devnet.solana.com` |
| `PM_AMM_PROGRAM_ID` | Server & public | Yes | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| `PM_AMM_USDC_MINT` | Server & public | Yes | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |
| `PM_AMM_GROUP_PDA` | Server only | Optional (overrides `config/demo-group.json`) | `2xy9yUG3k5KbXTmF5ZxXuBxSqk1UCD5Z6VqujiXZHPQR` |
| `NEXT_PUBLIC_CLUSTER` | Public / Browser | Yes | `devnet` |
| `NEXT_PUBLIC_SOLANA_DEVNET_RPC` | Public / Browser | Yes | `https://api.devnet.solana.com` |
| `NEXT_PUBLIC_FAUCET_URL` | Public / Browser | Yes | `https://pm-amm-devnet.vercel.app/api/faucet` |
| `KEEPER_WARNING_THRESHOLD` | Server only | Optional | `0.01` (1 pp) |
| `KEEPER_EXECUTION_THRESHOLD` | Server only | Optional | `0.02` (2 pp) |
| `KEEPER_BASE_TRADE_USDC` | Server only | Optional | `2` |
| `KEEPER_MAX_TRADE_USDC` | Server only | Optional | `10` |
| `KEEPER_SLIPPAGE_BPS` | Server only | Optional | `100` (1.00%) |

### Deploying to Vercel

1. Ensure OrbitFlare authentication mode is set to **`API Key Only`** in your OrbitFlare dashboard.
2. Push your repository to GitHub (`.env.local` and `.secrets/` are excluded by `.gitignore`).
3. Import the repository into Vercel and add the variables above under **Project Settings → Environment Variables** (never put `ORBITFLARE_*` values in `NEXT_PUBLIC_*`).
4. Deploy and verify:
   - `GET https://<your-app>.vercel.app/api/health` returns `"ok": true` and `"rpc": { "provider": "orbitflare", ... }`.
   - `GET https://<your-app>.vercel.app/api/group` returns the live PREDICT group snapshot.

---

## Quickstart (local development)

### 1. Install dependencies & configure `.env.local`

```bash
npm install
cp .env.example .env.local
```

Add your OrbitFlare devnet credentials to `.env.local`:

```dotenv
ORBITFLARE_RPC_URL="https://devnet.rpc.orbitflare.com"
ORBITFLARE_WS_URL="wss://devnet.rpc.orbitflare.com"
ORBITFLARE_LICENSE_KEY="YOUR_ORBITFLARE_LICENSE_KEY"

PM_AMM_GROUP_PDA="2xy9yUG3k5KbXTmF5ZxXuBxSqk1UCD5Z6VqujiXZHPQR"
```

*(If `PM_AMM_GROUP_PDA` is omitted, SumOne falls back to `config/demo-group.json`.)*

### 2. Start the development server

```bash
npm run dev
```

Open `http://localhost:3000`. If the configured group cannot be read, the dashboard renders a diagnostic setup state instead of fabricated probabilities.

---

## Funding and creating a demo group (CLI scripts)

SumOne includes Node CJS scripts in `scripts/` for wallet management, group creation, inspection, and controlled drift testing.

> **Note for CLI scripts:** [`scripts/_lib.cjs`](scripts/_lib.cjs) reads `ORBITFLARE_RPC_URL` directly (without appending `ORBITFLARE_LICENSE_KEY`). If you want the CLI scripts to route through OrbitFlare too, pass `?api_key=...` inline in `ORBITFLARE_RPC_URL` when running them, or leave it using `SOLANA_RPC_URL` / public devnet.

### Manage the local script wallet

```bash
npm run wallet:new       # creates .secrets/devnet-wallet.json (gitignored)
npm run wallet:fund      # claims devnet mUSDC (+ SOL if the faucet drips it)
npm run wallet:info      # prints address, balances, and configured group
```

### Create a multi-outcome PREDICT group

```bash
npm run group:create -- \
  --name "SumOne Demo Cup" \
  --legs SOL,ETH,BTC,HYPE \
  --hours 72 \
  --budget 10
```

This submits real devnet transactions (one `GroupMarket` plus one `Market` per leg), updates `config/demo-group.json`, and prints the `PM_AMM_GROUP_PDA` value for `.env.local`.

### Inspect or test drift on a group

```bash
npm run group:show
npm run group:show -- --json

# Quote-only preview (refuses to execute without --yes)
npm run group:distort -- --leg 0 --side yes --amount 10

# Execute a real drift trade on devnet
npm run group:distort -- --leg 0 --side yes --amount 10 --yes
```

---

## API routes

| Route | Description |
| --- | --- |
| `GET /api/group` | Cached (4s per group) `GroupSnapshot` with per-leg probabilities, aggregate sum, coherence status, and keeper recommendation. Supports `?group=<PDA>` to inspect/trade any PREDICT `GroupMarket` and `?fresh=1` to bypass cache. |
| `GET /api/groups` | Cached (15s) `GroupDirectoryResponse` listing all categorical `GroupMarket` accounts (2–32 legs) discovered on devnet via `client.fetchAllGroups()`. Pass `?fresh=1` to bypass cache. |
| `GET /api/health` | Queries `getBlockHeight`, `getSlot`, and `getLatestBlockhash` via OrbitFlare (or fallback RPC), returning provider, host, latency, block height, slot, blockhash, `orbitflareConfigured`, `groupConfigured`, and `clientRpcLeakWarning`. |

On transient RPC failure after a successful read, `/api/group` serves the last good snapshot for up to **120 seconds** with `stale: true`, `staleSince`, `staleReason`, `Warning: 110`, and `X-SumOne-Stale: 1`. Beyond 120 seconds, it returns a structured error (`ApiErrorBody`) rather than stale data.

---

## Testing & verification

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm test            # vitest run (27 tests across 4 files)
npm run build       # production Next.js build
```

The Vitest suite (**27 tests** across `tests/keeper.test.ts`, `tests/keeper-recommendation.test.ts`, `tests/live-quote.test.ts`, and `tests/security.test.ts`) runs deterministically offline and covers:
- Coherence thresholds and status classification
- Fee-aware post-trade probability math (`estimateSwapOutput`)
- Keeper recommendation ranking, tie-breaking, and alternative leg plans
- Exact `quoteSwap()` direction, aggregate improvement, `minOutput` rounding, quote TTL, and leg validation
- Reserve rescaling from `lastAccrualTs` via $L_{\text{eff}}$
- Resolved-market terminal pricing
- RPC secret & API-key redaction in server error messages

---

## Security & integrity guarantees

- **Zero mock data or simulated swaps**: Every displayed probability, quote, balance, and transaction signature comes from live Solana devnet accounts and submitted transactions.
- **Server-side OrbitFlare keys**: `ORBITFLARE_RPC_URL`, `ORBITFLARE_WS_URL`, and `ORBITFLARE_LICENSE_KEY` never leave the server; `/api/health` actively checks `NEXT_PUBLIC_SOLANA_DEVNET_RPC` for accidental `/api[_-]?key=/i` exposure.
- **Non-custodial Wallet Adapter**: Connected wallets sign inside Phantom/Solflare via `AnchorProvider`—private keys never enter application code.
- **Devnet safety guards**: `assertDevnetSafety()` rejects mainnet USDC mints or mainnet RPC URLs when running in `devnet` mode.
- **Gitignore protection**: `.env`, `.env.local`, `.env.*.local`, and `.secrets/` are gitignored.

---

## Repository layout

```text
src/
  app/
    api/
      group/route.ts         Cached/single-flight PREDICT group snapshot endpoint (?group= & ?fresh=1)
      groups/route.ts        On-chain PREDICT GroupMarket directory endpoint (fetchAllGroups)
      health/route.ts        OrbitFlare RPC health, slot, blockhash & leak-check endpoint
    globals.css              Dark theme tokens + wallet modal styling
    layout.tsx               Root layout + SolanaProvider wrapper
    page.tsx                 Dashboard entry page
  components/                Dashboard, GroupSwitcherButton + GroupSwitcherModal,
                             coherence gauge, keeper panel, trade preview,
                             market monitor, session chart, activity ledger, sidebar,
                             SolanaProvider + WalletPickerModal, ConnectWalletButton, WalletCard
  hooks/
    use-pmamm-client.ts      AnchorProvider + PmAmmClient hook for connected wallets
  lib/
    burner/                  Devnet burner keypair, balance reads, faucet helper & React hook
    client/                  Group polling feed, group directory hook, sessionStorage activity
    pmamm/                   Server client, snapshot & directory reader, API error helper,
                             keeper engine, live quotes, pm-AMM helpers, redaction, contracts
    shims/empty-fs.ts        Browser Turbopack alias for @anchor-lang/core's dead fs branch
    wallet/                  Unified Connected + Burner ExecutionWallet hook
    config.ts                Server-only & browser-safe runtime config + OrbitFlare parsing
config/
  demo-group.json            Public PREDICT devnet group metadata (no secrets)
scripts/                     CJS CLI tools for local wallet, group creation, inspection & drift
tests/                       27 deterministic Vitest unit tests
LICENSE                      Apache License, Version 2.0
```

---

## License

SumOne is licensed under the **Apache License, Version 2.0**. See [`LICENSE`](./LICENSE) for the full license text.

```text
Copyright 2026 SumOne Contributors

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```
