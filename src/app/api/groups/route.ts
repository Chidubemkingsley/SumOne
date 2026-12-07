import { NextResponse } from "next/server";
import { getServerConfig } from "@/lib/config";
import {
  API_NO_STORE,
  groupApiErrorResponse,
} from "@/lib/pmamm/api-error";
import { readGroupDirectory } from "@/lib/pmamm/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const fresh = url.searchParams.get("fresh") === "1";

  try {
    const config = getServerConfig();
    const directory = await readGroupDirectory(config, { fresh });
    return NextResponse.json(directory, { headers: API_NO_STORE });
  } catch (error) {
    return groupApiErrorResponse(
      error,
      "Unexpected server error while listing PREDICT groups.",
    );
  }
}
