import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/config";
import {
  API_NO_STORE,
  groupApiErrorResponse,
} from "@/lib/pmamm/api-error";
import { readGroupSnapshot } from "@/lib/pmamm/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const fresh = url.searchParams.get("fresh") === "1";
  const groupPda = url.searchParams.get("group")?.trim() || null;

  try {
    const config = getServerConfig();
    const snapshot = await readGroupSnapshot(config, { fresh, groupPda });
    return NextResponse.json(snapshot, {
      headers: {
        ...API_NO_STORE,
        ...(snapshot.stale
          ? {
              Warning: '110 - "Response is stale; the latest RPC read failed"',
              "X-SumOne-Stale": "1",
            }
          : {}),
      },
    });
  } catch (error) {
    return groupApiErrorResponse(
      error,
      "Unexpected server error while reading the group.",
    );
  }
}
