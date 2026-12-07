/**
 * Shared CJS helpers for the SumOne devnet scripts.
 *
 * CommonJS on purpose: @anchor-lang/core is CJS, so the SDK's ESM build fails
 * under raw Node. The dashboard uses the ESM build through the Next bundler.
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
} = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const {
  capitalPhi,
  estimateSwapOutput,
  i80f48ToNumber,
  phi,
} = require("@pm-amm/sdk/math");

const ROOT = process.cwd();
const WALLET_FILE =
  process.env.WALLET || path.join(ROOT, ".secrets", "devnet-wallet.json");
const RPC =
  process.env.ORBITFLARE_RPC_URL ||
  process.env.SOLANA_RPC_URL ||
  process.env.RPC_URL ||
  "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.PM_AMM_PROGRAM_ID ||
    "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
const USDC_MINT = new PublicKey(
  process.env.PM_AMM_USDC_MINT ||
    "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
);
const FAUCET_URL =
  process.env.FAUCET_URL ||
  process.env.NEXT_PUBLIC_FAUCET_URL ||
  "https://pm-amm-devnet.vercel.app/api/faucet";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(...args) {
  console.log(...args);
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function walletExists() {
  return fs.existsSync(WALLET_FILE);
}

function createWallet({ force = false } = {}) {
  ensureDir(path.dirname(WALLET_FILE));
  if (fs.existsSync(WALLET_FILE) && !force) {
    return loadWallet();
  }
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)), {
    mode: 0o600,
  });
  return kp;
}

function loadWallet() {
  if (!fs.existsSync(WALLET_FILE)) {
    fail(
      `No wallet at ${WALLET_FILE}. Run \`npm run wallet:new\` first.`,
    );
  }
  const raw = JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"));
  if (!Array.isArray(raw) || raw.length !== 64) {
    fail(`${WALLET_FILE} is not a 64-byte Solana keypair JSON.`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function connection() {
  return new Connection(RPC, { commitment: "confirmed" });
}

function clientFor(kp) {
  const conn = connection();
  const provider = new AnchorProvider(conn, new Wallet(kp), {
    commitment: "confirmed",
  });
  return {
    conn,
    client: PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT),
  };
}

function usdcAta(owner) {
  return getAssociatedTokenAddressSync(USDC_MINT, owner);
}

async function solBalance(conn, owner) {
  return (await conn.getBalance(owner)) / LAMPORTS_PER_SOL;
}

async function tokenBalance(conn, owner) {
  try {
    const balance = await conn.getTokenAccountBalance(usdcAta(owner));
    return Number(balance.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}

async function requestFaucet(wallet, { role = "builder" } = {}) {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: wallet.toBase58(), role }),
  });
  const retryAfter = Number(res.headers.get("retry-after")) || 0;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const wait =
      retryAfter > 0 ? ` Retry after ~${Math.ceil(retryAfter / 60)} min.` : "";
    fail(`Faucet ${res.status}: ${body.error || "request failed"}.${wait}`);
  }
  if (!body.signature) {
    fail("The faucet returned no signature; refusing to assume it worked.");
  }
  log(`faucet tx  ${body.signature}`);
  const conn = connection();
  await conn.confirmTransaction(body.signature, "confirmed");
  return body;
}

async function ensureFunds(kp, { minSol = 0.02, minUsdc = 0 } = {}) {
  const conn = connection();
  let sol = await solBalance(conn, kp.publicKey);
  let usdc = await tokenBalance(conn, kp.publicKey);

  if (sol < minSol || usdc < minUsdc) {
    log(
      `wallet low (${sol.toFixed(3)} SOL, ${usdc.toFixed(2)} mUSDC); requesting faucet…`,
    );
    const result = await requestFaucet(kp.publicKey, { role: "builder" });
    sol = await solBalance(conn, kp.publicKey);
    usdc = await tokenBalance(conn, kp.publicKey);
    if (result.sol) log(`faucet SOL  ${result.sol}`);
  }

  if (sol < minSol) {
    log(
      `\n⚠ Only ${sol.toFixed(3)} SOL. The faucet is rate-limited; fund ${kp.publicKey.toBase58()} at https://faucet.solana.com if needed.\n`,
    );
  }
  if (usdc < minUsdc) {
    fail(
      `Need ${minUsdc} mUSDC but the wallet has ${usdc.toFixed(
        2,
      )}. The PREDICT faucet is capped; try again when its window resets.`,
    );
  }
  return { sol, usdc, conn };
}

function marketState(market, now = Math.floor(Date.now() / 1000)) {
  const endTs = market.endTs.toNumber();
  const lZero = i80f48ToNumber(market.lZero);
  const secondsLeft = Math.max(endTs - now, 0);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast =
    lZero * Math.sqrt(Math.max(endTs - market.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(market.reserveYes) * scale;
  const y = i80f48ToNumber(market.reserveNo) * scale;
  const winner =
    market.winningSide === 1 ? "yes" : market.winningSide === 2 ? "no" : null;
  const price = market.resolved
    ? winner === "yes"
      ? 1
      : winner === "no"
        ? 0
        : 0.5
    : lEff > 0
      ? capitalPhi((y - x) / lEff)
      : 0.5;
  return {
    x,
    y,
    lEff,
    price,
    winner,
    secondsLeft,
    expired: secondsLeft === 0,
    resolved: market.resolved,
  };
}

// --- Exact pm-AMM swap math, mirrored from src/lib/pmamm/pm-amm-helpers.ts ---
const FEE_BPS = 200;
const Z_CLAMP = 5.9;
const curveBase = (u) => u * capitalPhi(u) + phi(u);

function solveU(f, target, increasing) {
  let lo = -40;
  let hi = 40;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const value = f(mid);
    if (increasing ? value < target : value > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function xFromY(y, L) {
  return y - L * solveU(curveBase, y / L, true);
}

function yFromX(x, L) {
  const u = solveU((v) => curveBase(v) - v, x / L, false);
  return x + u * L;
}

function curveOut(state, direction, amountIn) {
  const { x, y, lEff: L } = state;
  const clampZ = (z) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));
  switch (direction) {
    case "usdcToYes":
      return amountIn + (x - xFromY(y + amountIn, L));
    case "usdcToNo":
      return amountIn + (y - yFromX(x + amountIn, L));
    case "yesToUsdc":
      return y - L * curveBase(clampZ((y - x - amountIn) / L));
    case "noToUsdc": {
      const z = clampZ((y - x + amountIn) / L);
      return x - L * (curveBase(z) - z);
    }
    case "yesToNo":
      return y - yFromX(x + amountIn, L);
    case "noToYes":
      return x - xFromY(y + amountIn, L);
    default:
      throw new Error(`Unknown swap direction: ${direction}`);
  }
}

function quoteSwap(market, direction, amountIn, now = Math.floor(Date.now() / 1000)) {
  const state = marketState(market, now);
  if (state.resolved || state.expired) {
    throw new Error("market is resolved or expired: no swaps");
  }
  const usdcIn = direction === "usdcToYes" || direction === "usdcToNo";
  const usdcOut = direction === "yesToUsdc" || direction === "noToUsdc";
  const feeIn = usdcIn ? Math.floor((amountIn * FEE_BPS) / 10_000) : 0;
  const gross = Math.max(
    Math.floor(curveOut(state, direction, amountIn - feeIn)),
    0,
  );
  const feeOut = usdcOut ? Math.floor((gross * FEE_BPS) / 10_000) : 0;
  const out = gross - feeOut;
  return {
    out,
    fee: feeIn + feeOut,
    avgPrice: amountIn > 0 ? out / amountIn : 0,
  };
}

function minOutput(quote, slippageBps = 100) {
  return Math.floor((quote.out * (10_000 - slippageBps)) / 10_000);
}

/**
 * Aggregate YES probability if `amountRaw` is swapped into one leg.
 * Fee-aware: the 2% swap fee is removed before the curve sees the input.
 */
