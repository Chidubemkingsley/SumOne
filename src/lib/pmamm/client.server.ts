import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { getServerConfig, type ServerConfig } from "@/lib/config";

export { redactRpcSecrets } from "./redact";

interface CachedClient {
  key: string;
  connection: Connection;
  client: PmAmmClient;
}

const globalStore = globalThis as unknown as {
  __sumonePmClient?: CachedClient;
};

function clientKey(config: ServerConfig): string {
  return [
    config.rpcUrl,
    config.wsUrl ?? "",
    config.programId,
    config.collateralMint,
  ].join("|");
}

/**
 * Server-only read client. Uses OrbitFlare (`ORBITFLARE_RPC_URL` /
 * `ORBITFLARE_WS_URL`) as the primary RPC provider, otherwise falls back to
 * the public devnet RPC (reported in /api/health).
 */
export function getPmAmmStack(config: ServerConfig): {
  connection: Connection;
  client: PmAmmClient;
} {
  const key = clientKey(config);
  const cached = globalStore.__sumonePmClient;
  if (cached && cached.key === key) {
    return { connection: cached.connection, client: cached.client };
  }

  let programId: PublicKey;
  let collateralMint: PublicKey;
  try {
    programId = new PublicKey(config.programId);
    collateralMint = new PublicKey(config.collateralMint);
  } catch {
    throw new Error(
      "Invalid PM_AMM_PROGRAM_ID or PM_AMM_USDC_MINT. Check your environment configuration.",
    );
  }

  const connection = new Connection(config.rpcUrl, {
    commitment: "confirmed",
    ...(config.wsUrl ? { wsEndpoint: config.wsUrl } : {}),
  });

  const client = PmAmmClient.readOnly(connection, programId, collateralMint);

  globalStore.__sumonePmClient = { key, connection, client };
  return { connection, client };
}

/** Convenience wrapper using the current server configuration. */
export function getPmAmmClient(): PmAmmClient {
  return getPmAmmStack(getServerConfig()).client;
}
