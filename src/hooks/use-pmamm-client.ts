"use client";

import { useMemo } from "react";
import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  useAnchorWallet,
  useConnection,
} from "@solana/wallet-adapter-react";
import { DEVNET } from "@/lib/burner/burner";

/**
 * Constructs a signing PmAmmClient from the currently connected Wallet Standard
 * wallet (Phantom, Solflare, Backpack, etc.) via an AnchorProvider on devnet.
 */
export function usePmAmmClient() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();

  const client = useMemo(() => {
    if (!wallet) return null;

    const provider = new AnchorProvider(connection, wallet, {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });

    return PmAmmClient.fromProvider(
      provider,
      DEVNET.programId,
      DEVNET.usdcMint,
    );
  }, [connection, wallet]);

  return {
    client,
    connected: Boolean(wallet),
    walletAddress: wallet?.publicKey.toBase58() ?? null,
  };
}
