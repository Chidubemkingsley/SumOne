"use client";

import {
  AlertTriangle,
  ExternalLink,
  Flame,
  Loader2,
  LogOut,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";
import type { ExecutionWallet } from "@/lib/wallet/use-execution-wallet";
import { compactAddress, solscanAccount, usdc } from "@/lib/format";
import { CopyButton, Pill, Skeleton } from "./ui";

function statusTone(status: ExecutionWallet["status"]) {
  if (status === "ready") return "good" as const;
  if (status === "error") return "bad" as const;
  return "warn" as const;
}

export function WalletCard({
  wallet,
  cluster,
}: {
  wallet: ExecutionWallet;
  cluster: string;
}) {
  const {
    mode,
    setMode,
    isBurner,
    connected,
    walletName,
    publicKey,
    balances,
    status,
    error,
  } = wallet;
  const connectedMode = mode === "connected";
  const address = publicKey?.toBase58() ?? null;
  const showBalanceSkeleton =
    Boolean(address) && (status === "funding" || status === "loading") && !balances;

  return (
    <div className="panel-flat p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet size={13} className="text-muted" />
          <span className="eyebrow">Execution wallet</span>
        </div>
        <Pill tone={statusTone(status)}>
          {status === "disconnected" ? "not connected" : status}
        </Pill>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-lg border border-line bg-ink/50 p-1">
        <button
          type="button"
          onClick={() => {
            setMode("connected");
            if (!connected) wallet.connect();
          }}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-[10px] font-medium transition ${
            connectedMode
              ? "bg-panel3 text-fg shadow-sm"
              : "text-muted hover:bg-panel3/60 hover:text-fg"
          }`}
          aria-pressed={connectedMode}
        >
          <PlugZap size={11} />
          Connected
          {connected && (
            <span className="status-dot status-live text-accent" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMode("burner")}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-[10px] font-medium transition ${
            isBurner
              ? "bg-panel3 text-fg shadow-sm"
              : "text-muted hover:bg-panel3/60 hover:text-fg"
          }`}
          aria-pressed={isBurner}
        >
          <Flame size={11} />
          Burner
        </button>
      </div>

      {connectedMode && !connected ? (
        <div className="mt-3 rounded-lg border border-cyan/20 bg-cyan/[0.045] p-3">
          <p className="text-[10.5px] leading-relaxed text-muted">
            Connect Phantom, Solflare, or another Wallet Standard wallet to
            sign with your own devnet key. Your private key never enters SumOne.
          </p>
          {error && (
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose/25 bg-rose/[0.06] p-2">
              <AlertTriangle size={12} className="mt-0.5 shrink-0 text-rose" />
              <p className="text-[10px] leading-relaxed text-rose/90">
                {error}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={wallet.connect}
            className="btn btn-sm mt-2 w-full"
          >
            <PlugZap size={11} />
            Connect wallet
          </button>
        </div>
      ) : (
        <>
          {!address || (connectedMode && status === "loading" && !balances) ? (
            <div className="mt-3 space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : (
            <>
              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-line bg-ink/50 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[11px] text-fg">
                    {compactAddress(address, 5, 5)}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
                    {connectedMode
                      ? `${walletName} · ${cluster}`
                      : `disposable ${cluster} key`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <CopyButton value={address} label="Copy wallet address" />
                  <a
                    href={solscanAccount(address, cluster)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-faint transition hover:bg-panel3 hover:text-fg"
                    aria-label="View wallet on Solscan"
                  >
                    <ExternalLink size={12} />
                  </a>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-line bg-ink/35 px-2.5 py-2">
                  <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
                    mUSDC
                  </p>
                  <p className="num mt-1 text-[15px] font-medium text-fg">
                    {balances && !showBalanceSkeleton ? usdc(balances.usdc) : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-line bg-ink/35 px-2.5 py-2">
                  <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
                    SOL
                  </p>
                  <p className="num mt-1 text-[15px] font-medium text-fg">
                    {balances && !showBalanceSkeleton
                      ? balances.sol.toFixed(3)
                      : "—"}
                  </p>
                </div>
              </div>
            </>
          )}

          {(status === "funding" || status === "loading") && (
            <div className="mt-3 flex items-center gap-2 text-[10.5px] text-muted">
              <Loader2 size={12} className="spin text-accent" />
              {connectedMode
                ? "Reading the connected wallet…"
                : "Requesting devnet funds from the PREDICT faucet…"}
            </div>
          )}

          {(status === "error" || status === "unfunded") && (
            <div
              className={`mt-3 rounded-lg border p-2.5 ${
                status === "error"
                  ? "border-rose/25 bg-rose/[0.06]"
                  : "border-amber/25 bg-amber/[0.055]"
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  size={13}
                  className={`mt-0.5 shrink-0 ${
                    status === "error" ? "text-rose" : "text-amber"
                  }`}
                />
                <p
                  className={`text-[10.5px] leading-relaxed ${
                    status === "error" ? "text-rose/90" : "text-amber/90"
                  }`}
                >
                  {error ||
                    (connectedMode
                      ? "The connected wallet needs devnet mUSDC and SOL before it can trade."
                      : "The faucet is temporarily capped. Quotes still work; execution needs test funds.")}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {wallet.canFund && (
                  <button
                    type="button"
                    onClick={() => void wallet.fund()}
                    className="btn btn-sm flex-1"
                  >
                    <RefreshCw size={11} />
                    {connectedMode ? "Fund via faucet" : "Retry faucet"}
                  </button>
                )}
                {connectedMode && address && balances?.sol === 0 && (
                  <a
                    href={`https://faucet.solana.com/?address=${address}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm flex-1"
                  >
                    <ExternalLink size={11} />
                    Get devnet SOL
                  </a>
                )}
                {isBurner ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Replace this disposable devnet wallet with a new one? Any remaining test funds will be abandoned.",
                        )
                      ) {
                        wallet.reset();
                      }
                    }}
                    className="btn btn-sm flex-1"
                  >
                    <RotateCcw size={11} />
                    New wallet
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void wallet.disconnect()}
                    className="btn btn-sm flex-1"
                  >
                    <LogOut size={11} />
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          )}

          {status === "ready" && (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void wallet.refresh()}
                className="btn btn-sm flex-1"
              >
                <RefreshCw size={11} />
                Refresh
              </button>
              {isBurner ? (
                <>
                  <button
                    type="button"
                    onClick={() => void wallet.fund()}
                    className="btn btn-sm flex-1"
                  >
                    <RefreshCw size={11} />
                    Top up
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          "Replace this disposable devnet wallet with a new one? Any remaining test funds will be abandoned.",
                        )
                      ) {
                        wallet.reset();
                      }
                    }}
                    className="btn btn-sm flex-1"
                  >
                    <RotateCcw size={11} />
                    New
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void wallet.disconnect()}
                  className="btn btn-sm flex-1"
                >
                  <LogOut size={11} />
                  Disconnect
                </button>
              )}
            </div>
          )}

          <p className="mt-3 text-[9px] leading-relaxed text-faint">
            {isBurner
              ? "Browser-only devnet key in localStorage. Never use this pattern for mainnet funds."
              : "The connected wallet signs and pays fees on devnet. SumOne never sees your private key."}
          </p>
        </>
      )}
    </div>
  );
}
