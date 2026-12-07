"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Scale,
  Target,
} from "lucide-react";
import type { GroupSnapshot } from "@/lib/pmamm/types";
import { pct, pp } from "@/lib/format";
import {
  Pill,
  SectionHeading,
  StatusPill,
  statusTone,
  toneText,
} from "./ui";

const SEGMENT_COLORS = [
  "#c4ff61",
  "#70e3f5",
  "#f2b35d",
  "#c7a6ff",
  "#ff9d9d",
  "#8fe33f",
  "#5ec8e5",
  "#d7e3ea",
];

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function Gauge({
  aggregate,
  status,
}: {
  aggregate: number | null;
  status: GroupSnapshot["status"];
}) {
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 106;
  const stroke = 9;
  const circumference = 2 * Math.PI * radius;
  const arcLength = circumference * 0.75;
  const fraction =
    aggregate === null ? 0 : Math.max(0, Math.min(1, aggregate / 1.3));
  const progress = arcLength * fraction;
  const tone = statusTone(status);
  const color =
    tone === "good"
      ? "#c4ff61"
      : tone === "warn"
        ? "#f2b35d"
        : tone === "bad"
          ? "#ff7d7d"
          : tone === "cyan"
            ? "#70e3f5"
            : "#52616b";

  const ticks = Array.from({ length: 14 }, (_, i) => i / 10);
  const targetAngle = 135 + 270 * (1 / 1.3);
  const targetInner = polar(cx, cy, radius - 17, targetAngle);
  const targetOuter = polar(cx, cy, radius + 14, targetAngle);
  const targetLabel = polar(cx, cy, radius + 31, targetAngle);

  return (
    <div className="relative mx-auto w-full max-w-[300px]">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full"
        role="img"
        aria-label={
          aggregate === null
            ? "Aggregate probability unavailable"
            : `Aggregate YES probability ${pct(aggregate)}`
        }
      >
        <defs>
          <filter id="sumone-gauge-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="#131d23"
          strokeWidth={stroke + 8}
        />
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="#1b2831"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${arcLength} ${circumference}`}
          transform={`rotate(135 ${cx} ${cy})`}
        />

        {ticks.map((tick) => {
          const angle = 135 + 270 * (tick / 1.3);
          const inner = polar(cx, cy, radius - 12, angle);
          const outer = polar(cx, cy, radius - (Number.isInteger(tick * 10) ? 20 : 16), angle);
          return (
            <line
              key={tick}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke={tick === 1 ? "rgba(232,238,242,0.55)" : "rgba(131,145,155,0.24)"}
              strokeWidth={tick === 1 ? 1.4 : 1}
            />
          );
        })}

        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${progress} ${circumference}`}
          transform={`rotate(135 ${cx} ${cy})`}
          filter="url(#sumone-gauge-glow)"
          style={{ transition: "stroke-dasharray 800ms cubic-bezier(0.22,1,0.36,1)" }}
        />

        <line
          x1={targetInner.x}
          y1={targetInner.y}
          x2={targetOuter.x}
          y2={targetOuter.y}
          stroke="rgba(232,238,242,0.7)"
          strokeWidth="1.4"
        />
        <circle cx={targetOuter.x} cy={targetOuter.y} r="2.4" fill="#e8eef2" />
        <text
          x={targetLabel.x}
          y={targetLabel.y}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="#83919b"
          fontSize="7.5"
          fontFamily="var(--font-mono)"
          letterSpacing="1.2"
        >
          100
        </text>

        <text
          x={cx}
          y={cy - 18}
          textAnchor="middle"
          fill="#52616b"
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          letterSpacing="1.6"
        >
          AGGREGATE YES
        </text>
        <text
          x={cx}
          y={cy + 22}
          textAnchor="middle"
          fill={aggregate === null ? "#52616b" : "#e8eef2"}
          fontSize="42"
          fontFamily="var(--font-mono)"
          fontWeight="500"
          letterSpacing="-2.2"
        >
          {aggregate === null ? "—" : (aggregate * 100).toFixed(2)}
        </text>
        <text
          x={cx}
          y={cy + 42}
          textAnchor="middle"
          fill="#83919b"
          fontSize="10"
          fontFamily="var(--font-mono)"
          letterSpacing="1.3"
        >
          PERCENT
        </text>
        <text
          x={cx}
          y={cy + 72}
          textAnchor="middle"
          fill={color}
          fontSize="8.5"
          fontFamily="var(--font-mono)"
          letterSpacing="1.5"
        >
          TARGET 100.00
        </text>
      </svg>
    </div>
  );
}

