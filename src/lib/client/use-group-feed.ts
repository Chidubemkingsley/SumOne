"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiErrorBody, GroupSnapshot } from "@/lib/pmamm/types";

export interface HistoryPoint {
  t: number;
  total: number;
}

interface FetchOptions {
  fresh?: boolean;
  silent?: boolean;
}

export function useGroupFeed(groupPda: string | null = null) {
  const [snapshot, setSnapshot] = useState<GroupSnapshot | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const lastTargetRef = useRef<string | null>(groupPda);

  const refresh = useCallback(
    async (opts: FetchOptions = {}): Promise<GroupSnapshot | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (!opts.silent) setRefreshing(true);
      setLastAttemptAt(Date.now());

      try {
        const params = new URLSearchParams();
        if (opts.fresh) params.set("fresh", "1");
        if (groupPda) params.set("group", groupPda);
        params.set("t", String(Date.now()));

        const res = await fetch(`/api/group?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });

        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }

        if (!res.ok) {
          const err = body as ApiErrorBody | null;
          const message =
            err?.error || `Group API returned HTTP ${res.status}.`;
          const detail = err?.detail ? ` (${err.detail})` : "";
          const setup = err?.setup?.length
            ? ` ${err.setup.join(" → ")}`
            : "";
          setErrorCode(err?.code ?? null);
          throw new Error(`${message}${detail}${setup}`);
        }

        const next = body as GroupSnapshot;
        if (!next || typeof next.groupPda !== "string") {
          throw new Error("Group API returned an unexpected payload.");
        }

        if (!mountedRef.current) return next;
        setSnapshot(next);
        setError(null);
        setErrorCode(null);

        if (next.aggregateProbability !== null) {
          setHistory((prev) => {
            const point: HistoryPoint = {
              t: next.fetchedAt,
              total: next.aggregateProbability as number,
            };
            const last = prev[prev.length - 1];
            if (last && Math.abs(last.total - point.total) < 1e-9) {
              return prev;
            }
            return [...prev, point].slice(-160);
          });
        }

        return next;
      } catch (err) {
        if (controller.signal.aborted) return null;
        if (!mountedRef.current) return null;
        const message =
          err instanceof Error ? err.message : "Failed to read the group.";
        setError(message);
        return null;
      } finally {
        if (mountedRef.current) {
          setRefreshing(false);
          setLoading(false);
        }
      }
    },
    [groupPda],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (lastTargetRef.current !== groupPda) {
      lastTargetRef.current = groupPda;
      setSnapshot(null);
      setHistory([]);
      setError(null);
      setErrorCode(null);
      setLoading(true);
    }
    void refresh({ silent: false });

    const tick = () => {
      if (document.visibilityState === "visible") {
        void refresh({ silent: true });
      }
    };
    const interval = window.setInterval(tick, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      mountedRef.current = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      abortRef.current?.abort();
    };
  }, [groupPda, refresh]);

  return {
    snapshot,
    history,
    loading,
    refreshing,
    error,
    errorCode,
    lastAttemptAt,
    refresh,
  };
}
