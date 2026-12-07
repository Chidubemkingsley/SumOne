"use client";
/**
 * React hook: a funded devnet burner wallet + a signing pm-AMM client.
 *
 *   const { client, publicKey, balances, status, error, refresh } = useBurnerWallet();
 *   await client?.send.swap(market, "usdcToYes", 5_000_000, minOut);
 *   refresh();
 *
 * See burner.ts for the DEVNET-ONLY caveat.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import {
  DEVNET,
  type Balances,
  type FundResult,
  createBurnerClient,
  ensureFunded,
  exportBurner,
  getBalances,
  importBurner,
  loadOrCreateBurner,
  resetBurner,
} from "./burner";

export type BurnerStatus =
  | "loading"
  | "funding"
  | "ready"
  | "unfunded"
  | "error";

export type BurnerWallet = ReturnType<typeof useBurnerWallet>;

export function useBurnerWallet(opts: { storageKey?: string; rpc?: string } = {}) {
  const { storageKey, rpc = DEVNET.rpc } = opts;
  const connection = useMemo(() => new Connection(rpc, "confirmed"), [rpc]);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<BurnerStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  // localStorage only exists in the browser: create/load after mount (SSR-safe).
  useEffect(() => setKeypair(loadOrCreateBurner(storageKey)), [storageKey]);

  const settleFunding = useCallback(
    (balances: Balances, fund: FundResult | null) => {
      setBalances(balances);
      const empty = balances.sol === 0 || balances.usdc === 0;
      if (empty) {
        setError(
          fund && !fund.funded
            ? fund.reason
            : "The faucet request was accepted, but no devnet funds have landed yet. Retry in a moment.",
        );
        setStatus("unfunded");
        return;
      }
      setError(null);
      setStatus("ready");
    },
    [],
  );

  const client: PmAmmClient | null = useMemo(
    () => (keypair ? createBurnerClient(connection, keypair) : null),
    [connection, keypair],
  );

  // Fund on first load (and whenever the wallet changes), if it is low.
  useEffect(() => {
    if (!keypair) return;
    let cancelled = false;
    setStatus("funding");
    setError(null);
    ensureFunded(connection, keypair.publicKey, {
      onBalances: (next) => {
        if (!cancelled) setBalances(next);
      },
    })
      .then(({ balances, fund }) => {
        if (cancelled) return;
        settleFunding(balances, fund);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(
          e instanceof Error
            ? `Could not read the public devnet RPC: ${e.message}. Quotes still work; execution needs a successful balance read.`
            : "Could not read the public devnet RPC. Quotes still work; execution needs a successful balance read.",
        );
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [connection, keypair, settleFunding]);

  /** Re-read balances (call after a trade). */
  const refresh = useCallback(async () => {
    if (keypair) {
      try {
        setBalances(await getBalances(connection, keypair.publicKey));
      } catch {
        // Keep the previous balance; the trade path surfaces RPC failures.
      }
    }
  }, [connection, keypair]);

  /** Ask the faucet for a top-up, then re-read balances. */
  const fund = useCallback(async () => {
    if (!keypair) return;
    setStatus("funding");
    setError(null);
    try {
      const result = await ensureFunded(connection, keypair.publicKey, {
        onBalances: setBalances,
      });
      settleFunding(result.balances, result.fund);
    } catch (e: unknown) {
      setError(
        e instanceof Error
          ? `Faucet request failed: ${e.message}`
          : "Faucet request failed.",
      );
      setStatus("error");
    }
  }, [connection, keypair, settleFunding]);

  // Keypair.publicKey is a getter that returns a NEW PublicKey on every access:
  // returning it raw would re-run every effect that depends on it on every
  // render (an endless RPC loop). Memoize it on the keypair.
  const publicKey = useMemo(() => keypair?.publicKey ?? null, [keypair]);

  return {
    publicKey,
    client,
    connection,
    balances,
    status,
    error,
    refresh,
    fund,
    /** Base58 secret, e.g. for a "copy my wallet" button. */
    exportKey: () => exportBurner(storageKey),
    /** Switch to an exported wallet (e.g. the same user on another device). */
    importKey: (secret: string) => setKeypair(importBurner(secret, storageKey)),
    /** Drop this wallet and start over with a new, freshly funded one. */
    reset: () => {
      resetBurner(storageKey);
      setKeypair(loadOrCreateBurner(storageKey));
    },
  };
}
