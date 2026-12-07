"use client";

import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  FlaskConical,
  Info,
  Layers,
  Radius,
} from "lucide-react";
import type { GroupSnapshot, TradeIntent } from "@/lib/pmamm/types";
import {
  compactAddress,
  duration,
  pct,
  pp,
  solscanAccount,
} from "@/lib/format";
import { Pill, SectionHeading, StatusPill } from "./ui";

export function MarketMonitor({
  snapshot,
  onStage,
  now,
  cluster,
}: {
  snapshot: GroupSnapshot;
  onStage: (intent: TradeIntent) => void;
  now: number;
  cluster: string;
}) {
  const rec = snapshot.recommendation;
  const [stressLeg, setStressLeg] = useState("");
  const [stressAmount, setStressAmount] = useState("2.00");
  const active = snapshot.outcomes.filter((outcome) => outcome.active);
  const secondsLeft = Math.max(0, snapshot.endTs - Math.floor(now / 1000));

  useEffect(() => {
    if (!stressLeg && active[0]) setStressLeg(active[0].marketPda);
    if (stressLeg && !active.some((o) => o.marketPda === stressLeg) && active[0]) {
      setStressLeg(active[0].marketPda);
    }
  }, [active, stressLeg]);

  function stageStress(direction: "usdcToYes" | "usdcToNo") {
    const outcome = active.find((item) => item.marketPda === stressLeg) ?? active[0];
    if (!outcome) return;
    const numeric = Number(stressAmount);
    onStage({
      marketPda: outcome.marketPda,
      legIndex: outcome.legIndex,
      outcome: outcome.name,
      direction,
      amountUsdc: Number.isFinite(numeric) && numeric >= 0.25 ? numeric : 2,
      source: "stress",
    });
    document.getElementById("execution")?.scrollIntoView({ behavior: "smooth" });
  }

  return (
    <section id="markets" className="panel rise p-5 md:p-6">
      <SectionHeading
        index="05"
        title="Market monitor"
        description="Every attached leg, read in one batched RPC call. Probabilities are rescaled to now; seed prices come from each market's on-chain initialPriceBps."
        right={
          <div className="flex items-center gap-2">
            <Pill tone="neutral">
              <Layers size={10} />
              {snapshot.activeLegCount}/{snapshot.legCount} active
            </Pill>
            <StatusPill status={snapshot.status} />
          </div>
        }
      />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Pill tone="neutral">seed Σ {pct(snapshot.totalSeededBps / 10_000)}</Pill>
        <Pill tone={secondsLeft > 0 ? "neutral" : "warn"}>
          closes in {duration(secondsLeft)}
        </Pill>
        <Pill tone="neutral">
          <Radius size={10} />
          group #{snapshot.groupId}
        </Pill>
        {snapshot.outcomes.some((o) => o.status !== "active") && (
          <Pill tone="warn">terminal legs present</Pill>
        )}
      </div>

      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-line md:block">
        <div className="min-w-[720px]">
        <div className="grid grid-cols-[minmax(180px,1.4fr)_minmax(170px,1.2fr)_110px_100px_100px] gap-3 border-b border-line bg-panel2/60 px-4 py-2.5 font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
          <span>Outcome / market</span>
          <span>YES probability</span>
          <span className="text-right">vs seed</span>
          <span className="text-right">State</span>
          <span className="text-right">Action</span>
        </div>

        {snapshot.outcomes.map((outcome, index) => {
          const selected = rec?.legIndex === outcome.legIndex;
          return (
            <div
              key={outcome.marketPda}
              className={`grid grid-cols-[minmax(180px,1.4fr)_minmax(170px,1.2fr)_110px_100px_100px] items-center gap-3 border-b border-line/60 px-4 py-3 transition last:border-b-0 ${
                selected ? "bg-accent/[0.035]" : "hover:bg-panel2/40"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[9px] text-faint">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="truncate text-[12.5px] font-medium text-fg">
                    {outcome.name}
                  </span>
                  {selected && <Pill tone="good">selected</Pill>}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <a
                    href={solscanAccount(outcome.marketPda, cluster)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[8.5px] text-faint transition hover:text-muted"
                  >
                    #{outcome.marketId} · {compactAddress(outcome.marketPda, 4, 4)}
                    <ExternalLink size={8} />
                  </a>
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="num text-[17px] text-fg">
                    {pct(outcome.probability)}
                  </span>
                  <span className="font-mono text-[8px] text-faint">
                    seed {pct(outcome.seedProbability, 1)}
                  </span>
                </div>
                <ProbabilityBar outcome={outcome} />
              </div>

              <div className="text-right">
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[10.5px] ${
                    outcome.deltaFromSeed > 0.00005
                      ? "text-accent"
                      : outcome.deltaFromSeed < -0.00005
                        ? "text-rose"
                        : "text-faint"
                  }`}
                >
                  {outcome.deltaFromSeed > 0.00005 ? (
                    <ArrowUpRight size={10} />
                  ) : outcome.deltaFromSeed < -0.00005 ? (
                    <ArrowDownRight size={10} />
                  ) : null}
                  {pp(outcome.deltaFromSeed)}
                </span>
                <p className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.1em] text-faint">
                  from seed
                </p>
              </div>

              <div className="text-right">
                <OutcomeState outcome={outcome} />
              </div>

              <div className="flex justify-end">
                {outcome.active ? (
                  <button
                    type="button"
                    onClick={() =>
                      onStage({
                        marketPda: outcome.marketPda,
                        legIndex: outcome.legIndex,
                        outcome: outcome.name,
                        direction:
                          rec?.marketPda === outcome.marketPda
                            ? rec.direction
                            : (snapshot.aggregateProbability ?? 1) >= 1
                              ? "usdcToNo"
                              : "usdcToYes",
                        amountUsdc:
                          rec?.marketPda === outcome.marketPda
                            ? rec.amountUsdc
                            : 2,
                        source: rec?.marketPda === outcome.marketPda ? "keeper" : "manual",
                      })
                    }
                    className={`btn btn-sm ${selected ? "btn-primary" : ""}`}
                  >
                    {selected ? "Use" : "Trade"}
                  </button>
                ) : (
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
                    closed
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {snapshot.outcomes.length === 0 && (
          <div className="px-4 py-10 text-center text-[11px] text-muted">
            No leg accounts could be decoded.
          </div>
        )}
        </div>
      </div>

      <div className="mt-3 space-y-2 md:hidden">
        {snapshot.outcomes.map((outcome, index) => {
          const selected = rec?.legIndex === outcome.legIndex;
          return (
            <div
              key={outcome.marketPda}
              className={`rounded-xl border p-3.5 ${
                selected ? "border-accent/25 bg-accent/[0.035]" : "border-line bg-panel2/35"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[8.5px] text-faint">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="text-[13px] font-medium text-fg">
                      {outcome.name}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[8.5px] text-faint">
                    #{outcome.marketId}
                  </p>
                </div>
                <div className="text-right">
                  <p className="num text-[20px] text-fg">{pct(outcome.probability)}</p>
                  <p
                    className={`font-mono text-[9px] ${
                      outcome.deltaFromSeed >= 0 ? "text-accent" : "text-rose"
                    }`}
                  >
                    {pp(outcome.deltaFromSeed)}
                  </p>
                </div>
              </div>
              <div className="mt-2">
                <ProbabilityBar outcome={outcome} />
              </div>
              <div className="mt-2.5 flex items-center justify-between">
                <OutcomeState outcome={outcome} />
                {outcome.active ? (
                  <button
                    type="button"
                    onClick={() =>
                      onStage({
                        marketPda: outcome.marketPda,
                        legIndex: outcome.legIndex,
                        outcome: outcome.name,
                        direction:
                          (snapshot.aggregateProbability ?? 1) >= 1
                            ? "usdcToNo"
                            : "usdcToYes",
                        amountUsdc: 2,
                        source: "manual",
                      })
                    }
                    className="btn btn-sm"
                  >
                    Trade
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {snapshot.notes.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-panel2/40 px-3 py-2.5">
          <Info size={12} className="mt-[1px] shrink-0 text-faint" />
          <p className="text-[10px] leading-relaxed text-muted">
            {snapshot.notes[0]}
          </p>
        </div>
      )}

      {active.length > 0 && (
        <details className="group mt-4 rounded-xl border border-line bg-panel2/30">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
            <span className="flex items-center gap-2">
              <FlaskConical size={13} className="text-amber" />
              <span className="text-[10.5px] font-medium text-fg">Stress lab</span>
              <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
                create real drift
              </span>
            </span>
            <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
              devnet only
            </span>
          </summary>
          <div className="border-t border-line px-4 py-3.5">
            <p className="max-w-[80ch] text-[10px] leading-relaxed text-muted">
              Stage a real YES or NO purchase to move the group away from 100%.
              This is a demonstration control, not a keeper action. The trade
              still goes through the official quote helper, a minimum-output
              bound, explicit approval and on-chain confirmation.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="min-w-[160px] flex-1">
                <span className="eyebrow mb-1 block">Outcome</span>
                <select
                  value={stressLeg}
                  onChange={(event) => setStressLeg(event.target.value)}
                  className="h-9 w-full rounded-lg border border-line2 bg-panel3 px-2.5 text-[11px] text-fg"
                >
                  {active.map((outcome) => (
                    <option key={outcome.marketPda} value={outcome.marketPda}>
                      {outcome.name} · {pct(outcome.probability)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="w-[120px]">
                <span className="eyebrow mb-1 block">mUSDC</span>
                <input
                  type="number"
                  min="0.25"
                  max="10"
                  step="0.25"
                  value={stressAmount}
                  onChange={(event) => setStressAmount(event.target.value)}
                  className="h-9 w-full rounded-lg border border-line2 bg-panel3 px-2.5 font-mono text-[11px] text-fg"
                />
              </label>
              <button
                type="button"
                onClick={() => stageStress("usdcToYes")}
                className="btn btn-sm border-amber/30 text-amber hover:border-amber/50 hover:bg-amber/[0.07]"
              >
                Stage YES drift
              </button>
              <button
                type="button"
                onClick={() => stageStress("usdcToNo")}
                className="btn btn-sm"
              >
                Stage NO drift
              </button>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}

function ProbabilityBar({
  outcome,
}: {
  outcome: GroupSnapshot["outcomes"][number];
}) {
  const width = Math.max(0, Math.min(100, outcome.probability * 100));
  const seed = Math.max(0, Math.min(100, outcome.seedProbability * 100));
  return (
    <div className="relative mt-1.5">
      <div className="bar-track h-[6px]">
        <div
          className="bar-fill"
          style={{
            width: `${width}%`,
            background:
              outcome.probability >= outcome.seedProbability
                ? "linear-gradient(90deg,#6f9f3d,#c4ff61)"
                : "linear-gradient(90deg,#8d4f4f,#ff7d7d)",
          }}
        />
      </div>
      <span
        className="absolute -top-[2px] h-[10px] w-px bg-fg/50"
        style={{ left: `${seed}%` }}
        title={`Seed ${pct(outcome.seedProbability)}`}
      />
    </div>
  );
}

function OutcomeState({
  outcome,
}: {
  outcome: GroupSnapshot["outcomes"][number];
}) {
  if (outcome.resolved) {
    return (
      <Pill tone={outcome.winningSide === "yes" ? "good" : "bad"}>
        {outcome.winningSide === "yes" ? "YES won" : outcome.winningSide === "no" ? "NO won" : "resolved"}
      </Pill>
    );
  }
  if (outcome.status === "expired") return <Pill tone="warn">expired</Pill>;
  return (
    <Pill tone="neutral">
      <span className="status-dot status-live text-accent" />
      active
    </Pill>
  );
}
