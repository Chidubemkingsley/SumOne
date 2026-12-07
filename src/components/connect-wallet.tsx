"use client";

import { LogOut, Wallet } from "lucide-react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletPicker } from "@/components/solana-provider";
import { compactAddress } from "@/lib/format";

/**
 * Opens the Wallet Standard modal. The button never signs anything by itself:
 * the active execution wallet only signs when the trade ticket asks for it.
 */
export function ConnectWalletButton({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { connected, connecting, publicKey, wallet, disconnect } = useWallet();
  const { openPicker } = useWalletPicker();
  const address = publicKey?.toBase58() ?? null;

  if (!connected || !address) {
    return (
      <button
        type="button"
        onClick={openPicker}
        disabled={connecting}
        className={`btn ${compact ? "btn-sm" : "w-full"}`}
        aria-label="Connect a Solana wallet"
      >
        <Wallet size={compact ? 12 : 13} />
        {connecting
          ? "Connecting…"
          : compact
            ? "Connect"
            : "Connect wallet"}
      </button>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={openPicker}
        className="btn btn-sm"
        title={`${wallet?.adapter.name ?? "Wallet"} · ${address}`}
        aria-label="Manage connected wallet"
      >
        <span className="status-dot status-live text-accent" />
        <Wallet size={12} />
        <span className="font-mono text-[10px]">
          {compactAddress(address, 4, 4)}
        </span>
      </button>
    );
  }

  return (
    <div className="panel-flat flex items-center justify-between gap-2 p-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="status-dot status-live mt-[1px] shrink-0 text-accent" />
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-fg">
            {wallet?.adapter.name ?? "Connected wallet"}
          </p>
          <p className="truncate font-mono text-[9px] text-faint">
            {compactAddress(address, 5, 5)}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => void disconnect()}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-faint transition hover:bg-panel3 hover:text-fg"
        aria-label="Disconnect wallet"
        title="Disconnect wallet"
      >
        <LogOut size={12} />
      </button>
    </div>
  );
}

export default ConnectWalletButton;
