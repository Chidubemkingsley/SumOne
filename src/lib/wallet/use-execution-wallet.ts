"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Connection, PublicKey } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import {
  useAnchorWallet,
  useConnection,
  useWallet,
} from "@solana/wallet-adapter-react";
import {
  useWalletAdapterError,
  useWalletPicker,
} from "@/components/solana-provider";
import { usePmAmmClient } from "@/hooks/use-pmamm-client";
import {
  type Balances,
  fundBurner,
  getBalances,
} from "@/lib/burner/burner";
import {
  useBurnerWallet,
  type BurnerStatus,
} from "@/lib/burner/useBurnerWallet";

export type ExecutionWalletMode = "burner" | "connected";
export type ExecutionWalletStatus = BurnerStatus | "disconnected";

const MODE_KEY = "sumone-wallet-mode";

export interface ExecutionWallet {
  mode: ExecutionWalletMode;
  setMode: (mode: ExecutionWalletMode) => void;
  isBurner: boolean;
  connected: boolean;
  walletName: string | null;
  publicKey: PublicKey | null;
  client: PmAmmClient | null;
  readClient: PmAmmClient | null;
  connection: Connection;
  balances: Balances | null;
  status: ExecutionWalletStatus;
  error: string | null;
  refresh: () => Promise<void>;
  fund: () => Promise<void>;
  reset: () => void;
  disconnect: () => Promise<void>;
  connect: () => void;
  canFund: boolean;
}

/**
 * One execution interface over two signing models:
 *
 * - `connected`: the user's Wallet Standard wallet (Phantom, Solflare, …)
 *   signs through an AnchorProvider. The key never enters the app.
 * - `burner`: the official PREDICT disposable devnet wallet in localStorage,
 *   so a judge can quote and trade without installing anything.
 *
 * The active mode controls which publicKey/client/balances the ticket uses.
 * Connecting a wallet switches to it automatically; disconnecting falls back
 * to the burner.
 */
