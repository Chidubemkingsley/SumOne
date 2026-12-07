"use client";

import { Activity, Info } from "lucide-react";
import type { HistoryPoint } from "@/lib/client/use-group-feed";
import type { GroupSnapshot } from "@/lib/pmamm/types";
import { pct, pp } from "@/lib/format";
import { Pill, SectionHeading } from "./ui";

const WIDTH = 320;
const HEIGHT = 132;
const PAD_X = 10;
const PAD_TOP = 16;
const PAD_BOTTOM = 20;

export function SessionChart({
  history,
  snapshot,
}: {
  history: HistoryPoint[];
  snapshot: GroupSnapshot;
}) {
  const values = history.map((point) => point.total);
  const current = snapshot.aggregateProbability;
  const target = snapshot.thresholds.target;
  const low = Math.min(0.9, target - snapshot.thresholds.warning * 2, ...values);
  const high = Math.max(1.1, target + snapshot.thresholds.warning * 2, ...values);
  const span = Math.max(0.02, high - low);

  const x = (index: number) =>
    PAD_X + (index / Math.max(1, history.length - 1)) * (WIDTH - PAD_X * 2);
  const y = (value: number) =>
    PAD_TOP + (1 - (value - low) / span) * (HEIGHT - PAD_TOP - PAD_BOTTOM);

  const points = history.map((point, index) => [x(index), y(point.total)] as const);
  const line = points
    .map(([px, py], index) => `${index === 0 ? "M" : "L"}${px.toFixed(2)},${py.toFixed(2)}`)
    .join(" ");
  const area =
    points.length > 1
      ? `${line} L${points[points.length - 1][0].toFixed(2)},${HEIGHT - PAD_BOTTOM} L${points[0][0].toFixed(2)},${HEIGHT - PAD_BOTTOM} Z`
      : "";
  const targetY = y(target);
  const bandTop = y(target + snapshot.thresholds.warning);
  const bandBottom = y(target - snapshot.thresholds.warning);
  const last = history[history.length - 1];

  return (
    <section className="panel p-4">
      <SectionHeading
        index="04"
        title="Session coherence"
        description="Samples collected in this browser tab. Not a historical price feed."
        right={
          <Pill tone={current === null ? "neutral" : "good"}>
            {history.length} {history.length === 1 ? "sample" : "samples"}
          </Pill>
        }
      />

      <div className="mt-3 flex items-baseline justify-between gap-2">
        <div>
          <p className="eyebrow">Aggregate now</p>
          <p className="num mt-1 text-[22px] leading-none text-fg">
            {pct(current)}
          </p>
        </div>
        <div className="text-right">
          <p className="eyebrow">Deviation</p>
          <p
            className={`num mt-1 text-[13px] ${
              Math.abs(snapshot.deviation ?? 0) >= snapshot.thresholds.execution
                ? "text-rose"
                : Math.abs(snapshot.deviation ?? 0) >= snapshot.thresholds.warning
                  ? "text-amber"
                  : "text-accent"
            }`}
          >
            {pp(snapshot.deviation)}
          </p>
        </div>
      </div>

      {history.length < 2 ? (
        <div className="mt-4 flex min-h-[132px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-ink/30 px-4 text-center">
          <Activity size={16} className="text-faint" />
          <p className="text-[10.5px] text-muted">
            Waiting for a second sample to draw the session trace.
          </p>
          <p className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
            polls every 20s
          </p>
        </div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="mt-3 w-full"
            role="img"
            aria-label={`Session aggregate ${pct(current)}`}
          >
            <defs>
              <linearGradient id="sumone-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c4ff61" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#c4ff61" stopOpacity="0" />
              </linearGradient>
            </defs>

            <rect
              x={PAD_X}
              y={Math.max(PAD_TOP, bandTop)}
              width={WIDTH - PAD_X * 2}
              height={Math.max(0, bandBottom - bandTop)}
              fill="rgba(196,255,97,0.045)"
            />

            <line
              x1={PAD_X}
              x2={WIDTH - PAD_X}
              y1={targetY}
              y2={targetY}
              stroke="rgba(232,238,242,0.45)"
              strokeWidth="0.9"
              strokeDasharray="3 3"
            />
            <text
              x={WIDTH - PAD_X}
              y={targetY - 4}
              textAnchor="end"
              fill="#83919b"
              fontSize="7"
              fontFamily="var(--font-mono)"
            >
              100
            </text>

            <path d={area} fill="url(#sumone-area)" />
            <path
              d={line}
              fill="none"
              stroke={
                snapshot.status === "incoherent"
                  ? "#ff7d7d"
                  : snapshot.status === "warning"
                    ? "#f2b35d"
                    : "#c4ff61"
              }
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {last && (
              <>
                <circle
                  cx={points[points.length - 1][0]}
                  cy={points[points.length - 1][1]}
                  r="3"
                  fill={
                    snapshot.status === "incoherent"
                      ? "#ff7d7d"
                      : snapshot.status === "warning"
                        ? "#f2b35d"
                        : "#c4ff61"
                  }
                />
                <text
                  x={Math.min(WIDTH - PAD_X, points[points.length - 1][0])}
                  y={Math.max(PAD_TOP + 6, points[points.length - 1][1] - 8)}
                  textAnchor="end"
                  fill="#e8eef2"
                  fontSize="8"
                  fontFamily="var(--font-mono)"
                >
                  {(last.total * 100).toFixed(2)}
                </text>
              </>
            )}
          </svg>

          <div className="mt-1 flex items-center justify-between font-mono text-[8px] uppercase tracking-[0.1em] text-faint">
            <span>{history.length > 0 ? `${history.length} samples` : "—"}</span>
            <span>target {pct(snapshot.thresholds.target, 0)}</span>
          </div>
        </>
      )}

      <div className="mt-3 flex items-start gap-2 border-t border-line/70 pt-3 text-[9.5px] leading-relaxed text-faint">
        <Info size={11} className="mt-[1px] shrink-0" />
        <span>
          The shaded band is the ±
          {(snapshot.thresholds.warning * 100).toFixed(2)} pp coherence
          tolerance. A trace is not proof of persistence; re-read the group
          before acting.
        </span>
      </div>
    </section>
  );
}
