#!/usr/bin/env node
const {
  WALLET_FILE,
  createWallet,
  loadWallet,
  log,
  printHeader,
} = require("./_lib.cjs");

const force = process.argv.includes("--force");
const existed = require("node:fs").existsSync(WALLET_FILE);
const kp = createWallet({ force });

printHeader("SumOne devnet wallet");
log(`file       ${WALLET_FILE}`);
log(`address    ${kp.publicKey.toBase58()}`);
if (existed && !force) {
  log("\nA wallet already existed at that path; it was left unchanged.");
  log("Use `npm run wallet:new -- --force` to replace it.");
}
log("\nDevnet only. The secret stays in .secrets/ (gitignored).");
log(`Fund it with: npm run wallet:fund`);
log(`Check it with: npm run wallet:info`);