function simulateAggregate(outcomes, legIndex, side, amountRaw) {
  const active = outcomes.filter((outcome) => outcome.active);
  const target = active.find((outcome) => outcome.index === legIndex);
  if (!target) throw new Error(`No active leg at index ${legIndex}`);

  const state = marketState(target.market);
  const direction = side === "yes" ? "usdcToYes" : "usdcToNo";
  const quote = quoteSwap(target.market, direction, amountRaw);
  const netIn = amountRaw - Math.floor((amountRaw * FEE_BPS) / 10_000);
  const sim = estimateSwapOutput(state.x, state.y, state.lEff, netIn, side);
  const nextPrice = Math.max(0, Math.min(1, sim.priceAfter));
  const next = active.reduce(
    (total, outcome) =>
      total + (outcome.index === legIndex ? nextPrice : outcome.price),
    0,
  );
  return { next, quote, nextPrice, state };
}

function thresholdsFromEnv() {
  const warning = Math.max(
    0,
    Number(process.env.KEEPER_WARNING_THRESHOLD || 0.01),
  );
  const execution = Math.max(
    warning,
    Number(process.env.KEEPER_EXECUTION_THRESHOLD || 0.02),
  );
  return { target: 1, warning, execution };
}

function statusFor(aggregate, thresholds = thresholdsFromEnv()) {
  const drift = Math.abs(aggregate - thresholds.target);
  if (drift >= thresholds.execution) return "incoherent";
  if (drift >= thresholds.warning) return "warning";
  return "coherent";
}

