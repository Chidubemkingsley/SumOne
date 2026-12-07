import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/config";
import { getPmAmmStack } from "@/lib/pmamm/client.server";
import type { HealthResponse } from "@/lib/pmamm/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0, must-revalidate",
};

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`RPC health check timed out after ${ms}ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET() {
  const checkedAt = Date.now();
  const publicRpc = process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC || "";

  try {
    const config = getServerConfig();
    const { connection } = getPmAmmStack(config);
    const started = Date.now();
    let blockHeight: number | null = null;
    let slot: number | null = null;
    let blockhash: string | null = null;
    let latencyMs: number | null = null;
    let ok = false;

    try {
      const [nextBlockHeight, nextSlot, latestBlockhash] = await withTimeout(
        Promise.all([
          connection.getBlockHeight("confirmed"),
          connection.getSlot("confirmed"),
          connection.getLatestBlockhash("confirmed"),
        ]),
        8_000,
      );
      blockHeight = nextBlockHeight;
      slot = nextSlot;
      blockhash = latestBlockhash.blockhash;
      latencyMs = Date.now() - started;
      ok = true;
    } catch {
      latencyMs = Date.now() - started;
    }

    const body: HealthResponse = {
      ok,
      network: config.network,
      rpc: { provider: config.rpcProvider, host: config.rpcHost },
      blockHeight,
      slot,
      blockhash,
      latencyMs,
      programId: config.programId,
      collateralMint: config.collateralMint,
      groupConfigured: Boolean(config.groupPda),
      orbitflareConfigured: config.orbitflareConfigured,
      clientRpcLeakWarning: /api[_-]?key=/i.test(publicRpc),
      checkedAt,
    };

    return NextResponse.json(body, {
      status: ok ? 200 : 503,
      headers: NO_STORE,
    });
  } catch (error) {
    const body: HealthResponse = {
      ok: false,
      network: "devnet",
      rpc: { provider: "custom", host: "unavailable" },
      blockHeight: null,
      slot: null,
      blockhash: null,
      latencyMs: null,
      programId: "",
      collateralMint: "",
      groupConfigured: false,
      orbitflareConfigured: Boolean(process.env.ORBITFLARE_RPC_URL?.trim()),
      clientRpcLeakWarning: /api[_-]?key=/i.test(publicRpc),
      checkedAt,
    };
    return NextResponse.json(
      {
        ...body,
        detail:
          error instanceof Error ? error.message.slice(0, 300) : "Unknown error",
      },
      { status: 503, headers: NO_STORE },
    );
  }
}
