import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/config";
import { redactRpcSecrets } from "@/lib/pmamm/client.server";
import { GroupReadError, readGroupSnapshot } from "@/lib/pmamm/snapshot";
import type { ApiErrorBody } from "@/lib/pmamm/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = {
  "Cache-Control": "no-store, max-age=0, must-revalidate",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const fresh = url.searchParams.get("fresh") === "1";

  try {
    const config = getServerConfig();
    const snapshot = await readGroupSnapshot(config, { fresh });
    return NextResponse.json(snapshot, {
      headers: {
        ...NO_STORE,
        ...(snapshot.stale
          ? {
              Warning: '110 - "Response is stale; the latest RPC read failed"',
              "X-SumOne-Stale": "1",
            }
          : {}),
      },
    });
  } catch (error) {
    if (error instanceof GroupReadError) {
      const body: ApiErrorBody = {
        error: error.message,
        code: error.code,
        ...(error.detail
          ? { detail: redactRpcSecrets(error.detail) }
          : {}),
        ...(error.setup ? { setup: error.setup } : {}),
      };
      return NextResponse.json(body, {
        status: error.status,
        headers: NO_STORE,
      });
    }

    const body: ApiErrorBody = {
      error: "Unexpected server error while reading the group.",
      code: "INTERNAL_ERROR",
      detail: redactRpcSecrets(error),
    };
    return NextResponse.json(body, { status: 500, headers: NO_STORE });
  }
}
