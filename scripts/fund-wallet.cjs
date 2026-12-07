#!/usr/bin/env node
const {
  WALLET_FILE,
  loadWallet,
  ensureFunds,
  printHeader,
} = require("./_lib.cjs");

(async () => {
  const kp = loadWallet();
  printHeader("Fund the SumOne devnet wallet");
  console.log(`wallet     ${kp.publicKey.toBase58()}`);
  console.log(`key file   ${WALLET_FILE}\n`);

  const { sol, usdc } = await ensureFunds(kp, {
    minSol: 0.05,
    minUsdc: 50,
  });

  console.log(`SOL        ${sol.toFixed(4)}`);
  console.log(`mUSDC      ${usdc.toFixed(2)}`);
  console.log("\nThe PREDICT faucet allows 1 claim per wallet per hour.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
