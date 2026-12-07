#!/usr/bin/env node
/**
 * Create a real multi-outcome GroupMarket on PREDICT devnet.
 *
 * The group uses the deployment's mUSDC collateral, seeds each leg with
 * `budgetPerLegUsdc` of liquidity, and writes the public metadata to
 * config/demo-group.json. It never writes secrets there.
 *
 *   npm run group:create
 *   npm run group:create -- --name "SumOne Demo Cup" --legs SOL,ETH,BTC,HYPE --hours 72 --budget 10
 */
const {
  RPC,
  USDC_MINT,
  loadWallet,
  ensureFunds,
  connection,
  clientFor,
  groupPdaFromEnv,
  readGroupSnapshot,
  fmtPct,
  short,
  writeDemoGroup,
  printHeader,
  parseArgs,
  intFlag,
  numberFlag,
} = require("./_lib.cjs");

const { flags } = parseArgs();
const name =
  typeof flags.name === "string" && flags.name.trim()
    ? flags.name.trim()
    : "SumOne Demo Cup";
const legNames = (
  typeof flags.legs === "string" && flags.legs.trim()
    ? flags.legs.split(",")
    : ["SOL", "ETH", "BTC", "HYPE"]
)
  .map((leg) => leg.trim())
  .filter(Boolean);
const hours = numberFlag(flags, "hours", 72);
const durationSecs = Math.max(1, Math.round(hours * 3600));
const budgetPerLegUsdc = numberFlag(flags, "budget", 10);
const force = Boolean(flags.force);
const dryRun = Boolean(flags.dryRun);

async function main() {
  if (legNames.length < 2 || legNames.length > 32) {
    throw new Error("A group needs between 2 and 32 leg names.");
  }
  for (const leg of legNames) {
    if (Buffer.byteLength(leg, "utf8") > 32) {
      throw new Error(`Leg name is longer than 32 bytes: ${leg}`);
    }
  }
  if (durationSecs < 300) {
    throw new Error("Duration must be at least 5 minutes (0.084 hours).");
  }
  if (!(budgetPerLegUsdc >= 1)) {
    throw new Error("Budget per leg must be at least 1 mUSDC.");
  }

  const existing = groupPdaFromEnv();
  if (existing && !force && !dryRun) {
    throw new Error(
      `A group is already configured (${existing.toBase58()}). Re-run with --force to create another one.`,
    );
  }

  const kp = loadWallet();
  const totalUsdc = budgetPerLegUsdc * legNames.length;
  printHeader("Create a PREDICT group");
  console.log(`wallet      ${kp.publicKey.toBase58()}`);
  console.log(`rpc         ${RPC}`);
  console.log(`collateral  ${USDC_MINT.toBase58()} (mUSDC, 6 dp)`);
  console.log(`name        ${name}`);
  console.log(`legs        ${legNames.length} · ${legNames.join(" / ")}`);
  console.log(
    `duration    ${hours} h (${new Date(
      (Math.floor(Date.now() / 1000) + durationSecs) * 1000,
    ).toISOString()})`,
  );
  console.log(`liquidity   ${budgetPerLegUsdc} mUSDC per leg · ${totalUsdc} total`);
  console.log(
    `seed price  ${(100 / legNames.length).toFixed(2)}% per leg at creation`,
  );
  console.log("\nThis creates 1 group header + one market per leg, each with a");
  console.log("real deposit, in separate confirmed transactions.");

  if (dryRun) {
    console.log("\nDry run: nothing was signed or sent.");
    return;
  }

  const { sol, usdc, conn } = await ensureFunds(kp, {
    minSol: 0.05,
    minUsdc: totalUsdc + 1,
  });
  console.log(`\nbalance     ${sol.toFixed(4)} SOL · ${usdc.toFixed(2)} mUSDC`);
  if (usdc < totalUsdc) {
    throw new Error(
      `Need at least ${totalUsdc} mUSDC for liquidity; wallet has ${usdc.toFixed(2)}.`,
    );
  }

  const { client } = clientFor(kp);
  let step = 0;
  const result = await client.flows.createGroup(
    {
      name,
      legNames,
      durationSecs,
      budgetPerLegUsdc,
    },
    (label, index) => {
      step += 1;
      console.log(
        `  [${String(index || step).padStart(2, "0")}] ${label}`,
      );
    },
  );

  const groupPda = result.groupPda;
  console.log(`\ncreated     ${groupPda}`);
  console.log(`groupId     #${result.groupId}`);
  console.log(`leg markets ${result.legMarketIds.join(", ")}`);

  const snapshot = await readGroupSnapshot(client, groupPda);
  if (!snapshot) {
    throw new Error(
      `The create flow returned ${groupPda}, but the group is not readable yet. Re-run \`npm run group:show\` in a few seconds.`,
    );
  }

  printHeader("On-chain verification");
  console.log(`name        ${snapshot.name}`);
  console.log(`group       ${groupPda}`);
  console.log(`legs        ${snapshot.active.length}/${snapshot.legCount} active`);
  console.log(`Σ YES       ${fmtPct(snapshot.sum)}`);
  console.log(`closes      ${new Date(snapshot.endTs * 1000).toISOString()}`);
  for (const outcome of snapshot.outcomes) {
    console.log(
      `  ${String(outcome.index).padStart(2, "0")}  ${outcome.name.padEnd(
        20,
      )} ${fmtPct(outcome.price).padStart(8)}  ${short(outcome.marketPda)}`,
    );
  }
  if (Math.abs(snapshot.sum - 1) > 0.02) {
    console.log(
      `\n⚠ Seed sum is ${fmtPct(
        snapshot.sum,
      )}; wait for the next accrual or check the creation transactions.`,
    );
  }

  const meta = {
    network: "devnet",
    name,
    groupPda,
    groupId: result.groupId,
    legMarketIds: result.legMarketIds,
    legNames,
    durationSecs,
    budgetPerLegUsdc,
    programId: client.programId.toBase58(),
    collateralMint: USDC_MINT.toBase58(),
    createdAt: new Date().toISOString(),
    creator: kp.publicKey.toBase58(),
    note: "Public on-chain metadata. Never put secrets in this file.",
  };
  const file = writeDemoGroup(meta);
  console.log(`\nmetadata    ${file}`);
  console.log("\nAdd this line to .env.local (the env value wins over config):");
  console.log(`PM_AMM_GROUP_PDA="${groupPda}"`);
  console.log("\nThen restart `npm run dev`. Verify with `npm run group:show`.");
  console.log(
    `Solscan    https://solscan.io/account/${groupPda}?cluster=devnet`,
  );
  console.log(
    `\nExplorer is authoritative; this script only reports accounts it actually read (block height ${await conn.getBlockHeight()}).`,
  );
}

main().catch((error) => {
  console.error(`\n✖ ${error.message || error}\n`);
  process.exit(1);
});
