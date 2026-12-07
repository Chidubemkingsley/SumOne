"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { mapAnchorError } from "@pm-amm/sdk";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import type { ExecutionWallet } from "@/lib/wallet/use-execution-wallet";
import type {
  ActivityEvent,
  GroupSnapshot,
  LiveQuote,
  TradeIntent,
} from "@/lib/pmamm/types";
import { buildLiveQuote } from "@/lib/pmamm/live-quote";
import { fetchMarkets } from "@/lib/pmamm/pm-amm-helpers";
import {
  clockTime,
  pct,
  pp,
  solscanTx,
  tokenAmount,
  usdc,
} from "@/lib/format";
import { activityId } from "@/lib/client/use-activity";
import { EmptyState, Pill, SectionHeading } from "./ui";

const MAX_TRADE_USDC = 10;
const PRESETS = [0.5, 1, 2, 5];
const QUOTE_TIMEOUT_MS = 12_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`${label} timed out after ${ms}ms`)),
        ms,
      );
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function waitForSignature(
  connection: Connection,
  signature: string,
): Promise<{ slot: number; status: string } | null> {
  for (let attempt = 0; attempt < 12; attempt++) {
    let response: Awaited<ReturnType<Connection["getSignatureStatus"]>> | null =
      null;
    try {
      response = await connection.getSignatureStatus(signature, {
        searchTransactionHistory: true,
      });
    } catch (error) {
      if (attempt === 11) throw error;
    }
    const value = response?.value;
    if (value?.err) {
      throw new Error(
        `Transaction failed on-chain: ${JSON.stringify(value.err)}`,
      );
    }
    if (
      value &&
      (value.confirmationStatus === "confirmed" ||
        value.confirmationStatus === "finalized")
    ) {
      return { slot: value.slot, status: value.confirmationStatus };
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return null;
}

function shortError(error: unknown): string {
  const mapped = mapAnchorError(error);
  if (mapped) {
    const base = `${mapped.name} (${mapped.code})`;
    if (mapped.code === 6007) {
      return `${base}: SlippageExceeded. The market moved beyond the quote bound. Generate a fresh quote and retry.`;
    }
    return mapped.msg ? `${base}: ${mapped.msg}` : base;
  }
  return error instanceof Error ? error.message : String(error);
}

export function TradePreview({
  snapshot,
  wallet,
  intent,
  onIntent,
  refreshGroup,
  log,
  now,
}: {
  snapshot: GroupSnapshot;
  wallet: ExecutionWallet;
  intent: TradeIntent | null;
  onIntent: (intent: TradeIntent | null) => void;
  refreshGroup: () => Promise<GroupSnapshot | null>;
  log: (event: ActivityEvent) => void;
  now: number;
}) {
  const active = useMemo(
    () => snapshot.outcomes.filter((outcome) => outcome.active),
    [snapshot.outcomes],
  );
  const [manualLeg, setManualLeg] = useState<string>("");
  const [amount, setAmount] = useState("2.00");
  const [slippageBps, setSlippageBps] = useState(100);
  const [quote, setQuote] = useState<LiveQuote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const quoteSeqRef = useRef(0);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stressAck, setStressAck] = useState(false);
  const [result, setResult] = useState<{
    signature: string;
    slot: number | null;
    confirmed: boolean;
    before: number;
    after: number | null;
    outcome: string;
    direction: TradeIntent["direction"];
    amountUsdc: number;
  } | null>(null);

  useEffect(() => {
    if (
      (!manualLeg || !active.some((outcome) => outcome.marketPda === manualLeg)) &&
      active[0]
    ) {
      setManualLeg(active[0].marketPda);
    }
  }, [active, manualLeg]);

  useEffect(() => {
    if (!intent) return;
    setAmount(intent.amountUsdc.toFixed(2));
    setQuote(null);
    setResult(null);
    setError(null);
    setStressAck(false);
  }, [intent]);

  const freshSecondsLeft = quote
    ? Math.max(0, quote.expiresAt - Math.floor(now / 1000))
    : 0;
  const quoteExpired = Boolean(quote && freshSecondsLeft <= 0);
  const numericAmount = Number(amount);
  const amountValid =
    Number.isFinite(numericAmount) &&
    numericAmount >= 0.25 &&
    numericAmount <= MAX_TRADE_USDC;
  const balanceInsufficient = Boolean(
    wallet.balances && numericAmount > wallet.balances.usdc + 1e-9,
  );
  const requiresAck = Boolean(quote && (!quote.improves || intent?.source === "stress"));
  const walletReady = wallet.status === "ready" && Boolean(wallet.client);
  const quoteClient = wallet.client ?? wallet.readClient;
  const canQuote = Boolean(quoteClient);

  const fetchQuoteFor = useCallback(
    async (
      nextIntent: TradeIntent,
      nextAmount: number,
      nextSlippageBps: number,
      clientOverride?: typeof quoteClient,
    ): Promise<LiveQuote> => {
      const activeQuoteClient = clientOverride ?? quoteClient;
      if (!activeQuoteClient) {
        throw new Error("The execution wallet client is not ready yet.");
      }
      if (snapshot.dataQuality !== "complete" || snapshot.activeLegCount !== snapshot.legCount) {
        throw new Error(
          "The group is not fully readable and active. No quote is produced when the 100% invariant cannot be evaluated across every leg.",
        );
      }
      if (!Number.isFinite(nextAmount) || nextAmount < 0.25) {
        throw new Error("Trade size must be at least 0.25 mUSDC.");
      }
      if (nextAmount > MAX_TRADE_USDC) {
        throw new Error(`This keeper ticket is capped at ${MAX_TRADE_USDC} mUSDC.`);
      }

      const pdas = active.map((outcome) => new PublicKey(outcome.marketPda));
      if (pdas.length < 2) {
        throw new Error("At least two active legs are required to quote a trade.");
      }
      const accounts = await withTimeout(
        fetchMarkets(activeQuoteClient, pdas),
        QUOTE_TIMEOUT_MS,
        "On-chain quote read",
      );
      const live = buildLiveQuote({
        intent: { ...nextIntent, amountUsdc: nextAmount },
        markets: active.map((outcome, index) => ({
          marketPda: outcome.marketPda,
          market: accounts[index] ?? null,
        })),
        slippageBps: nextSlippageBps,
      });
      return live;
    },
    [active, quoteClient, snapshot.dataQuality, snapshot.activeLegCount, snapshot.legCount],
  );

  async function generateQuote(targetIntent: TradeIntent | null = intent) {
    if (!targetIntent) return;
    if (!quoteClient) {
      setError(
        "The browser wallet is still loading. Quotes are read-only and do not need funds.",
      );
      return;
    }
    if (!amountValid) {
      setError(`Enter a trade size between 0.25 and ${MAX_TRADE_USDC} mUSDC.`);
      return;
    }

    const seq = ++quoteSeqRef.current;
    setQuoteBusy(true);
    setError(null);
    setQuote(null);
    setStressAck(false);

    try {
      const live = await fetchQuoteFor(
        { ...targetIntent, amountUsdc: numericAmount },
        numericAmount,
        slippageBps,
        quoteClient,
      );
      if (seq !== quoteSeqRef.current) return;
      setQuote(live);
      log({
        id: activityId("quote"),
        at: Date.now(),
        kind: "quote",
        title: "Exact quote generated",
        detail: `${live.direction === "usdcToNo" ? "BUY NO" : "BUY YES"} ${usdc(
          live.amountUsdc,
        )} mUSDC → ${tokenAmount(live.expectedOutputTokens)} tokens · min out ${tokenAmount(
          live.minOutputTokens,
        )} · fee ${usdc(live.feeUsdc, 4)} mUSDC · Σ ${pct(
          live.aggregateBefore,
        )} → ${pct(live.aggregateAfter)}`,
        tone: live.improves ? "good" : "warn",
      });
    } catch (e) {
      if (seq !== quoteSeqRef.current) return;
      setError(shortError(e));
    } finally {
      if (seq === quoteSeqRef.current) {
        setQuoteBusy(false);
      }
    }
  }

  async function execute() {
    if (!intent || !quote || !wallet.client || !wallet.connection) return;
    if (quoteExpired) {
      setError("This quote expired. Generate a fresh quote before executing.");
      return;
    }
    if (!quote.improves && !stressAck) {
      setError(
        "This quote would move the aggregate away from 100%. Confirm the stress-test acknowledgement or choose a corrective trade.",
      );
      return;
    }
    if (balanceInsufficient) {
      setError("Insufficient mUSDC balance. Top up the execution wallet and retry.");
      return;
    }
    if (intent.source === "stress" && !stressAck) {
      setError("Acknowledge that this is a devnet stress test before executing.");
      return;
    }

    setExecuting(true);
    setError(null);
    setResult(null);

    try {
      // Never sign the quote shown on screen: rebuild it from a fresh batch read
      // of every leg immediately before submission.
      const fresh = await fetchQuoteFor(
        { ...intent, amountUsdc: numericAmount },
        numericAmount,
        slippageBps,
      );

      if (!fresh.improves && !stressAck) {
        setQuote(fresh);
        throw new Error(
          "Fresh on-chain state no longer supports a coherence-improving trade. Review the new quote or wait for the keeper to recalculate.",
        );
      }

      const before = fresh.aggregateBefore;
      const signature = await wallet.client.send.swap(
        new PublicKey(intent.marketPda),
        fresh.direction,
        fresh.amountRaw,
        fresh.minOutputRaw,
      );

      const confirmation = await waitForSignature(wallet.connection, signature);
      setResult({
        signature,
        slot: confirmation?.slot ?? null,
        confirmed: Boolean(confirmation),
        before,
        after: null,
        outcome: intent.outcome,
        direction: fresh.direction,
        amountUsdc: fresh.amountUsdc,
      });

      log({
        id: `swap-${signature}`,
        at: Date.now(),
        kind: "swap",
        title: confirmation
          ? "pm-AMM swap confirmed"
          : "Swap signature submitted",
        detail: `${fresh.direction === "usdcToNo" ? "BUY NO" : "BUY YES"} ${usdc(
          fresh.amountUsdc,
        )} mUSDC on ${intent.outcome} · min out ${tokenAmount(
          fresh.minOutputTokens,
        )} · ${
          confirmation
            ? `${confirmation.status} in slot ${confirmation.slot}`
            : "confirmation status not observed yet; verify on Solscan"
        }`,
        tone: confirmation ? "good" : "warn",
        signature,
      });

      await wallet.refresh();
      const next = await refreshGroup();
      const after = next?.aggregateProbability ?? null;

      setResult((prev) =>
        prev ? { ...prev, after } : prev,
      );

      log({
        id: `coherence-${signature}`,
        at: Date.now(),
        kind: "coherence",
        title: "Coherence re-measured",
        detail:
          after === null
            ? "Swap confirmed, but the group snapshot could not be refreshed. Re-scan before relying on the result."
            : `Σ YES ${pct(before)} → ${pct(after)} (${pp(
                after - before,
              )}). Re-read from the configured group account after confirmation.`,
        tone: after === null ? "warn" : "neutral",
        signature,
        before,
        after: after ?? undefined,
      });

      setQuote(null);
      onIntent(null);
    } catch (e) {
      setQuote(null);
      setError(shortError(e));
      log({
        id: activityId("error"),
        at: Date.now(),
        kind: "error",
        title: "Swap not completed",
        detail: shortError(e),
        tone: "bad",
      });
    } finally {
      setExecuting(false);
    }
  }

  function updateDirection(direction: TradeIntent["direction"]) {
    if (!intent) return;
    const matchesKeeper =
      snapshot.recommendation?.marketPda === intent.marketPda &&
      snapshot.recommendation?.direction === direction;
    const nextIntent: TradeIntent = {
      ...intent,
      direction,
      amountUsdc: amountValid ? numericAmount : intent.amountUsdc,
      source: matchesKeeper
        ? "keeper"
        : intent.source === "stress"
          ? "stress"
          : "manual",
    };
    onIntent(nextIntent);
    if (canQuote && amountValid) {
      void generateQuote(nextIntent);
    }
  }

  function updateOutcome(marketPda: string) {
    const outcome = active.find((item) => item.marketPda === marketPda);
    if (!outcome || !intent) return;
    const matchesKeeper =
      snapshot.recommendation?.marketPda === marketPda &&
      snapshot.recommendation?.direction === intent.direction;
    onIntent({
      ...intent,
      marketPda,
      legIndex: outcome.legIndex,
      outcome: outcome.name,
      amountUsdc: amountValid ? numericAmount : intent.amountUsdc,
      source: matchesKeeper
        ? "keeper"
        : intent.source === "stress"
          ? "stress"
          : "manual",
    });
  }

  function startManual(direction: TradeIntent["direction"]) {
    const outcome = active.find((item) => item.marketPda === manualLeg) ?? active[0];
    if (!outcome) return;
    onIntent({
      marketPda: outcome.marketPda,
      legIndex: outcome.legIndex,
      outcome: outcome.name,
      direction,
      amountUsdc: amountValid ? numericAmount : 2,
      source: "manual",
    });
  }

  const sourceTone =
    intent?.source === "keeper" ? "good" : intent?.source === "stress" ? "warn" : "neutral";

  return (
    <section id="execution" className="panel rise p-5 md:p-6">
      <SectionHeading
        index="03"
        title="Execution"
        description="A quote is advisory until it is rebuilt from fresh accounts in your browser. Every swap needs explicit approval and a bounded minimum output."
        right={
          <Pill tone={walletReady ? "good" : wallet.status === "error" ? "bad" : "warn"}>
            <Wallet size={10} />
            {walletReady ? "wallet ready" : wallet.status}
          </Pill>
        }
      />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel2/45 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full border border-line2 bg-panel3 text-muted">
            <Wallet size={11} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-mono text-[10px] text-fg">
              {wallet.publicKey
                ? `${wallet.publicKey.toBase58().slice(0, 6)}…${wallet.publicKey
                    .toBase58()
                    .slice(-6)}`
                : wallet.mode === "connected"
                  ? "connected wallet"
                  : "burner wallet"}
            </p>
            <p className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
              {wallet.mode === "connected" && !wallet.connected
                ? "no wallet connected · Phantom, Solflare, or Wallet Standard"
                : `${
                    wallet.mode === "connected"
                      ? (wallet.walletName ?? "connected wallet")
                      : "burner wallet"
                  }${
                    wallet.balances
                      ? ` · ${usdc(wallet.balances.usdc)} mUSDC · ${wallet.balances.sol.toFixed(
                          3,
                        )} SOL`
                      : " · reading balances"
                  }`}
            </p>
          </div>
        </div>
        {wallet.mode === "connected" && !wallet.connected ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={wallet.connect}
              className="btn btn-sm"
            >
              Connect wallet
            </button>
            <button
              type="button"
              onClick={() => wallet.setMode("burner")}
              className="btn btn-sm btn-ghost"
            >
              Use burner
            </button>
          </div>
        ) : (
          !walletReady &&
          (wallet.status === "error" || wallet.status === "unfunded") && (
            <button
              type="button"
              onClick={() => void wallet.fund()}
              className="btn btn-sm"
            >
              {wallet.mode === "connected" ? "Fund via faucet" : "Retry faucet"}
            </button>
          )
        )}
      </div>

      {canQuote && !walletReady && (
        <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-relaxed text-amber/85">
          <AlertTriangle size={11} className="mt-[1px] shrink-0" />
          Quote-only mode: live quotes still work, but execution stays disabled
          until the active wallet has devnet mUSDC and SOL.
        </p>
      )}

      {!intent ? (
        <div className="mt-4">
          <EmptyState
            icon={<ScanLine size={17} />}
            title="No trade staged"
            description="Stage the keeper recommendation, or start a small manual devnet trade to stress-test the group. Every quote is rebuilt from live pm-AMM reserves."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                {snapshot.recommendation ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      onIntent({
                        marketPda: snapshot.recommendation!.marketPda,
                        legIndex: snapshot.recommendation!.legIndex,
                        outcome: snapshot.recommendation!.outcome,
                        direction: snapshot.recommendation!.direction,
                        amountUsdc: snapshot.recommendation!.amountUsdc,
                        source: "keeper",
                      })
                    }
                  >
                    <Zap size={12} />
                    Stage keeper trade
                  </button>
                ) : null}
                <select
                  value={manualLeg}
                  onChange={(event) => setManualLeg(event.target.value)}
                  className="h-8 rounded-md border border-line2 bg-panel3 px-2 text-[11px] text-fg"
                  aria-label="Select an outcome for a manual trade"
                >
                  {active.map((outcome) => (
                    <option key={outcome.marketPda} value={outcome.marketPda}>
                      {outcome.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => startManual("usdcToYes")}
                >
                  <ArrowUpRight size={11} />
                  Buy YES
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => startManual("usdcToNo")}
                >
                  <ArrowDownRight size={11} />
                  Buy NO
                </button>
              </div>
            }
          />
          {result && <ResultCard result={result} cluster={snapshot.network} />}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pill tone={sourceTone}>
                {intent.source === "keeper"
                  ? "keeper recommendation"
                  : intent.source === "stress"
                    ? "stress test"
                    : "manual trade"}
              </Pill>
              {intent.source === "stress" && (
                <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-amber">
                  creates drift
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                onIntent(null);
                setQuote(null);
                setError(null);
              }}
              className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint transition hover:text-fg"
            >
              clear ticket
            </button>
          </div>

          {intent.source === "stress" && (
            <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.055] px-3 py-2.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber" />
              <p className="text-[10.5px] leading-relaxed text-amber/90">
                Stress test: this purchase intentionally pushes the group away
                from coherence so the keeper has drift to detect. It is not a
                corrective trade. Devnet mUSDC only.
              </p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="eyebrow mb-1.5 block">Outcome</span>
              <select
                value={intent.marketPda}
                onChange={(event) => updateOutcome(event.target.value)}
                className="h-10 w-full rounded-lg border border-line2 bg-panel3 px-3 text-[12px] text-fg outline-none transition focus:border-accent/60"
              >
                {active.map((outcome) => (
                  <option key={outcome.marketPda} value={outcome.marketPda}>
                    {outcome.name} · {pct(outcome.probability)}
                  </option>
                ))}
              </select>
            </label>

            <div>
              <span className="eyebrow mb-1.5 block">Direction</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-ink/50 p-1">
                <button
                  type="button"
                  onClick={() => updateDirection("usdcToYes")}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold transition ${
                    intent.direction === "usdcToYes"
                      ? "bg-accent text-ink"
                      : "text-muted hover:bg-panel3 hover:text-fg"
                  }`}
                >
                  <ArrowUpRight size={12} />
                  Buy YES
                </button>
                <button
                  type="button"
                  onClick={() => updateDirection("usdcToNo")}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold transition ${
                    intent.direction === "usdcToNo"
                      ? "bg-rose text-ink"
                      : "text-muted hover:bg-panel3 hover:text-fg"
                  }`}
                >
                  <ArrowDownRight size={12} />
                  Buy NO
                </button>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
            <label className="block">
              <span className="eyebrow mb-1.5 block">Amount (mUSDC)</span>
              <div className="relative">
                <input
                  type="number"
                  min="0.25"
                  max={MAX_TRADE_USDC}
                  step="0.25"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setQuote(null);
                    setStressAck(false);
                  }}
                  className="h-10 w-full rounded-lg border border-line2 bg-panel3 px-3 pr-16 font-mono text-[14px] text-fg outline-none transition focus:border-accent/60"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
                  mUSDC
                </span>
              </div>
              <div className="mt-1.5 flex gap-1">
                {PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setAmount(preset.toFixed(2));
                      setQuote(null);
                      setStressAck(false);
                    }}
                    className={`h-6 rounded border px-2 font-mono text-[9px] transition ${
                      amount === preset.toFixed(2)
                        ? "border-accent/40 bg-accent/[0.08] text-accent"
                        : "border-line text-faint hover:border-line2 hover:text-fg"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </label>

            <label className="block">
              <span className="eyebrow mb-1.5 block">Slippage bound</span>
              <select
                value={slippageBps}
                onChange={(event) => {
                  setSlippageBps(Number(event.target.value));
                  setQuote(null);
                  setStressAck(false);
                }}
                className="h-10 w-full rounded-lg border border-line2 bg-panel3 px-3 font-mono text-[12px] text-fg outline-none transition focus:border-accent/60"
              >
                <option value={50}>0.50% · tight</option>
                <option value={100}>1.00% · default</option>
                <option value={200}>2.00% · loose</option>
              </select>
              <p className="mt-1.5 text-[9.5px] leading-relaxed text-faint">
                minOutput = quote × (1 − bound). Quoted limit only, never a
                market order.
              </p>
            </label>
          </div>

          {(!amountValid || balanceInsufficient) && (
            <div className="flex items-start gap-2 text-[10.5px] leading-relaxed text-amber/90">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              {!amountValid
                ? `Enter an amount between 0.25 and ${MAX_TRADE_USDC} mUSDC.`
                : "This amount exceeds the active wallet's mUSDC balance."}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void generateQuote()}
              disabled={!canQuote || quoteBusy || !amountValid}
              className="btn btn-primary"
            >
              {quoteBusy ? (
                <Loader2 size={14} className="spin" />
              ) : (
                <RefreshCw size={14} />
              )}
              {quote ? "Re-quote from fresh state" : "Get fresh on-chain quote"}
            </button>
            {quote && (
              <Pill tone={quoteExpired ? "bad" : freshSecondsLeft <= 5 ? "warn" : "good"}>
                <Clock size={10} />
                {quoteExpired ? "expired" : `valid ${freshSecondsLeft}s`}
              </Pill>
            )}
            <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
              batch read · all legs
            </span>
          </div>

          {quote && (
            <div className="space-y-3">
              <div className="rounded-xl border border-line2 bg-ink/45 p-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="eyebrow">Estimated coherence impact</p>
                    <div className="mt-1.5 flex items-center gap-2.5">
                      <span className="num text-[24px] text-muted">
                        {pct(quote.aggregateBefore)}
                      </span>
                      <ArrowRight size={15} className="text-faint" />
                      <span
                        className={`num text-[30px] ${
                          quote.improves ? "text-accent" : "text-amber"
                        }`}
                      >
                        {pct(quote.aggregateAfter)}
                      </span>
                    </div>
                    <p
                      className={`mt-1 font-mono text-[10px] ${
                        quote.improves ? "text-accent" : "text-amber"
                      }`}
                    >
                      {quote.improves ? "reduces" : "increases"} deviation by{" "}
                      {Math.abs(quote.improvementPts).toFixed(2)} pp
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="eyebrow">Price impact</p>
                    <p className="num mt-1 text-[17px] text-fg">
                      {quote.priceImpactPct.toFixed(2)}%
                    </p>
                    <p className="mt-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
                      YES {pct(quote.currentProbability)} →{" "}
                      {pct(quote.expectedProbability)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <QuoteMetric
                    label="Expected output"
                    value={tokenAmount(quote.expectedOutputTokens)}
                    suffix={quote.direction === "usdcToNo" ? "NO tokens" : "YES tokens"}
                  />
                  <QuoteMetric
                    label="Protocol fee"
                    value={usdc(quote.feeUsdc, 4)}
                    suffix="mUSDC"
                  />
                  <QuoteMetric
                    label="Min output"
                    value={tokenAmount(quote.minOutputTokens)}
                    suffix={`${quote.slippageBps / 100}% bound`}
                  />
                  <QuoteMetric
                    label="Max payout"
                    value={usdc(quote.maxPayoutUsdc)}
                    suffix="mUSDC if correct"
                  />
                  <QuoteMetric
                    label="Implied token price"
                    value={`${usdc(quote.impliedTokenPrice, 4)}`}
                    suffix="mUSDC / token"
                  />
                  <QuoteMetric
                    label="Read at"
                    value={clockTime(quote.fetchedAt * 1000)}
                    suffix="chain time"
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <CheckRow
                  ok={!quoteExpired}
                  label="Fresh batch read"
                  detail={`${quote.legs.length} legs at ${clockTime(quote.fetchedAt * 1000)}`}
                />
                <CheckRow
                  ok={quote.minOutputRaw > 0}
                  label="Output protected"
                  detail={`min ${tokenAmount(quote.minOutputTokens)} tokens`}
                />
                <CheckRow
                  ok={quote.improves}
                  warn={!quote.improves}
                  label={quote.improves ? "Improves coherence" : "Worsens coherence"}
                  detail={`${quote.improvementPts >= 0 ? "+" : ""}${quote.improvementPts.toFixed(
                    2,
                  )} pp`}
                />
              </div>

              {requiresAck && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber/25 bg-amber/[0.045] px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={stressAck}
                    onChange={(event) => setStressAck(event.target.checked)}
                    className="mt-[2px] h-3.5 w-3.5 accent-[#f2b35d]"
                  />
                  <span className="text-[10.5px] leading-relaxed text-amber/90">
                    I understand this is a devnet stress test and may move the
                    group away from 100% coherence. This is not a keeper
                    correction and has no real monetary value.
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={() => void execute()}
                disabled={
                  executing ||
                  quoteExpired ||
                  !walletReady ||
                  balanceInsufficient ||
                  (requiresAck && !stressAck)
                }
                className={`btn w-full ${
                  quote.improves && intent.source !== "stress"
                    ? "btn-primary"
                    : "btn-danger"
                }`}
              >
                {executing ? (
                  <Loader2 size={14} className="spin" />
                ) : quote.improves && intent.source !== "stress" ? (
                  <ShieldCheck size={14} />
                ) : (
                  <AlertTriangle size={14} />
                )}
                {executing
                  ? "Submitting to Solana devnet…"
                  : quoteExpired
                    ? "Quote expired — re-quote"
                    : !walletReady
                      ? wallet.mode === "connected" && !wallet.connected
                        ? "Connect a wallet to execute"
                        : "Execution wallet needs devnet funds"
                      : quote.improves && intent.source !== "stress"
                        ? wallet.mode === "connected"
                          ? `Approve in ${wallet.walletName ?? "wallet"} & execute ${usdc(
                              quote.amountUsdc,
                            )} mUSDC`
                          : `Approve & execute ${usdc(quote.amountUsdc)} mUSDC swap`
                        : "Execute acknowledged stress trade"}
              </button>
              {wallet.mode === "connected" && !wallet.connected && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={wallet.connect}
                    className="btn btn-sm flex-1"
                  >
                    Connect Phantom / Solflare
                  </button>
                  <button
                    type="button"
                    onClick={() => wallet.setMode("burner")}
                    className="btn btn-sm flex-1"
                  >
                    Use instant burner
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose/25 bg-rose/[0.055] px-3 py-2.5">
              <X size={13} className="mt-0.5 shrink-0 text-rose" />
              <p className="text-[10.5px] leading-relaxed text-rose/90">{error}</p>
            </div>
          )}

          {result && <ResultCard result={result} cluster={snapshot.network} />}

          <div className="flex items-start gap-2 border-t border-line/70 pt-3 text-[9.5px] leading-relaxed text-faint">
            <Lock size={11} className="mt-[1px] shrink-0" />
            <span>
              Server RPC credentials never reach the browser. This ticket
              re-reads state and signs through the public devnet RPC with the
              active wallet — a connected Wallet Standard wallet or a
              disposable burner key. 2% pm-AMM fee is taken from the USDC
              input.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

function QuoteMetric({
  label,
  value,
  suffix,
}: {
  label: string;
  value: string;
  suffix: string;
}) {
  return (
    <div className="panel-inset px-2.5 py-2">
      <p className="font-mono text-[8px] uppercase tracking-[0.1em] text-faint">
        {label}
      </p>
      <p className="num mt-1 text-[13px] text-fg">{value}</p>
      <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-faint">
        {suffix}
      </p>
    </div>
  );
}

function CheckRow({
  ok,
  warn = false,
  label,
  detail,
}: {
  ok: boolean;
  warn?: boolean;
  label: string;
  detail: string;
}) {
  const tone = ok ? "text-accent" : warn ? "text-amber" : "text-rose";
  return (
    <div className="flex items-start gap-2 rounded-lg border border-line bg-panel2/35 px-2.5 py-2">
      <span className={`mt-[1px] ${tone}`}>
        {ok ? <Check size={12} /> : <AlertTriangle size={12} />}
      </span>
      <div>
        <p className="text-[10px] font-medium text-fg">{label}</p>
        <p className="mt-0.5 font-mono text-[8.5px] text-faint">{detail}</p>
      </div>
    </div>
  );
}

function ResultCard({
  result,
  cluster,
}: {
  result: {
    signature: string;
    slot: number | null;
    confirmed: boolean;
    before: number;
    after: number | null;
    outcome: string;
    direction: TradeIntent["direction"];
    amountUsdc: number;
  };
  cluster: string;
}) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-accent/20 bg-accent/[0.035]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-accent/15 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 size={14} className="text-accent" />
          <p className="text-[11.5px] font-semibold text-fg">
            {result.confirmed
              ? `Confirmed on Solana ${cluster}`
              : "Signature submitted · confirmation pending"}
          </p>
        </div>
        {result.after !== null && (
          <p className="font-mono text-[10px] text-accent">
            Σ {pct(result.before)} → {pct(result.after)}
          </p>
        )}
      </div>
      <div className="space-y-2 px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted">
          <span>
            {result.direction === "usdcToNo" ? "BUY NO" : "BUY YES"}{" "}
            {usdc(result.amountUsdc)} mUSDC
          </span>
          <span className="text-faint">·</span>
          <span>{result.outcome}</span>
          {result.slot !== null && (
            <>
              <span className="text-faint">·</span>
              <span className="font-mono">slot {result.slot}</span>
            </>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-ink/45 px-2.5 py-1.5">
          <code className="truncate font-mono text-[9.5px] text-fg">
            {result.signature}
          </code>
          <a
            href={solscanTx(result.signature, cluster)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-mono text-[9px] uppercase tracking-[0.1em] text-accent transition hover:text-accent2"
          >
            Solscan <ExternalLink size={9} />
          </a>
        </div>
        {result.after !== null && (
          <p className="text-[9.5px] leading-relaxed text-muted">
            Post-trade state was re-read from the configured PREDICT group
            account. The signature above is a real devnet transaction.
          </p>
        )}
      </div>
    </div>
  );
}