function parseArgs(argv = process.argv.slice(2)) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const [rawKey, inline] = token.slice(2).split("=");
      const key = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (inline !== undefined) {
        flags[key] = inline;
      } else if (argv[i + 1] && !argv[i + 1].startsWith("--")) {
        flags[key] = argv[++i];
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

function intFlag(flags, key, fallback) {
  const value = flags[key];
  if (value === undefined || value === true) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function numberFlag(flags, key, fallback) {
  const value = flags[key];
  if (value === undefined || value === true) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function decodeName(bytes) {
  return Buffer.from(bytes || [])
    .toString("utf8")
    .replace(/\0/g, "")
    .trim();
}

function fmtPct(value, digits = 2) {
  return `${(value * 100).toFixed(digits)}%`;
}

function fmtPp(value, digits = 2) {
  const n = value * 100;
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)} pp`;
}

function short(address, start = 6, end = 6) {
  if (!address) return "—";
  return `${address.slice(0, start)}…${address.slice(-end)}`;
}

function readDemoGroup() {
  const file = path.join(ROOT, "config", "demo-group.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeDemoGroup(meta) {
  const file = path.join(ROOT, "config", "demo-group.json");
  fs.writeFileSync(file, `${JSON.stringify(meta, null, 2)}\n`);
  return file;
}

function groupPdaFromEnv() {
  const fromEnv = process.env.PM_AMM_GROUP_PDA?.trim();
  const fromConfig = readDemoGroup()?.groupPda?.trim();
  const value = fromEnv || fromConfig;
  if (!value) return null;
  try {
    return new PublicKey(value);
  } catch {
    fail(`Configured group PDA is invalid: ${value}`);
  }
}

async function readGroupSnapshot(client, groupPda) {
  const group = await client.fetchGroup(groupPda);
  if (!group) return null;
  const now = Math.floor(Date.now() / 1000);
  const legCount = group.legCount;
  const slots = group.legs.slice(0, legCount);
  const markets = await client.program.account.market.fetchMultiple(slots);
  const outcomes = [];
  for (let i = 0; i < legCount; i++) {
    const market = markets[i];
    if (!market) continue;
    const state = marketState(market, now);
    outcomes.push({
      index: i,
      market,
      marketPda: slots[i].toBase58(),
      marketId: market.marketId.toString(),
      name: decodeName(market.name),
      price: state.price,
      secondsLeft: state.secondsLeft,
      resolved: market.resolved,
      active: !market.resolved && state.secondsLeft > 0,
      lEff: state.lEff,
      x: state.x,
      y: state.y,
    });
  }
  const active = outcomes.filter((outcome) => outcome.active);
  const sum = active.reduce((total, outcome) => total + outcome.price, 0);
  return {
    group,
    now,
    legCount,
    outcomes,
    active,
    sum,
    name: decodeName(group.name),
    groupId: group.groupId.toString(),
    endTs: group.endTs.toNumber(),
    resolved: group.resolved,
  };
}

function printHeader(title) {
  log(`\n${title}`);
  log("─".repeat(Math.min(78, title.length + 2)));
}

module.exports = {
  ROOT,
  WALLET_FILE,
  RPC,
  PROGRAM_ID,
  USDC_MINT,
  FAUCET_URL,
  sleep,
  log,
  fail,
  walletExists,
  createWallet,
  loadWallet,
  connection,
  clientFor,
  usdcAta,
  solBalance,
  tokenBalance,
  requestFaucet,
  ensureFunds,
  marketState,
  quoteSwap,
  minOutput,
  simulateAggregate,
  thresholdsFromEnv,
  statusFor,
  parseArgs,
  intFlag,
  numberFlag,
  decodeName,
  fmtPct,
  fmtPp,
  short,
  readDemoGroup,
  writeDemoGroup,
  groupPdaFromEnv,
  readGroupSnapshot,
  printHeader,
};
