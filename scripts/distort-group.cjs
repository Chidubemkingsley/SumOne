#!/usr/bin/env node
/**
 * Deliberately create (or correct) probability drift with a real swap.
 *
 * Buying YES on one leg pushes Σ P(YES) up; buying NO pushes it down. The
 * script always quotes first, prints the expected post-trade aggregate, and
 * refuses to send unless `--yes` is passed. That is the same fresh-quote +
 * explicit-approval rule the dashboard uses.
 *
 *   npm run group:distort -- --leg 0 --side yes --amount 10
 *   npm run group:distort -- --leg 0 --side yes --amount 10 --yes
 *   npm run group:distort -- --leg 2 --side no --amount 5 --yes --repeat 2
 */
const fs = require("node:fs");
const path = require("node:path");
const { PublicKey } = require("@solana/web3.js");
const {
  ROOT,
  RPC,
  loadWallet,
  connection,
  clientFor,
  groupPdaFromEnv,
  readGroupSnapshot,
  simulateAggregate,
  solBalance,
  tokenBalance,
  quoteSwap,
  minOutput,
  fmtPct,
  fmtPp,
  short,
  printHeader,
  parseArgs,
  intFlag,
  numberFlag,
} = require("./_lib.cjs");

const { flags } = parseArgs();
const legIndex = intFlag(flags, "leg", 0);
const side = flags.side === "no" ? "no" : "yes";
const amountUsdc = numberFlag(flags, "amount", 2);
const slippageBps = Math.max(
  1,
  Math.min(2_000, intFlag(flags, "slippage", 200)),
);
const repeat = Math.max(1, intFlag(flags, "repeat", 1));
const approved = Boolean(flags.yes);
const amountRaw = Math.round(amountUsdc * 1e6);

function appendTrade(record) {
  const file = path.join(ROOT, "config", "demo-trades.json");
  let entries = [];
  if (fs.existsSync(file)) {
    try {
      entries = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!Array.isArray(entries)) entries = [];
    } catch {
      entries = [];
    }
  }
  entries.push(record);
  fs.writeFileSync(file, `${JSON.stringify(entries, null, 2)}\n`);
  return file;
}