function CompositionBar({ snapshot }: { snapshot: GroupSnapshot }) {
  const total = snapshot.aggregateProbability;
  const maxScale = Math.max(1.3, (total ?? 1) * 1.06);
  const targetLeft = (1 / maxScale) * 100;
  const active = snapshot.outcomes.filter((outcome) => outcome.active);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="eyebrow">Probability mass</span>
        <span className="font-mono text-[9.5px] text-faint">
          scale 0–{(maxScale * 100).toFixed(0)}%
        </span>
      </div>
      <div className="relative h-9 overflow-hidden rounded-lg border border-line bg-ink/70">
        <div
          className="absolute inset-y-0 bg-rose/[0.055]"
          style={{ left: `${targetLeft}%`, right: 0 }}
        />
        <div className="absolute inset-0 flex">
          {active.map((outcome, index) => (
            <div
              key={outcome.marketPda}
              className="h-full border-r border-ink/50 last:border-r-0"
              style={{
                width: `${Math.max(0, (outcome.probability / maxScale) * 100)}%`,
                background: `${SEGMENT_COLORS[index % SEGMENT_COLORS.length]}22`,
              }}
              title={`${outcome.name}: ${pct(outcome.probability)}`}
            >
              <span
                className="block h-full border-r-2"
                style={{
                  borderColor: SEGMENT_COLORS[index % SEGMENT_COLORS.length],
                  width: 0,
                }}
              />
            </div>
          ))}
        </div>
        <div
          className="absolute inset-y-0 z-10 w-px bg-fg/70"
          style={{ left: `${targetLeft}%` }}
        >
          <span className="absolute -top-[1px] left-1 font-mono text-[7.5px] tracking-[0.12em] text-fg/60">
            100
          </span>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
        {active.map((outcome, index) => (
          <div
            key={outcome.marketPda}
            className="flex items-center gap-1.5 text-[10px] text-muted"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: SEGMENT_COLORS[index % SEGMENT_COLORS.length],
              }}
            />
            <span className="max-w-[110px] truncate">{outcome.name}</span>
            <span className="num text-fg">{pct(outcome.probability)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CoherencePanel({ snapshot }: { snapshot: GroupSnapshot }) {
  const aggregate = snapshot.aggregateProbability;
  const deviation = snapshot.deviation;
  const tone = statusTone(snapshot.status);
  const seedy =
    snapshot.outcomes.length > 0
      ? snapshot.outcomes.reduce((sum, o) => sum + o.seedProbability, 0)
      : snapshot.totalSeededBps / 10_000;

  return (
    <section id="overview" className="panel rise p-5 md:p-6">
      <SectionHeading
        index="01"
        title="Probability coherence"
        description="One invariant, read from live pm-AMM reserves: the YES probabilities of mutually exclusive, exhaustive outcomes must sum to 100%."
        right={<StatusPill status={snapshot.status} />}
      />

      <div className="mt-5 grid items-center gap-6 lg:grid-cols-[300px_1fr]">
        <div className="relative">
          <div className="pointer-events-none absolute inset-x-6 bottom-8 top-6 rounded-full bg-[radial-gradient(circle,rgba(196,255,97,0.06),transparent_65%)] blur-2xl" />
          <Gauge aggregate={aggregate} status={snapshot.status} />
        </div>

        <div className="min-w-0">
          <div className="grid gap-4 sm:grid-cols-[1.25fr_1fr]">
            <div className="panel-inset px-4 py-3.5">
              <p className="eyebrow">Deviation from target</p>
              <p className={`num mt-1.5 text-[34px] leading-none ${toneText[tone]}`}>
                {pp(deviation)}
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                {aggregate === null
                  ? "Aggregate suppressed until every active leg can be read."
                  : snapshot.status === "coherent"
                    ? "Inside the coherence band. No keeper trade is justified."
                    : snapshot.status === "warning"
                      ? "Outside the warning band, but below the execution threshold."
                      : deviation !== null && deviation > 0
                        ? "Aggregate YES is overpriced. The keeper considers buying NO."
                        : "Aggregate YES is underpriced. The keeper considers buying YES."}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="panel-inset px-3 py-3">
                <div className="flex items-center gap-1.5 text-faint">
                  <Target size={11} />
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.12em]">
                    Target
                  </span>
                </div>
                <p className="num mt-2 text-[17px] text-fg">100.00%</p>
              </div>
              <div className="panel-inset px-3 py-3">
                <div className="flex items-center gap-1.5 text-faint">
                  <Scale size={11} />
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.12em]">
                    Seed
                  </span>
                </div>
                <p className="num mt-2 text-[17px] text-fg">{pct(seedy)}</p>
              </div>
              <div className="panel-inset px-3 py-3">
                <div className="flex items-center gap-1.5 text-faint">
                  <CheckCircle2 size={11} />
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.12em]">
                    Active
                  </span>
                </div>
                <p className="num mt-2 text-[17px] text-fg">
                  {snapshot.activeLegCount}
                  <span className="text-faint">/{snapshot.legCount}</span>
                </p>
              </div>
              <div className="panel-inset px-3 py-3">
                <div className="flex items-center gap-1.5 text-faint">
                  <Info size={11} />
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.12em]">
                    Read
                  </span>
                </div>
                <p className="num mt-2 text-[17px] text-fg">{snapshot.readMs}ms</p>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <CompositionBar snapshot={snapshot} />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Pill tone="neutral">target 100.00%</Pill>
            <Pill tone="good">coherent ±{(snapshot.thresholds.warning * 100).toFixed(2)} pp</Pill>
            <Pill tone="warn">watch ≥{(snapshot.thresholds.warning * 100).toFixed(2)} pp</Pill>
            <Pill tone="bad">execute ≥{(snapshot.thresholds.execution * 100).toFixed(2)} pp</Pill>
          </div>

          {snapshot.noActionReason && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-panel2/50 px-3 py-2.5">
              <Info size={12} className="mt-[1px] shrink-0 text-faint" />
              <p className="text-[10.5px] leading-relaxed text-muted">
                {snapshot.noActionReason}
              </p>
            </div>
          )}

          {snapshot.notes.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {snapshot.notes.slice(0, 2).map((note, i) => (
                <div key={i} className="flex items-start gap-2 text-[10px] leading-relaxed text-faint">
                  {snapshot.dataQuality === "partial" || snapshot.status === "unknown" ? (
                    <AlertTriangle size={11} className="mt-[1px] shrink-0 text-amber/70" />
                  ) : (
                    <Info size={11} className="mt-[1px] shrink-0" />
                  )}
                  <span>{note}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
