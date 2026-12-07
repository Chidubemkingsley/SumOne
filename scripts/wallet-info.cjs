#!/usr/bin/env node
const {
  WALLET_FILE,
  loadWallet,
  connection,
  solBalance,
  tokenBalance,
  usdcAta,
  readDemoGroup,
  groupPdaFromEnv,
  readGroupSnapshot,
  clientFor,
  fmtPct,
  fmtPp,
  short,
  printHeader,
} = require("./_lib.cjs");

(async () => {
  const kp = loadWallet();
  const conn = connection();
  const [sol, usdc] = await Promise.all([
    solBalance(conn, kp.publicKey),
    tokenBalance(conn, kp.publicKey),
  ]);

  printHeader("SumOne wallet");
  console.log(`address     ${kp.publicKey.toBase58()}`);
  console.log(`key file    ${WALLET_FILE}`);
  console.log(`SOL         ${sol.toFixed(4)}`);
  console.log(`mUSDC       ${usdc.toFixed(2)}`);
  console.log(`mUSDC ATA   ${usdcAta(kp.publicKey).toBase58()}`);
  console.log(
    `solscan     https://solscan.io/account/${kp.publicKey.toBase58()}?cluster=devnet`,
  );

  const groupPda = groupPdaFromEnv();
  if (!groupPda) {
    console.log("\nNo group configured yet. Run `npm run group:create`.");
    return;
  }

  const { client } = clientFor(kp);
  const snapshot = await readGroupSnapshot(client, groupPda);
  if (!snapshot) {
    console.log(`\nConfigured group ${groupPda.toBase58()} was not found.`);
    return;
  }

  printHeader("Configured group");
  console.log(`name        ${snapshot.name}`);
  console.log(`group       ${groupPda.toBase58()}`);
  console.log(`id          #${snapshot.groupId}`);
  console.log(`legs        ${snapshot.active.length}/${snapshot.legCount} active`);
  console.log(`resolved    ${snapshot.resolved}`);
  console.log(
    `closes      ${new Date(snapshot.endTs * 1000).toISOString()}`,
  );
  console.log(`Σ YES       ${fmtPct(snapshot.sum)}`);
  console.log(`deviation   ${fmtPp(snapshot.sum - 1)}`);

  console.log("\nLegs");
  for (const outcome of snapshot.outcomes) {
    console.log(
      `  ${String(outcome.index + 1).padStart(2, "0")}  ${outcome.name.padEnd(
        18,
      )} ${fmtPct(outcome.price).padStart(8)}  ${
        outcome.active ? "active  " : "terminal"
      }  ${short(outcome.marketPda)}`,
    );
  }

  const meta = readDemoGroup();
  if (meta?.groupPda && meta.groupPda !== groupPda.toBase58()) {
    console.log(
      `\nNote: config/demo-group.json points at ${short(
        meta.groupPda,
      )}, but the env override wins.`,
    );
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
