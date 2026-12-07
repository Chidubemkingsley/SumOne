"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiErrorBody, GroupDirectoryResponse } from "@/lib/pmamm/types";

export function useGroupDirectory() {
  const [directory, setDirectory] = useState<GroupDirectoryResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async (opts: { fresh?: boolean } = {}) => {
    setLoading(true);
    try {
      const query = opts.fresh
        ? `?fresh=1&t=${Date.now()}`
        : `?t=${Date.now()}`;
      const res = await fetch(`/api/groups${query}`, {
        method: "GET",
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as
        | GroupDirectoryResponse
        | ApiErrorBody
        | null;

      if (!res.ok) {
        const err = body as ApiErrorBody | null;
        const msg = err?.error || `Groups API returned HTTP ${res.status}.`;
        const detail = err?.detail ? ` (${err.detail})` : "";
        throw new Error(`${msg}${detail}`);
      }

      if (!mountedRef.current) return;
      setDirectory(body as GroupDirectoryResponse);
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : "Could not load PREDICT market groups.",
      );
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  return { directory, loading, error, refresh };
}
