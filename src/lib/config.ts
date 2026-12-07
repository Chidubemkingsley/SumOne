import demoGroup from "../../config/demo-group.json";
import type { Network, RpcProvider, Thresholds } from "@/lib/pmamm/types";

export const DEVNET_PROGRAM_ID =
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const DEVNET_USDC_MINT =
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const MAINNET_USDC_MINT =
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";
export const PUBLIC_DEVNET_WS = "wss://api.devnet.solana.com";
export const DEFAULT_FAUCET_URL =
  "https://pm-amm-devnet.vercel.app/api/faucet";

export const COHERENCE_TARGET = 1;

export interface ServerConfig {
  network: Network;
  rpcUrl: string;
  wsUrl: string | null;
  rpcProvider: RpcProvider;
  rpcHost: string;
  orbitflareBaseUrl: string | null;
  orbitflareLicenseKey: string | null;
  programId: string;
  collateralMint: string;
  groupPda: string | null;
  groupSource: "env" | "config" | "none";
  thresholds: Thresholds;
  keeper: {
    baseTradeUsdc: number;
    maxTradeUsdc: number;
    slippageBps: number;
  };
  orbitflareConfigured: boolean;
}

export interface PublicRuntimeConfig {
  network: Network;
  cluster: string;
  rpcUrl: string;
  faucetUrl: string;
  programId: string;
  collateralMint: string;
  clientRpcLeakWarning: boolean;
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-rpc-url";
  }
}

function envNetwork(): Network {
  return process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta"
    ? "mainnet-beta"
    : "devnet";
}

function assertDevnetSafety(
  network: Network,
  rpcUrl: string,
  collateralMint: string,
): void {
  if (network !== "devnet") return;
  if (collateralMint === MAINNET_USDC_MINT) {
    throw new Error(
      "Refusing to start: devnet mode is configured with the mainnet USDC mint.",
    );
  }
  if (/mainnet/i.test(rpcUrl)) {
    throw new Error(
      "Refusing to start: devnet mode is configured with a mainnet RPC endpoint.",
    );
  }
}

function parseOrbitflareCredentials(
  rawUrl: string,
  rawLicenseKey: string,
): {
  baseUrl: string | null;
  licenseKey: string | null;
  authenticatedRpcUrl: string;
} {
  const trimmedUrl = rawUrl.trim();
  const trimmedKey = rawLicenseKey.trim();
  if (!trimmedUrl) {
    return {
      baseUrl: null,
      licenseKey: trimmedKey || null,
      authenticatedRpcUrl: "",
    };
  }

  try {
    const parsed = new URL(trimmedUrl);
    const queryKey = parsed.searchParams.get("api_key")?.trim() || "";
    const licenseKey = trimmedKey || queryKey || null;

    const clean = new URL(parsed.toString());
    clean.searchParams.delete("api_key");
    const baseUrl = clean.toString().replace(/\/$/, "");

    if (licenseKey && !parsed.searchParams.has("api_key")) {
      parsed.searchParams.set("api_key", licenseKey);
    }

    return {
      baseUrl,
      licenseKey,
      authenticatedRpcUrl: parsed.toString(),
    };
  } catch {
    return {
      baseUrl: trimmedUrl,
      licenseKey: trimmedKey || null,
      authenticatedRpcUrl: trimmedUrl,
    };
  }
}

function attachWsLicenseKey(
  rawWsUrl: string,
  licenseKey: string | null,
): string | null {
  const trimmed = rawWsUrl.trim();
  if (!trimmed) return null;
  if (!licenseKey) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (!parsed.searchParams.has("api_key")) {
      parsed.searchParams.set("api_key", licenseKey);
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Server-only configuration. Includes the private OrbitFlare endpoint and
 * license key. Never import this module from a client component.
 */
export function getServerConfig(): ServerConfig {
  const network = envNetwork();
  const orbitflareCreds = parseOrbitflareCredentials(
    process.env.ORBITFLARE_RPC_URL || "",
    process.env.ORBITFLARE_LICENSE_KEY || "",
  );
  const fallback = process.env.SOLANA_RPC_URL?.trim() || PUBLIC_DEVNET_RPC;
  const rpcUrl = orbitflareCreds.authenticatedRpcUrl || fallback;
  const wsUrl = orbitflareCreds.authenticatedRpcUrl
    ? attachWsLicenseKey(
        process.env.ORBITFLARE_WS_URL || "",
        orbitflareCreds.licenseKey,
      )
    : null;
  const programId =
    process.env.PM_AMM_PROGRAM_ID?.trim() || DEVNET_PROGRAM_ID;
  const collateralMint =
    process.env.PM_AMM_USDC_MINT?.trim() || DEVNET_USDC_MINT;

  assertDevnetSafety(network, rpcUrl, collateralMint);

  const envGroup = process.env.PM_AMM_GROUP_PDA?.trim() || "";
  const configGroup = demoGroup.groupPda?.trim() || "";
  const groupPda = envGroup || configGroup || null;

  const warning = Math.max(
    0,
    numberFromEnv("KEEPER_WARNING_THRESHOLD", 0.01),
  );
  const execution = Math.max(
    warning,
    numberFromEnv("KEEPER_EXECUTION_THRESHOLD", 0.02),
  );

  const baseTradeUsdc = Math.max(
    0.25,
    numberFromEnv("KEEPER_BASE_TRADE_USDC", 2),
  );
  const maxTradeUsdc = Math.max(
    baseTradeUsdc,
    numberFromEnv("KEEPER_MAX_TRADE_USDC", 10),
  );

  return {
    network,
    rpcUrl,
    wsUrl,
    rpcProvider: orbitflareCreds.authenticatedRpcUrl
      ? "orbitflare"
      : rpcUrl === PUBLIC_DEVNET_RPC
        ? "public-devnet"
        : "custom",
    rpcHost: safeHost(rpcUrl),
    orbitflareBaseUrl: orbitflareCreds.baseUrl,
    orbitflareLicenseKey: orbitflareCreds.licenseKey,
    programId,
    collateralMint,
    groupPda,
    groupSource: envGroup ? "env" : configGroup ? "config" : "none",
    thresholds: {
      target: COHERENCE_TARGET,
      warning,
      execution,
    },
    keeper: {
      baseTradeUsdc,
      maxTradeUsdc,
      slippageBps: Math.min(
        5_000,
        Math.max(1, Math.round(numberFromEnv("KEEPER_SLIPPAGE_BPS", 100))),
      ),
    },
    orbitflareConfigured: Boolean(orbitflareCreds.authenticatedRpcUrl),
  };
}

/**
 * Browser-safe configuration. Only NEXT_PUBLIC_* values live here.
 */
export function getPublicRuntimeConfig(): PublicRuntimeConfig {
  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC?.trim() || PUBLIC_DEVNET_RPC;
  const faucetUrl =
    process.env.NEXT_PUBLIC_FAUCET_URL?.trim() || DEFAULT_FAUCET_URL;

  return {
    network: envNetwork(),
    cluster: process.env.NEXT_PUBLIC_CLUSTER || "devnet",
    rpcUrl,
    faucetUrl,
    programId:
      process.env.PM_AMM_PROGRAM_ID?.trim() || DEVNET_PROGRAM_ID,
    collateralMint:
      process.env.PM_AMM_USDC_MINT?.trim() || DEVNET_USDC_MINT,
    clientRpcLeakWarning: /api[_-]?key=/i.test(rpcUrl),
  };
}