async function main() {
  if (!Number.isFinite(amountUsdc) || amountUsdc < 0.25) {
    throw new Error("Amount must be at least 0.25 mUSDC.");
  }
  const groupPda = groupPdaFromEnv();
  if (!groupPda) {
    throw new Error(
      "No group configured. Set PM_AMM_GROUP_PDA in .env.local, or create one with `npm run group:create`.",
    );
  }

  const kp = loadWallet();
  const { conn, client } = clientFor(kp);
  const [sol, usdc] = await Promise.all([
    solBalance(conn, kp.publicKey),
    tokenBalance(conn, kp.publicKey),
  ]);

  printHeader("Drift / correction simulation");
  console.log(`wallet      ${kp.publicKey.toBase58()}`);
  console.log(`group       ${groupPda.toBase58()}`);
  console.log(`side        ${side === "yes" ? "BUY YES" : "BUY NO"}`);
  console.log(`leg         index ${legIndex}`);
  console.log(`amount      ${amountUsdc.toFixed(2)} mUSDC × ${repeat}`);
  console.log(`slippage    ${slippageBps} bps`);
  console.log(`balance     ${sol.toFixed(4)} SOL · ${usdc.toFixed(2)} mUSDC`);

  let snapshot = await readGroupSnapshot(client, groupPda);
  if (!snapshot) {
    throw new Error(`No group at ${groupPda.toBase58()}.`);
  }

  const leg = snapshot.outcomes.find((outcome) => outcome.index === legIndex);
  if (!leg) throw new Error(`Group has no leg at index ${legIndex}.`);
  if (!leg.active) throw new Error(`Leg ${legIndex} is resolved or expired.`);

  const direction = side === "yes" ? "usdcToYes" : "usdcToNo";
  const quote = quoteSwap(leg.market, direction, amountRaw);
  const minOut = minOutput(quote, slippageBps);
  const sim = simulateAggregate(snapshot.outcomes, legIndex, side, amountRaw);

  console.log(`\nleg         ${leg.name} (${short(leg.marketPda)})`);
  console.log(`price now   ${fmtPct(leg.price)}`);
  console.log(`quote out   ${(quote.out / 1e6).toFixed(6)} ${side.toUpperCase()}`);
  console.log(`fee         ${(quote.fee / 1e6).toFixed(6)} mUSDC (2%)`);
  console.log(`min output  ${minOut} raw (${(minOut / 1e6).toFixed(6)})`);
  console.log(`Σ now       ${fmtPct(snapshot.sum)}`);
  console.log(`Σ after     ${fmtPct(sim.next)} (estimate)`);
  console.log(
    `drift       ${fmtPp(sim.next - 1)} after · currently ${fmtPp(
      snapshot.sum - 1,
    )}`,
  );

  if (usdc < amountUsdc * repeat) {
    if (approved) {
      throw new Error(
        `Wallet has ${usdc.toFixed(2)} mUSDC but this needs ${(
          amountUsdc * repeat
        ).toFixed(2)}. The PREDICT faucet is capped per day; retry when its window resets.`,
      );
    }
    console.log(
      `\n⚠ Wallet only has ${usdc.toFixed(
        2,
      )} mUSDC; the plan above is a simulation until it is funded.`,
    );
  }
  if (approved && sol < 0.002) {
    throw new Error(
      `Wallet has ${sol.toFixed(4)} SOL; at least 0.002 is needed for fees.`,
    );
  }

  if (!approved) {
    console.log("\nApproval missing. Re-run the same command with --yes to send.");
    console.log("No transaction was signed.");
    return;
  }

  printHeader("Sending");
  const results = [];
  for (let i = 0; i < repeat; i++) {
    // Re-quote every iteration; accounts and L_eff move between transactions.
    snapshot = await readGroupSnapshot(client, groupPda);
    if (!snapshot) throw new Error("Group disappeared mid-run.");
    const freshLeg = snapshot.outcomes.find((o) => o.index === legIndex);
    if (!freshLeg || !freshLeg.active) {
      throw new Error(`Leg ${legIndex} is no longer active.`);
    }
    const freshQuote = quoteSwap(freshLeg.market, direction, amountRaw);
    const freshMin = minOutput(freshQuote, slippageBps);
    console.log(
      `\n[${i + 1}/${repeat}] quote ${(freshQuote.out / 1e6).toFixed(
        6,
      )} · min ${(freshMin / 1e6).toFixed(6)} · Σ before ${fmtPct(
        snapshot.sum,
      )}`,
    );

    const signature = await client.send.swap(
      new PublicKey(freshLeg.marketPda),
      direction,
      amountRaw,
      freshMin,
    );
    console.log(`signature   ${signature}`);
    console.log(
      `solscan     https://solscan.io/tx/${signature}?cluster=devnet`,
    );

    const confirmed = await conn.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!confirmed) {
      throw new Error(
        `Transaction ${signature} was not found after send; do not assume it landed.`,
      );
    }
    const after = await readGroupSnapshot(client, groupPda);
    if (!after) throw new Error("Group unreadable after the swap.");
    console.log(
      `confirmed   slot ${confirmed.slot} · Σ after ${fmtPct(after.sum)}`,
    );

    results.push({
      signature,
      slot: confirmed.slot,
      legIndex,
      legName: freshLeg.name,
      side,
      amountUsdc,
      quoteOut: freshQuote.out / 1e6,
      minOut: freshMin / 1e6,
      aggregateBefore: snapshot.sum,
      aggregateAfter: after.sum,
      at: new Date().toISOString(),
    });
    await new Promise((resolve) => setTimeout(resolve, 1_200));
  }

  const file = appendTrade({
    network: "devnet",
    groupPda: groupPda.toBase58(),
    wallet: kp.publicKey.toBase58(),
    collateralMint: client.collateralMint.toBase58(),
    swaps: results,
  });
  console.log(`\nrecorded    ${file}`);
  console.log(`rpc         ${RPC}`);
  console.log("Every signature above was confirmed from the chain.");
}

main().catch((error) => {
  console.error(`\n✖ ${error.message || error}\n`);
  process.exit(1);
});
