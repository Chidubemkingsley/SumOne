"use client";

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDollarSign,
  Info,
  Scale,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { GroupSnapshot, TradeIntent } from "@/lib/pmamm/types";
import { pct, pp, tokenAmount, usdc } from "@/lib/format";
import {
  Pill,
  SectionHeading,
  StatusPill,
  statusTone,
  toneText,
} from "./ui";

export function KeeperPanel({
  snapshot,
  intent,
  onStage,
}: {
  snapshot: GroupSnapshot;
  intent: TradeIntent | null;
  onStage: (intent: TradeIntent) => void;
}) {
  const rec = snapshot.recommendation;
  const isStaged =
    Boolean(rec && intent) &&
    rec?.marketPda === intent?.marketPda &&
    rec?.direction === intent?.direction;
  const tone = statusTone(snapshot.status);

  return (
    <section id="keeper" className="panel rise p-5 md:p-6">
      <SectionHeading
        index="02"
        title="Keeper analysis"
        description="Incremental rebalancing: quote a bounded swap, estimate the post-trade probability, then re-measure. No trade is assumed to fix the whole group."
        right={<StatusPill status={snapshot.status} />}
      />

      {!rec ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="panel-inset flex items-start gap-3 p-4">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                tone === "good"
                  ? "border-accent/25 bg-accent/[0.07] text-accent"
                  : "border-line2 bg-panel3 text-muted"
              }`}
            >
              {snapshot.status === "coherent" ? (
                <ShieldCheck size={16} />
              ) : (
                <Info size={16} />
              )}
            </div>
            <div>
              <p className="text-[13px] font-semibold text-fg">
                {snapshot.status === "coherent"
                  ? "No corrective trade justified"
                  : "No executable recommendation"}
              </p>
              <p className="mt-1 max-w-[58ch] text-[11px] leading-relaxed text-muted">
                {snapshot.noActionReason ||
                  "The keeper could not produce a safe, bounded quote from the current on-chain state."}
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-line bg-panel2/60 px-4 py-3 text-center">
            <p className="eyebrow">Capital at risk</p>
            <p className="num mt-1 text-[22px] text-fg">0.00</p>
            <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
              mUSDC
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="relative overflow-hidden rounded-xl border border-line2 bg-panel2/70 p-4">
            <div
              className={`pointer-events-none absolute inset-0 opacity-60 ${
                rec.action === "buy-no"
                  ? "bg-[radial-gradient(circle_at_0%_0%,rgba(255,125,125,0.1),transparent_55%)]"
                  : "bg-[radial-gradient(circle_at_0%_0%,rgba(196,255,97,0.1),transparent_55%)]"
              }`}
            />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="eyebrow">Recommended action</p>
                <div className="mt-2 flex items-center gap-3">
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-lg border ${
                      rec.action === "buy-no"
                        ? "border-rose/30 bg-rose/[0.07] text-rose"
                        : "border-accent/30 bg-accent/[0.07] text-accent"
                    }`}
                  >
                    {rec.action === "buy-no" ? (
                      <ArrowDownRight size={18} />
                    ) : (
                      <ArrowUpRight size={18} />
                    )}
                  </span>
                  <div>
                    <p className="text-[20px] font-semibold tracking-[-0.03em] text-fg">
                      {rec.label}
                      <span className="ml-2 text-muted">·</span>
                      <span className="ml-2">{rec.outcome}</span>
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-faint">
                      {usdc(rec.amountUsdc)} mUSDC → {tokenAmount(rec.expectedOutputTokens)}{" "}
                      {rec.action === "buy-no" ? "NO" : "YES"} tokens
                    </p>
                  </div>
                </div>
              </div>
              <div className="text-right">
                <p className="eyebrow">Estimated aggregate</p>
                <p className="num mt-1 text-[27px] leading-none text-fg">
                  {pct(rec.expectedAggregate)}
                </p>
                <p className={`mt-1 font-mono text-[10px] ${toneText.good}`}>
                  {pp(rec.improvementPts / 100)} closer
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <Metric label="YES now" value={pct(rec.currentProbability)} />
            <Metric label="YES after" value={pct(rec.expectedProbability)} />
            <Metric
              label="Aggregate after"
              value={pct(rec.expectedAggregate)}
              tone="good"
            />
            <Metric label="Protocol fee" value={`${usdc(rec.feeUsdc, 4)}`} suffix="mUSDC" />
            <Metric
              label="Min out"
              value={tokenAmount(rec.minOutputTokens)}
              suffix={rec.action === "buy-no" ? "NO" : "YES"}
            />
            <Metric
              label="Efficiency"
              value={rec.efficiencyPtsPerUsdc.toFixed(2)}
              suffix="pp / mUSDC"
            />
          </div>

          <div className="rounded-lg border border-line bg-ink/35 p-3.5">
            <div className="flex items-start gap-2.5">
              <Sparkles size={13} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[11px] leading-relaxed text-muted">
                {rec.rationale}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onStage({
                  marketPda: rec.marketPda,
                  legIndex: rec.legIndex,
                  outcome: rec.outcome,
                  direction: rec.direction,
                  amountUsdc: rec.amountUsdc,
                  source: "keeper",
                })
              }
              className="btn btn-primary"
            >
              <Zap size={14} />
              {isStaged ? "Staged in execution" : "Stage corrective trade"}
              <ArrowRight size={13} />
            </button>
            <Pill tone="neutral">
              <Scale size={10} />
              {rec.slippageBps / 100}% slippage bound
            </Pill>
            <Pill tone="neutral">
              <CircleDollarSign size={10} />
              max payout {usdc(rec.maxPayoutUsdc)} mUSDC
            </Pill>
            <Pill tone="warn">
              <AlertTriangle size={10} />
              not risk-free arbitrage
            </Pill>
          </div>

          {rec.alternatives.length > 0 && (
            <details className="group rounded-lg border border-line bg-panel2/35">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5">
                <span className="flex items-center gap-2 text-[10.5px] font-medium text-muted">
                  <Scale size={12} />
                  Alternative legs &amp; sizes
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint group-open:hidden">
                  open
                </span>
                <span className="hidden font-mono text-[9px] uppercase tracking-[0.12em] text-faint group-open:inline">
                  close
                </span>
              </summary>
              <div className="border-t border-line px-3.5 py-2">
                <div className="grid grid-cols-[1.3fr_0.7fr_0.8fr_0.7fr_auto] gap-2 py-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
                  <span>Outcome</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Σ after</span>
                  <span className="text-right">Improve</span>
                  <span />
                </div>
                {rec.alternatives.map((alt) => (
                  <div
                    key={alt.marketPda}
                    className="grid grid-cols-[1.3fr_0.7fr_0.8fr_0.7fr_auto] items-center gap-2 border-t border-line/60 py-1.5 text-[10.5px]"
                  >
                    <span className="truncate text-fg">{alt.outcome}</span>
                    <span className="num text-right text-muted">
                      {usdc(alt.amountUsdc)}
                    </span>
                    <span className="num text-right text-fg">
                      {pct(alt.expectedAggregate)}
                    </span>
                    <span className="num text-right text-accent">
                      {alt.improvementPts.toFixed(2)} pp
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onStage({
                          marketPda: alt.marketPda,
                          legIndex: alt.legIndex,
                          outcome: alt.outcome,
                          direction: alt.direction,
                          amountUsdc: alt.amountUsdc,
                          source: "manual",
                        })
                      }
                      className="btn btn-sm"
                    >
                      Stage
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}

          <details className="group rounded-lg border border-line bg-panel2/35">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5">
              <span className="flex items-center gap-2 text-[10.5px] font-medium text-muted">
                <Info size={12} />
                Quote assumptions &amp; safety bounds
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
                {rec.assumptions.length}
              </span>
            </summary>
            <ul className="space-y-1.5 border-t border-line px-4 py-3">
              {rec.assumptions.map((assumption, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-[10px] leading-relaxed text-muted"
                >
                  <CheckCircle2 size={11} className="mt-[1px] shrink-0 text-accent/70" />
                  {assumption}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}

      <div className="mt-4 grid gap-3 border-t border-line/70 pt-4 sm:grid-cols-3">
        <Formula
          label="Aggregate"
          formula="S = Σ Pᵢ"
          detail={`${snapshot.activeLegCount} active legs`}
        />
        <Formula
          label="Deviation"
          formula="D = S − 1"
          detail={snapshot.deviation === null ? "suppressed" : pp(snapshot.deviation)}
        />
        <Formula
          label="Curve"
          formula="P = Φ((y − x) / L_eff)"
          detail="rescaled to now"
        />
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  suffix,
  tone,
}: {
  label: string;
  value: string;
  suffix?: string;
  tone?: "good";
}) {
  return (
    <div className="panel-inset px-2.5 py-2">
      <p className="font-mono text-[8px] uppercase tracking-[0.11em] text-faint">
        {label}
      </p>
      <p className={`num mt-1 text-[13px] ${tone === "good" ? "text-accent" : "text-fg"}`}>
        {value}
      </p>
      {suffix && (
        <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-faint">
          {suffix}
        </p>
      )}
    </div>
  );
}

function Formula({
  label,
  formula,
  detail,
}: {
  label: string;
  formula: string;
  detail: string;
}) {
  return (
    <div>
      <p className="font-mono text-[8.5px] uppercase tracking-[0.13em] text-faint">
        {label}
      </p>
      <p className="mono mt-1 text-[11.5px] text-fg">{formula}</p>
      <p className="mt-0.5 font-mono text-[8.5px] text-faint">{detail}</p>
    </div>
  );
}
