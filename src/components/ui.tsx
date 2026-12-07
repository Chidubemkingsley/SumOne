"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { CoherenceStatus } from "@/lib/pmamm/types";
import { statusLabel } from "@/lib/format";

export type Tone = "good" | "warn" | "bad" | "neutral" | "cyan";

export function statusTone(status: CoherenceStatus): Tone {
  switch (status) {
    case "coherent":
      return "good";
    case "warning":
      return "warn";
    case "incoherent":
      return "bad";
    case "resolved":
      return "cyan";
    default:
      return "neutral";
  }
}

const toneClasses: Record<Tone, string> = {
  good: "border-accent/25 bg-accent/[0.07] text-accent",
  warn: "border-amber/30 bg-amber/[0.07] text-amber",
  bad: "border-rose/30 bg-rose/[0.07] text-rose",
  neutral: "border-line2 bg-panel3/70 text-muted",
  cyan: "border-cyan/25 bg-cyan/[0.06] text-cyan",
};

export function Pill({
  children,
  tone = "neutral",
  className = "",
}: {
  children: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span className={`pill ${toneClasses[tone]} ${className}`}>{children}</span>
  );
}

export function StatusPill({ status }: { status: CoherenceStatus }) {
  const tone = statusTone(status);
  return (
    <Pill tone={tone}>
      <span
        className={`status-dot ${status === "incoherent" ? "status-live" : ""}`}
      />
      {statusLabel(status)}
    </Pill>
  );
}

export function SectionHeading({
  index,
  title,
  description,
  right,
  className = "",
}: {
  index: string;
  title: string;
  description?: string;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-4 ${className}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-[3px] font-mono text-[10px] font-medium tracking-[0.16em] text-faint">
          {index}
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.025em] text-fg">
            {title}
          </h2>
          {description && (
            <p className="mt-1 max-w-[68ch] text-[11.5px] leading-relaxed text-muted">
              {description}
            </p>
          )}
        </div>
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  );
}

export function CopyButton({
  value,
  label = "Copy",
  className = "",
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-faint transition hover:border-line2 hover:bg-panel3 hover:text-fg ${className}`}
      aria-label={copied ? "Copied" : label}
      title={copied ? "Copied" : label}
    >
      {copied ? (
        <Check size={13} className="text-accent" />
      ) : (
        <Copy size={13} />
      )}
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <span
      className={`skeleton block ${className}`}
      aria-hidden="true"
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-[190px] flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      {icon && (
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-line2 bg-panel3 text-muted">
          {icon}
        </div>
      )}
      <div>
        <p className="text-[13px] font-semibold text-fg">{title}</p>
        <p className="mx-auto mt-1 max-w-[48ch] text-[11.5px] leading-relaxed text-muted">
          {description}
        </p>
      </div>
      {action}
    </div>
  );
}

export const toneText: Record<Tone, string> = {
  good: "text-accent",
  warn: "text-amber",
  bad: "text-rose",
  neutral: "text-muted",
  cyan: "text-cyan",
};

export const toneBg: Record<Tone, string> = {
  good: "bg-accent",
  warn: "bg-amber",
  bad: "bg-rose",
  neutral: "bg-faint",
  cyan: "bg-cyan",
};
