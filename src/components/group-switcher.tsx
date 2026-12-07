"use client";

import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronsUpDown,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { GroupDirectoryResponse, GroupSummary } from "@/lib/pmamm/types";
import { compactAddress, duration } from "@/lib/format";
import { Pill } from "./ui";

function groupStatusTone(status: GroupSummary["status"]) {
  if (status === "active") return "good" as const;
  if (status === "expired" || status === "incomplete") return "warn" as const;
  return "cyan" as const;
}

export function GroupSwitcherButton({
  activeName,
  activeGroupPda,
  directory,
  onOpen,
  compact = false,
}: {
  activeName: string | null;
  activeGroupPda: string | null;
  directory: GroupDirectoryResponse | null;
  onOpen: () => void;
  compact?: boolean;
}) {
  const activeCount = useMemo(
    () =>
      directory?.groups.filter((group) => group.status === "active").length ??
      null,
    [directory],
  );

  if (compact) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="btn"
        aria-label="Switch PREDICT market group"
      >
        <Layers size={13} />
        <span>Markets</span>
        {activeCount !== null && (
          <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[9px] text-accent">
            {activeCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      className="panel-flat flex w-full items-center justify-between gap-2.5 p-2.5 text-left transition hover:border-line2 hover:bg-panel2"
      aria-label="Switch PREDICT market group"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <Layers size={11} className="shrink-0 text-accent" />
          <span className="font-mono text-[8.5px] uppercase tracking-[0.14em] text-faint">
            Market group
          </span>
          {activeCount !== null && (
            <span className="rounded bg-panel3 px-1.5 py-[1px] font-mono text-[8px] text-muted">
              {activeCount} live
            </span>
          )}
        </div>
        <p className="mt-1 truncate text-[11.5px] font-medium text-fg">
          {activeName ||
            (activeGroupPda
              ? compactAddress(activeGroupPda, 6, 6)
              : "Select a PREDICT group")}
        </p>
      </div>
      <ChevronsUpDown size={13} className="shrink-0 text-faint" />
    </button>
  );
}

export function GroupSwitcherModal({
  open,
  onClose,
  directory,
  loading,
  error,
  activeGroupPda,
  onSelect,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  directory: GroupDirectoryResponse | null;
  loading: boolean;
  error: string | null;
  activeGroupPda: string | null;
  onSelect: (groupPda: string | null) => void;
  onRefresh: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"active" | "all">("active");
  const [customPda, setCustomPda] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCustomError(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  const groups = useMemo(() => directory?.groups ?? [], [directory]);
  const activeTotal = useMemo(
    () => groups.filter((group) => group.status === "active").length,
    [groups],
  );

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter((group) => {
      if (filter === "active" && group.status !== "active") return false;
      if (!q) return true;
      return (
        group.name.toLowerCase().includes(q) ||
        group.groupPda.toLowerCase().includes(q) ||
        group.groupId.toLowerCase().includes(q)
      );
    });
  }, [filter, groups, query]);

  if (!open) return null;

  function submitCustom(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = customPda.trim();
    if (!trimmed) {
      setCustomError("Paste a PREDICT GroupMarket PDA address.");
      return;
    }
    try {
      const normalized = new PublicKey(trimmed).toBase58();
      setCustomError(null);
      onSelect(normalized);
      setCustomPda("");
      onClose();
    } catch {
      setCustomError("That is not a valid Solana public key.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-[#030608]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sumone-group-switcher-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-line2 bg-[#080d10] shadow-[0_28px_80px_rgba(0,0,0,0.75)]">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2
              id="sumone-group-switcher-title"
              className="text-[16px] font-semibold tracking-[-0.02em] text-fg"
            >
              Switch PREDICT market group
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              Browse all categorical GroupMarket accounts discovered on Solana
              devnet, or load any group by its PDA.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-panel2 text-muted transition hover:border-line2 hover:text-fg"
              aria-label="Refresh PREDICT groups"
              title="Refresh PREDICT groups"
            >
              <RefreshCw size={13} className={loading ? "spin" : ""} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-panel2 text-muted transition hover:border-line2 hover:text-fg"
              aria-label="Close market switcher"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="space-y-3 border-b border-line px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                size={13}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
              />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by question, group # or PDA…"
                className="h-9 w-full rounded-lg border border-line2 bg-panel3 pl-8 pr-3 text-[12px] text-fg outline-none transition focus:border-accent/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-ink/50 p-1">
              <button
                type="button"
                onClick={() => setFilter("active")}
                className={`h-7 rounded-md px-2.5 text-[10.5px] font-medium transition ${
                  filter === "active"
                    ? "bg-panel3 text-fg"
                    : "text-muted hover:text-fg"
                }`}
              >
                Active ({activeTotal})
              </button>
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`h-7 rounded-md px-2.5 text-[10.5px] font-medium transition ${
                  filter === "all"
                    ? "bg-panel3 text-fg"
                    : "text-muted hover:text-fg"
                }`}
              >
                All ({groups.length})
              </button>
            </div>
          </div>

          <form onSubmit={submitCustom} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={customPda}
              onChange={(event) => {
                setCustomPda(event.target.value);
                setCustomError(null);
              }}
              placeholder="Or paste any PREDICT GroupMarket PDA…"
              className="h-9 min-w-[220px] flex-1 rounded-lg border border-line2 bg-panel3 px-3 font-mono text-[11px] text-fg outline-none transition focus:border-accent/60"
            />
            <button type="submit" className="btn btn-sm h-9 px-3">
              Load PDA
              <ArrowRight size={11} />
            </button>
          </form>
          {customError && (
            <p className="text-[10.5px] text-rose">{customError}</p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 scroll-area">
          {error && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose/25 bg-rose/[0.06] p-3">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-rose" />
              <p className="text-[11px] leading-relaxed text-rose/90">
                {error}
              </p>
            </div>
          )}

          {loading && groups.length === 0 ? (
            <div className="flex min-h-[180px] items-center justify-center gap-2 text-[12px] text-muted">
              <Loader2 size={15} className="spin text-accent" />
              Scanning PREDICT GroupMarket accounts on devnet…
            </div>
          ) : visibleGroups.length === 0 ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 text-center">
              <p className="text-[12.5px] font-medium text-fg">
                No matching PREDICT groups
              </p>
              <p className="max-w-[44ch] text-[11px] text-muted">
                {filter === "active" && groups.length > 0
                  ? "No active groups match your filter. Switch to All to inspect expired or resolved groups, or paste a Group PDA above."
                  : "Try clearing the search query or paste a GroupMarket PDA above."}
              </p>
              {filter === "active" && groups.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter("all")}
                  className="btn btn-sm mt-1"
                >
                  Show all ({groups.length})
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleGroups.map((group) => {
                const selected = group.groupPda === activeGroupPda;
                return (
                  <button
                    key={group.groupPda}
                    type="button"
                    onClick={() => {
                      onSelect(group.isDefault ? null : group.groupPda);
                      onClose();
                    }}
                    className={`flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition ${
                      selected
                        ? "border-accent/45 bg-accent/[0.06]"
                        : "border-line bg-panel2/40 hover:border-line2 hover:bg-panel2"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-fg">
                          {group.name}
                        </span>
                        {group.isDefault && <Pill tone="neutral">default</Pill>}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[9px] uppercase tracking-[0.08em] text-faint">
                        <span>
                          {group.status === "incomplete"
                            ? `${group.readableLegCount ?? group.attachedLegCount}/${group.legCount} legs`
                            : `${group.legCount} legs`}
                        </span>
                        <span>·</span>
                        <span>#{group.groupId}</span>
                        <span>·</span>
                        <span>{compactAddress(group.groupPda, 6, 6)}</span>
                        {group.status === "active" && (
                          <>
                            <span>·</span>
                            <span>closes {duration(group.secondsLeft)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Pill tone={groupStatusTone(group.status)}>
                        {group.status}
                      </Pill>
                      {selected && (
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 text-accent">
                          <Check size={12} />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 font-mono text-[9px] uppercase tracking-[0.1em] text-faint">
          <span>
            {directory
              ? `${directory.groups.length} groups discovered in ${directory.readMs} ms`
              : "Live devnet discovery via OrbitFlare"}
          </span>
          {directory?.defaultGroupPda &&
            activeGroupPda &&
            activeGroupPda !== directory.defaultGroupPda && (
              <button
                type="button"
                onClick={() => {
                  onSelect(null);
                  onClose();
                }}
                className="text-accent transition hover:underline"
              >
                Reset to default group
              </button>
            )}
        </div>
      </div>
    </div>
  );
}
