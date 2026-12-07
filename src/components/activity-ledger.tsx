"use client";

import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FlaskConical,
  Gauge,
  RefreshCw,
  ScanLine,
  Trash2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { ActivityEvent, ActivityKind } from "@/lib/pmamm/types";
import { clockTime, pct, solscanTx } from "@/lib/format";
import { EmptyState, Pill, SectionHeading } from "./ui";

const ICONS: Record<ActivityKind, LucideIcon> = {
  scan: ScanLine,
  drift: Activity,
  quote: RefreshCw,
  swap: ArrowLeftRight,
  confirm: CheckCircle2,
  coherence: Gauge,
  warning: AlertTriangle,
  error: XCircle,
  stress: FlaskConical,
};

const TONE_TEXT: Record<ActivityEvent["tone"], string> = {
  good: "text-accent",
  warn: "text-amber",
  bad: "text-rose",
  neutral: "text-muted",
};

const TONE_DOT: Record<ActivityEvent["tone"], string> = {
  good: "bg-accent",
  warn: "bg-amber",
  bad: "bg-rose",
  neutral: "bg-faint",
};

export function ActivityLedger({
  events,
  onClear,
  cluster,
}: {
  events: ActivityEvent[];
  onClear: () => void;
  cluster: string;
}) {
  return (
    <section id="activity" className="panel rise p-5 md:p-6">
      <SectionHeading
        index="06"
        title="Activity ledger"
        description="Real quotes, signatures, confirmations and re-measurements from this session. Stored in sessionStorage only."
        right={
          <div className="flex items-center gap-2">
            <Pill tone={events.length > 0 ? "neutral" : "neutral"}>
              {events.length} {events.length === 1 ? "event" : "events"}
            </Pill>
            {events.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Clear the session activity ledger?")) {
                    onClear();
                  }
                }}
                className="inline-flex h-6 items-center gap-1 rounded border border-line px-2 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint transition hover:border-rose/40 hover:text-rose"
              >
                <Trash2 size={10} />
                clear
              </button>
            )}
          </div>
        }
      />

      {events.length === 0 ? (
        <EmptyState
          icon={<Activity size={17} />}
          title="No session events yet"
          description="The ledger fills when the monitor scans the group, when a quote is generated, and when a swap is signed and confirmed. It never invents a signature."
        />
      ) : (
        <ol className="mt-4 max-h-[430px] space-y-0 overflow-y-auto pr-1 scroll-area">
          {events.map((event, index) => {
            const Icon = ICONS[event.kind] ?? Activity;
            return (
              <li
                key={event.id}
                className="relative flex gap-3 border-b border-line/50 py-3 last:border-b-0"
              >
                <div className="relative flex w-7 shrink-0 justify-center">
                  {index < events.length - 1 && (
                    <span className="absolute bottom-0 left-1/2 top-7 w-px -translate-x-1/2 bg-line" />
                  )}
                  <span
                    className={`relative z-10 mt-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-line2 bg-panel2 ${TONE_TEXT[event.tone]}`}
                  >
                    <Icon size={11} />
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="text-[11.5px] font-medium text-fg">
                      {event.title}
                    </p>
                    <span className="font-mono text-[8.5px] tabular text-faint">
                      {clockTime(event.at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted">
                    {event.detail}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[8px] uppercase tracking-[0.1em] text-faint">
                      <span className={`h-1 w-1 rounded-full ${TONE_DOT[event.tone]}`} />
                      {event.kind}
                    </span>
                    {event.before !== undefined && event.after !== undefined && (
                      <span className="font-mono text-[8.5px] text-faint">
                        Σ {pct(event.before)} → {pct(event.after)}
                      </span>
                    )}
                    {event.signature && (
                      <a
                        href={solscanTx(event.signature, cluster)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[8.5px] text-accent/85 transition hover:text-accent"
                      >
                        {event.signature.slice(0, 8)}…{event.signature.slice(-8)}
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-3 border-t border-line/70 pt-3 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint">
        No fabricated history · every signature links to Solscan {cluster}
      </p>
    </section>
  );
}
