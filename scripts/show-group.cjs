#!/usr/bin/env node
/**
 * Read the configured group exactly the way SumOne's server API does and
 * print the aggregate, coherence status and best corrective direction.
 *
 *   npm run group:show
 *   npm run group:show -- --json
 */
const {
  RPC,
  USDC_MINT,
  loadWallet,
  connection,
  clientFor,
  groupPdaFromEnv,
  readGroupSnapshot,
  simulateAggregate,
  thresholdsFromEnv,
  statusFor,
  fmtPct,
  fmtPp,
  short,
  printHeader,
  parseArgs,
  numberFlag,
} = require("./_lib.cjs");

const { flags } = parseArgs();
const asJson = Boolean(flags.json);
const amountUsdc = numberFlag(
  { amount: flags.amount },
  "amount",
  Math.max(1, Number(process.env.KEEPER_BASE_TRADE_USDC || 2)),
);

async function main() {
  const kp = loadWallet();
  const groupPda = groupPdaFromEnv();
  if (!groupPda) {
    throw new Error(
      "No group configured. Set PM_AMM_GROUP_PDA in .env.local, or run `npm run group:create`.",
    );
  }

  const { client } = clientFor(kp);
  const snapshot = await readGroupSnapshot(client, groupPda);
  if (!snapshot) {
    throw new Error(`No group account at ${groupPda.toBase58()} on ${RPC}.`);
  }

  const thresholds = thresholdsFromEnv();
  const status = statusFor(snapshot.sum, thresholds);
  const recommendation = bestCorrection(snapshot, amountUsdc);

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          rpc: RPC,
          collateralMint: USDC_MINT.toBase58(),
          groupPda: groupPda.toBase58(),
          groupId: snapshot.groupId,
          name: snapshot.name,
          legCount: snapshot.legCount,
          activeLegCount: snapshot.active.length,
          aggregate: snapshot.sum,
          deviation: snapshot.sum - thresholds.target,
          status,
          thresholds,
          endsAt: new Date(snapshot.endTs * 1000).toISOString(),
          outcomes: snapshot.outcomes.map((outcome) => ({
            index: outcome.index,
            name: outcome.name,
            marketPda: outcome.marketPda,
            probability: outcome.price,
            active: outcome.active,
            resolved: outcome.resolved,
          })),
          recommendation,
        },
        null,
        2,
      ),
    );
    return;
  }

  printHeader(`SumOne · ${snapshot.name}`);
  console.log(`rpc         ${RPC}`);
  console.log(`group       ${groupPda.toBase58()}`);
  console.log(`id          #${snapshot.groupId}`);
  console.log(`legs        ${snapshot.active.length}/${snapshot.legCount} active`);
  console.log(`closes      ${new Date(snapshot.endTs * 1000).toISOString()}`);
  console.log(`Σ YES       ${fmtPct(snapshot.sum)}`);
  console.log(`deviation   ${fmtPp(snapshot.sum - 1)}`);
  console.log(`status      ${status.toUpperCase()}`);

  printHeader("Legs");
  for (const outcome of snapshot.outcomes) {
    console.log(
      `  ${String(outcome.index).padStart(2, "0")}  ${outcome.name.padEnd(
        22,
      )} ${fmtPct(outcome.price).padStart(8)}  ${
        outcome.active ? "active  " : "terminal"
      }  ${short(outcome.marketPda)}`,
    );
  }

  printHeader("Best corrective swap (simulated)");
  if (!recommendation) {
    console.log("No active leg can be traded.");
    return;
  }
  console.log(
    `action      ${
      recommendation.direction === "usdcToNo" ? "BUY NO" : "BUY YES"
    } on ${recommendation.name}`,
  );
  console.log(`amount      ${amountUsdc.toFixed(2)} mUSDC`);
  console.log(`quote out   ${(recommendation.quote.out / 1e6).toFixed(6)} tokens`);
  console.log(
    `fee         ${(recommendation.quote.fee / 1e6).toFixed(6)} mUSDC (2%)`,
  );
  console.log(
    `Σ after     ${fmtPct(recommendation.after)} (${fmtPp(
      recommendation.after - 1,
    )})`,
  );
  console.log(
    `improvement ${(recommendation.improvement * 100).toFixed(2)} pp`,
  );
  console.log(`min output  ${recommendation.minOutput} raw units (1% slippage)`);
  console.log("\nRead-only. Nothing was signed or sent.");
}

function bestCorrection(snapshot, amountUsdc) {
  const amountRaw = Math.round(amountUsdc * 1e6);
  let best = null;
  for (const outcome of snapshot.active) {
    for (const side of ["yes", "no"]) {
      try {
        const sim = simulateAggregate(snapshot.outcomes, outcome.index, side, amountRaw);
        const improvement = Math.abs(snapshot.sum - 1) - Math.abs(sim.next - 1);
        if (!best || improvement > best.improvement) {
          best = {
            legIndex: outcome.index,
            name: outcome.name,
            marketPda: outcome.marketPda,
            direction: side === "yes" ? "usdcToYes" : "usdcToNo",
            amountUsdc,
            before: snapshot.sum,
            after: sim.next,
            improvement,
            quote: sim.quote,
            nextProbability: sim.nextPrice,
            minOutput: Math.floor((sim.quote.out * 9900) / 10_000),
          };
        }
      } catch {
        // Resolved / expired / illiquid leg: skip it.
      }
    }
  }
  return best;
}

main().catch((error) => {
  console.error(`\n✖ ${error.message || error}\n`);
  process.exit(1);
});
