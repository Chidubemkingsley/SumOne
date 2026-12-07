import { NextResponse } from "next/server";
import { redactRpcSecrets } from "@/lib/pmamm/redact";
import { GroupReadError } from "@/lib/pmamm/snapshot";
import type { ApiErrorBody } from "@/lib/pmamm/types";

export const API_NO_STORE = {
  "Cache-Control": "no-store, max-age=0, must-revalidate",
};

/** Converts server group-read errors into redacted JSON HTTP responses. */
export function groupApiErrorResponse(
  error: unknown,
  fallbackMessage: string,
) {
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
      headers: API_NO_STORE,
    });
  }

  const body: ApiErrorBody = {
    error: fallbackMessage,
    code: "INTERNAL_ERROR",
    detail: redactRpcSecrets(error),
  };
  return NextResponse.json(body, { status: 500, headers: API_NO_STORE });
}