export function useExecutionWallet({ rpc }: { rpc: string }): ExecutionWallet {
  const burner = useBurnerWallet({ rpc });
  const { connection: adapterConnection } = useConnection();
  const anchorWallet = useAnchorWallet();
  const { connected, publicKey: connectedPublicKey, wallet, disconnect } =
    useWallet();
  const { openPicker } = useWalletPicker();
  const { adapterError, clearAdapterError } = useWalletAdapterError();

  const [mode, setModeState] = useState<ExecutionWalletMode>("burner");
  const [connectedBalances, setConnectedBalances] = useState<Balances | null>(
    null,
  );
  const [connectedStatus, setConnectedStatus] =
    useState<ExecutionWalletStatus>("disconnected");
  const [connectedError, setConnectedError] = useState<string | null>(null);
  const wasConnected = useRef(connected);

  // Restore the last selected mode after mount (localStorage is browser-only).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MODE_KEY);
      if (saved === "burner" || saved === "connected") {
        setModeState(saved);
      }
    } catch {
      // Storage can be disabled; the burner default still works.
    }
  }, []);

  const setMode = useCallback((next: ExecutionWalletMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // Non-fatal: the mode just won't survive a reload.
    }
  }, []);

  // A manual connect should immediately become the active signer. A manual
  // disconnect should not leave a dead connected ticket on screen.
  useEffect(() => {
    if (connected && !wasConnected.current) {
      clearAdapterError();
      setMode("connected");
    }
    if (!connected && wasConnected.current) setMode("burner");
    wasConnected.current = connected;
  }, [clearAdapterError, connected, setMode]);

  const { client: connectedClient } = usePmAmmClient();

  const readConnected = useCallback(async () => {
    if (!connectedPublicKey) {
      setConnectedBalances(null);
      setConnectedStatus("disconnected");
      setConnectedError(null);
      return;
    }
    if (connected && !anchorWallet) {
      setConnectedStatus("error");
      setConnectedError(
        "This wallet is connected but cannot sign transactions. Use a signer-capable wallet or the burner.",
      );
      return;
    }
    setConnectedStatus((previous) =>
      previous === "ready" ||
      previous === "unfunded" ||
      previous === "error"
        ? previous
        : "loading",
    );
    try {
      const balances = await getBalances(adapterConnection, connectedPublicKey);
      setConnectedBalances(balances);
      if (balances.usdc === 0) {
        setConnectedError(
          "No devnet mUSDC in this wallet. Claim from the PREDICT faucet, or switch to the burner.",
        );
        setConnectedStatus("unfunded");
      } else if (balances.sol === 0) {
        setConnectedError(
          "No devnet SOL for transaction fees. Add devnet SOL, or switch to the burner.",
        );
        setConnectedStatus("unfunded");
      } else {
        setConnectedError(null);
        setConnectedStatus("ready");
      }
    } catch (error) {
      setConnectedError(
        error instanceof Error
          ? `Could not read the connected wallet: ${error.message}`
          : "Could not read the connected wallet.",
      );
      setConnectedStatus("error");
    }
  }, [adapterConnection, anchorWallet, connected, connectedPublicKey]);

  useEffect(() => {
    if (!connectedPublicKey) {
      setConnectedBalances(null);
      setConnectedStatus("disconnected");
      setConnectedError(null);
      return;
    }
    if (connected && !anchorWallet) {
      setConnectedStatus("error");
      setConnectedError(
        "This wallet is connected but cannot sign transactions. Use a signer-capable wallet or the burner.",
      );
      return;
    }
    void readConnected();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void readConnected();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [anchorWallet, connected, connectedPublicKey, readConnected]);

  const fundConnected = useCallback(async () => {
    if (!connectedPublicKey) {
      openPicker();
      return;
    }
    setConnectedStatus("funding");
    setConnectedError(null);
    try {
      const result = await fundBurner(adapterConnection, connectedPublicKey);
      if (!result.funded) {
        setConnectedError(result.reason);
        setConnectedStatus("unfunded");
        const balances = await getBalances(
          adapterConnection,
          connectedPublicKey,
        ).catch(() => null);
        if (balances) setConnectedBalances(balances);
        return;
      }
      await readConnected();
    } catch (error) {
      setConnectedError(
        error instanceof Error
          ? `Faucet request failed: ${error.message}`
          : "Faucet request failed.",
      );
      setConnectedStatus("error");
    }
  }, [adapterConnection, connectedPublicKey, openPicker, readConnected]);

  const refresh = useCallback(async () => {
    if (mode === "connected") {
      await readConnected();
    } else {
      await burner.refresh();
    }
  }, [burner, mode, readConnected]);

  const fund = useCallback(async () => {
    if (mode === "connected") {
      await fundConnected();
    } else {
      await burner.fund();
    }
  }, [burner, fundConnected, mode]);

  const disconnectWallet = useCallback(async () => {
    await disconnect();
    setMode("burner");
  }, [disconnect, setMode]);

  const connect = useCallback(() => {
    clearAdapterError();
    openPicker();
  }, [clearAdapterError, openPicker]);

  const activePublicKey =
    mode === "connected" ? (connectedPublicKey ?? null) : burner.publicKey;
  const activeClient = mode === "connected" ? connectedClient : burner.client;
  const readClient = activeClient ?? burner.client ?? connectedClient;
  const activeConnection =
    mode === "connected" ? adapterConnection : burner.connection;
  const activeBalances =
    mode === "connected" ? connectedBalances : burner.balances;
  const activeStatus =
    mode === "connected"
      ? !connected && adapterError
        ? "error"
        : connectedStatus
      : burner.status;
  const activeError =
    mode === "connected"
      ? (!connected ? adapterError : null) ?? connectedError
      : burner.error;

  return {
    mode,
    setMode,
    isBurner: mode === "burner",
    connected,
    walletName:
      mode === "connected"
        ? (wallet?.adapter.name ?? "Connected wallet")
        : "Burner wallet",
    publicKey: activePublicKey,
    client: activeClient,
    readClient,
    connection: activeConnection,
    balances: activeBalances,
    status: activeStatus,
    error: activeError,
    refresh,
    fund,
    reset: burner.reset,
    disconnect: disconnectWallet,
    connect,
    canFund: mode === "connected" ? Boolean(connectedPublicKey) : true,
  };
}
