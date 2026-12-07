"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleDot,
  ExternalLink,
  Gauge,
  Info,
  Loader2,
  Lock,
  Radio,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { PublicRuntimeConfig } from "@/lib/config";
import { useGroupDirectory } from "@/lib/client/use-group-directory";
import { useGroupFeed } from "@/lib/client/use-group-feed";
import { useActivity } from "@/lib/client/use-activity";
import { useExecutionWallet } from "@/lib/wallet/use-execution-wallet";
import type {
  ActivityEvent,
  GroupDirectoryResponse,
  GroupSnapshot,
  HealthResponse,
  TradeIntent,
} from "@/lib/pmamm/types";
import {
  clockTime,
  compactAddress,
  duration,
  pct,
  pp,
  relativeTime,
  solscanAccount,
  statusLabel,
} from "@/lib/format";
import { BrandLockup, BrandMark } from "./brand";
import { ConnectWalletButton } from "./connect-wallet";
import {
  GroupSwitcherButton,
  GroupSwitcherModal,
} from "./group-switcher";
import { Sidebar } from "./sidebar";
import { WalletCard } from "./wallet-card";
import { CoherencePanel } from "./coherence-panel";
import { KeeperPanel } from "./keeper-panel";
import { TradePreview } from "./trade-preview";
import { MarketMonitor } from "./market-monitor";
import { ActivityLedger } from "./activity-ledger";
import { SessionChart } from "./session-chart";
import { CopyButton, Pill, Skeleton } from "./ui";

function providerLabel(health: HealthResponse | null): string {
  if (!health) return "checking RPC";
  if (health.rpc.provider === "orbitflare") return "OrbitFlare";
  if (health.rpc.provider === "public-devnet") return "Public devnet";
  return "Custom RPC";
}

function useHealthFeed() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await fetch(`/api/health?t=${Date.now()}`, {
          cache: "no-store",
        });
        const body = (await res.json()) as HealthResponse;
        if (!cancelled) {
          setHealth(body);
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void check();
    const interval = window.setInterval(check, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  return { health, failed };
}

function MobileHeader({
  cluster,
  onRefresh,
  refreshing,
  directory,
  activeName,
  activeGroupPda,
  onOpenSwitcher,
}: {
  cluster: string;
  onRefresh: () => void;
  refreshing: boolean;
  directory: GroupDirectoryResponse | null;
  activeName: string | null;
  activeGroupPda: string | null;
  onOpenSwitcher: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 lg:hidden">
      <BrandLockup compact />
      <div className="flex items-center gap-2">
        <Pill tone="cyan">{cluster}</Pill>
        <GroupSwitcherButton
          compact
          activeName={activeName}
          activeGroupPda={activeGroupPda}
          directory={directory}
          onOpen={onOpenSwitcher}
        />
        <ConnectWalletButton compact />
        <button
          type="button"
          onClick={onRefresh}
          className="btn btn-sm"
          aria-label="Refresh group snapshot"
        >
          <RefreshCw size={12} className={refreshing ? "spin" : ""} />
        </button>
      </div>
    </div>
  );
}

function Hero({
  snapshot,
  health,
  onRefresh,
  refreshing,
  directory,
  onOpenSwitcher,
}: {
  snapshot: GroupSnapshot;
  health: HealthResponse | null;
  onRefresh: () => void;
  refreshing: boolean;
  directory: GroupDirectoryResponse | null;
  onOpenSwitcher: () => void;
}) {
  const address = snapshot.groupPda;
  const remaining = snapshot.secondsLeft;

  return (
    <header className="mt-5 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone={snapshot.stale ? "warn" : "cyan"}>
            <span className={`status-dot ${snapshot.stale ? "" : "status-live"}`} />
            {snapshot.stale ? "stale read" : "live read"}
          </Pill>
          <Pill tone="neutral">PREDICT · pm-AMM</Pill>
          <Pill tone={snapshot.status === "incoherent" ? "bad" : "neutral"}>
            {snapshot.legCount} legs
          </Pill>
          {snapshot.cacheHit && <Pill tone="neutral">cached 4s</Pill>}
        </div>

        <h1 className="text-balance mt-3 max-w-[34ch] text-[26px] font-semibold leading-[1.08] tracking-[-0.045em] text-fg sm:text-[30px]">
          {snapshot.name}
        </h1>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <CircleDot size={9} className="text-accent" />
            group #{snapshot.groupId}
          </span>
          <span className="text-line2">/</span>
          <a
            href={solscanAccount(address, snapshot.network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition hover:text-muted"
          >
            {compactAddress(address, 6, 6)}
            <ExternalLink size={9} />
          </a>
          <span className="text-line2">/</span>
          <span>closes {duration(remaining)}</span>
          <span className="text-line2">/</span>
          <span>{providerLabel(health)}</span>
        </div>
      </div>

      <div className="hidden items-center gap-2 sm:flex">
        <div className="hidden text-right sm:block">
          <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
            {snapshot.stale ? "last good read" : "last read"}
          </p>
          <p className="num mt-1 text-[11px] text-muted">
            {clockTime(snapshot.fetchedAt)} · {snapshot.readMs}ms
          </p>
        </div>
        <GroupSwitcherButton
          compact
          activeName={snapshot.name}
          activeGroupPda={snapshot.groupPda}
          directory={directory}
          onOpen={onOpenSwitcher}
        />
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="btn"
        >
          <RefreshCw size={13} className={refreshing ? "spin" : ""} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>
    </header>
  );
}

function StaleBanner({
  snapshot,
  onRetry,
  refreshing,
}: {
  snapshot: GroupSnapshot;
  onRetry: () => void;
  refreshing: boolean;
}) {
  if (!snapshot.stale) return null;
  return (
    <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber/30 bg-amber/[0.055] px-4 py-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber" />
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold text-amber">
            Stale snapshot — the latest RPC read failed
          </p>
          <p className="mt-1 max-w-[90ch] text-[10.5px] leading-relaxed text-amber/85">
            Showing the last successful read from{" "}
            <span className="mono">{clockTime(snapshot.staleSince ?? snapshot.fetchedAt)}</span>
            . The aggregate and keeper estimate above are not live. Every quote
            is rebuilt from fresh browser accounts before signing.
            {snapshot.staleReason ? (
              <span className="mt-1 block font-mono text-[9px] text-amber/60">
                {snapshot.staleReason}
              </span>
            ) : null}
          </p>
        </div>
      </div>
      <button
        type="button"
        className="btn btn-sm shrink-0"
        onClick={onRetry}
        disabled={refreshing}
      >
        <RefreshCw size={11} className={refreshing ? "spin" : ""} />
        Re-scan
      </button>
    </div>
  );
}

function FlowStrip() {
  const steps = [
    {
      icon: Radio,
      label: "Read",
      title: "Batch-read every leg",
      copy: "One RPC call returns all attached markets. Reserves are rescaled to now with the official L_eff curve.",
    },
    {
      icon: Gauge,
      label: "Detect",
      title: "Sum YES, compare to 100%",
      copy: "A categorical market must exhaust its outcomes. The deviation is the coherence signal, not a price opinion.",
    },
    {
      icon: ShieldCheck,
      label: "Correct",
      title: "Quote, approve, verify",
      copy: "The keeper simulates exact pm-AMM output. A human approves a bounded swap, then the group is re-read.",
    },
  ];

  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-3">
      {steps.map((step, index) => {
        const Icon = step.icon;
        return (
          <div
            key={step.title}
            className="panel-flat flex items-start gap-3 px-3.5 py-3"
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line2 bg-panel3 text-accent/85">
              <Icon size={13} />
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[8px] uppercase tracking-[0.14em] text-faint">
                0{index + 1} · {step.label}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-fg">
                {step.title}
              </p>
              <p className="mt-0.5 text-[9.5px] leading-relaxed text-muted">
                {step.copy}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SetupState({
  error,
  loading,
  onRetry,
  directory,
  onOpenSwitcher,
}: {
  error: string | null;
  loading: boolean;
  onRetry: () => void;
  directory: GroupDirectoryResponse | null;
  onOpenSwitcher: () => void;
}) {
  return (
    <div className="panel mt-5 p-6 md:p-8">
      <div className="mx-auto max-w-[620px] text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber/25 bg-amber/[0.06] text-amber">
          {loading ? (
            <Loader2 size={19} className="spin" />
          ) : (
            <TriangleAlert size={19} />
          )}
        </span>
        <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.035em] text-fg">
          {loading ? "Reading the group…" : "The live group could not be read"}
        </h1>
        <p className="mx-auto mt-2 max-w-[54ch] text-[12px] leading-relaxed text-muted">
          {loading
            ? "SumOne is fetching the configured GroupMarket and every attached leg from Solana devnet."
            : "The dashboard renders nothing rather than a fabricated probability. Fix the read path below, then retry."}
        </p>

        {error && (
          <div className="mt-5 rounded-xl border border-rose/20 bg-rose/[0.045] p-4 text-left">
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-rose" />
              <p className="text-[11px] leading-relaxed text-rose/90">{error}</p>
            </div>
          </div>
        )}

        <div className="mt-5 rounded-xl border border-line bg-ink/35 p-4 text-left">
          <p className="eyebrow">One-time setup</p>
          <ol className="mt-2 space-y-2 text-[11px] leading-relaxed text-muted">
            <li className="flex gap-2">
              <span className="font-mono text-[9px] text-faint">01</span>
              <span>
                Get devnet SOL + mUSDC from the PREDICT faucet. The browser
                burner claims automatically on first load.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="font-mono text-[9px] text-faint">02</span>
              <span>
                Run <code className="mono text-fg">npm run group:create</code>{" "}
                to create a real multi-outcome group, or set{" "}
                <code className="mono text-fg">PM_AMM_GROUP_PDA</code> to an
                existing public group.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="font-mono text-[9px] text-faint">03</span>
              <span>
                Restart the server and retry.{" "}
                <code className="mono text-fg">ORBITFLARE_RPC_URL</code> stays
                server-side; the browser uses the public devnet RPC.
              </span>
            </li>
          </ol>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={onRetry} className="btn btn-primary">
            <RefreshCw size={13} />
            Retry read
          </button>
          <GroupSwitcherButton
            compact
            activeName={null}
            activeGroupPda={null}
            directory={directory}
            onOpen={onOpenSwitcher}
          />
          <a
            href="https://pm-amm-devnet.vercel.app"
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            PREDICT devnet app
            <ExternalLink size={11} />
          </a>
        </div>

        <p className="mt-4 font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
          No mock probabilities · no placeholder signatures
        </p>
      </div>
    </div>
  );
}

function LoadingPanels() {
  return (
    <div className="mt-5 space-y-4">
      <div className="panel space-y-4 p-5">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          <Skeleton className="mx-auto h-[220px] w-[260px] rounded-full" />
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
      </div>
      <div className="panel p-5">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="mt-4 h-24 w-full" />
      </div>
    </div>
  );
}

function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose/25 bg-rose/[0.045] px-4 py-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-rose" />
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold text-fg">
            Latest poll failed — showing the last confirmed read
          </p>
          <p className="mt-0.5 break-words text-[10.5px] leading-relaxed text-rose/85">
            {message}
          </p>
        </div>
      </div>
      <button type="button" onClick={onRetry} className="btn btn-sm">
        <RefreshCw size={11} />
        Retry
      </button>
    </div>
  );
}

function InvariantCard({ snapshot }: { snapshot: GroupSnapshot }) {
  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">The invariant</p>
        <Pill tone="neutral">categorical</Pill>
      </div>
      <p className="mono mt-3 rounded-lg border border-line bg-ink/45 px-3 py-2 text-center text-[12px] text-fg">
        Σ P(YESᵢ) = 1
      </p>
      <p className="mt-3 text-[10.5px] leading-relaxed text-muted">
        The legs of one group are mutually exclusive and exhaustive. Exactly one
        must win, so their YES prices must sum to 100%. The same test is invalid
        for unrelated standalone markets.
      </p>
      <div className="mt-3 space-y-2 border-t border-line/70 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-faint">Target</span>
          <span className="num text-[10.5px] text-fg">100.00%</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-faint">Current</span>
          <span className="num text-[10.5px] text-fg">
            {pct(snapshot.aggregateProbability)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-faint">Deviation</span>
          <span
            className={`num text-[10.5px] ${
              snapshot.status === "incoherent"
                ? "text-rose"
                : snapshot.status === "warning"
                  ? "text-amber"
                  : "text-accent"
            }`}
          >
            {pp(snapshot.deviation)}
          </span>
        </div>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-[9px] leading-relaxed text-faint">
        <Info size={10} className="mt-[1px] shrink-0" />
        A trade that closes deviation can still lose money if the chosen outcome
        loses at resolution. This is not risk-free arbitrage.
      </p>
    </section>
  );
}

function AddressCard({ snapshot }: { snapshot: GroupSnapshot }) {
  const rows = [
    { label: "Group", value: snapshot.groupPda },
    { label: "Program", value: snapshot.programId },
    { label: "Collateral", value: snapshot.collateralMint },
    { label: "Authority", value: snapshot.authority },
  ];
  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">On-chain references</p>
        <Pill tone="neutral">{snapshot.network}</Pill>
      </div>
      <div className="mt-2 divide-y divide-line/60">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 py-2"
          >
            <div className="min-w-0">
              <p className="font-mono text-[8px] uppercase tracking-[0.12em] text-faint">
                {row.label}
              </p>
              <a
                href={solscanAccount(row.value, snapshot.network)}
                target="_blank"
                rel="noreferrer"
                className="mt-0.5 flex items-center gap-1 font-mono text-[9.5px] text-muted transition hover:text-fg"
              >
                {compactAddress(row.value, 7, 6)}
                <ExternalLink size={8} />
              </a>
            </div>
            <CopyButton value={row.value} label={`Copy ${row.label}`} />
          </div>
        ))}
      </div>
    </section>
  );
}

const SELECTED_GROUP_KEY = "sumone-selected-group";

export function Dashboard({
  publicConfig,
}: {
  publicConfig: PublicRuntimeConfig;
}) {
  const [selectedGroupPda, setSelectedGroupPda] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  useEffect(() => {
    try {
      const urlGroup = new URLSearchParams(window.location.search)
        .get("group")
        ?.trim();
      const savedGroup = window.localStorage.getItem(SELECTED_GROUP_KEY)?.trim();
      const initial = urlGroup || savedGroup || null;
      if (initial) setSelectedGroupPda(initial);
    } catch {
      // Non-fatal if storage/search params are unavailable.
    }
  }, []);

  const feed = useGroupFeed(selectedGroupPda);
  const {
    directory,
    loading: directoryLoading,
    error: directoryError,
    refresh: refreshDirectory,
  } = useGroupDirectory();
  const wallet = useExecutionWallet({ rpc: publicConfig.rpcUrl });
  const { events, log, clear } = useActivity();
  const { health, failed: healthFailed } = useHealthFeed();
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lastSnapshotRef = useRef<{
    groupPda: string;
    status: GroupSnapshot["status"];
    aggregate: number | null;
  } | null>(null);

  const selectGroup = useCallback((nextPda: string | null) => {
    setSelectedGroupPda(nextPda);
    setIntent(null);
    try {
      const url = new URL(window.location.href);
      if (nextPda) {
        url.searchParams.set("group", nextPda);
        window.localStorage.setItem(SELECTED_GROUP_KEY, nextPda);
      } else {
        url.searchParams.delete("group");
        window.localStorage.removeItem(SELECTED_GROUP_KEY);
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Non-fatal.
    }
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const snapshot = feed.snapshot;
    if (!snapshot) return;

    const prev = lastSnapshotRef.current;
    const baseId = `${snapshot.groupPda}-${snapshot.fetchedAt}`;

    if (!prev || prev.groupPda !== snapshot.groupPda) {
      log({
        id: `scan-${baseId}`,
        at: Date.now(),
        kind: "scan",
        title: "Group synchronized",
        detail: `Read ${snapshot.outcomes.length}/${snapshot.legCount} legs in ${
          snapshot.readMs
        } ms via ${providerLabel(health)} · Σ YES ${pct(
          snapshot.aggregateProbability,
        )} · ${statusLabel(snapshot.status)}`,
        tone:
          snapshot.status === "incoherent"
            ? "bad"
            : snapshot.status === "warning"
              ? "warn"
              : "neutral",
        before: undefined,
        after: snapshot.aggregateProbability ?? undefined,
      });
    } else {
      if (prev.status !== snapshot.status) {
        log({
          id: `status-${baseId}`,
          at: Date.now(),
          kind:
            snapshot.status === "incoherent" ? "warning" : "coherence",
          title: `Coherence → ${statusLabel(snapshot.status)}`,
          detail: `Status changed from ${statusLabel(
            prev.status,
          )} to ${statusLabel(snapshot.status)}. Σ YES ${pct(
            snapshot.aggregateProbability,
          )}, deviation ${pp(snapshot.deviation)}.`,
          tone:
            snapshot.status === "incoherent"
              ? "bad"
              : snapshot.status === "warning"
                ? "warn"
                : "good",
          before: prev.aggregate ?? undefined,
          after: snapshot.aggregateProbability ?? undefined,
        });
      }

      if (
        prev.aggregate !== null &&
        snapshot.aggregateProbability !== null &&
        Math.abs(snapshot.aggregateProbability - prev.aggregate) >= 0.0025
      ) {
        const delta = snapshot.aggregateProbability - prev.aggregate;
        log({
          id: `drift-${baseId}`,
          at: Date.now(),
          kind: "drift",
          title: `${Math.abs(delta * 100).toFixed(2)} pp ${
            delta > 0 ? "upward" : "downward"
          } drift observed`,
          detail: `The aggregate moved from ${pct(
            prev.aggregate,
          )} to ${pct(snapshot.aggregateProbability)}. Deviation is now ${pp(
            snapshot.deviation,
          )}. Re-read before trading.`,
          tone: snapshot.status === "incoherent" ? "warn" : "neutral",
          before: prev.aggregate,
          after: snapshot.aggregateProbability,
        });
      }
    }

    lastSnapshotRef.current = {
      groupPda: snapshot.groupPda,
      status: snapshot.status,
      aggregate: snapshot.aggregateProbability,
    };
  }, [feed.snapshot, log, health]);

  const stage = (next: TradeIntent) => {
    setIntent(next);
    window.setTimeout(() => {
      document
        .getElementById("execution")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
  };

  const snapshot = feed.snapshot;
  const logEvent = (event: ActivityEvent) => log(event);

  return (
    <div className="min-h-screen lg:flex">
      <Sidebar
        snapshot={snapshot}
        health={health}
        wallet={wallet}
        publicConfig={publicConfig}
        directory={directory}
        selectedGroupPda={selectedGroupPda}
        onOpenSwitcher={() => setSwitcherOpen(true)}
      />

      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1400px] px-4 pb-12 pt-4 sm:px-6 lg:px-8">
          <MobileHeader
            cluster={publicConfig.cluster}
            onRefresh={() => void feed.refresh({ fresh: true })}
            refreshing={feed.refreshing}
            directory={directory}
            activeName={snapshot?.name ?? null}
            activeGroupPda={snapshot?.groupPda ?? selectedGroupPda}
            onOpenSwitcher={() => setSwitcherOpen(true)}
          />

          {!snapshot && (
            <>
              {feed.loading ? (
                <>
                  <div className="mt-6 flex items-center gap-2">
                    <Skeleton className="h-5 w-28 rounded-full" />
                    <Skeleton className="h-5 w-24 rounded-full" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                  <Skeleton className="mt-4 h-9 w-2/3 max-w-[520px]" />
                  <LoadingPanels />
                </>
              ) : (
                <>
                  <SetupState
                    error={feed.error}
                    loading={false}
                    onRetry={() => void feed.refresh({ fresh: true })}
                    directory={directory}
                    onOpenSwitcher={() => setSwitcherOpen(true)}
                  />
                  <div className="mt-4 lg:hidden">
                    <WalletCard wallet={wallet} cluster={publicConfig.cluster} />
                  </div>
                </>
              )}
            </>
          )}

          {snapshot && (
            <>
              <Hero
                snapshot={snapshot}
                health={health}
                onRefresh={() => void feed.refresh({ fresh: true })}
                refreshing={feed.refreshing}
                directory={directory}
                onOpenSwitcher={() => setSwitcherOpen(true)}
              />

              <StaleBanner
                snapshot={snapshot}
                onRetry={() => void feed.refresh({ fresh: true })}
                refreshing={feed.refreshing}
              />

              <FlowStrip />

              <div className="mt-4 lg:hidden">
                <WalletCard wallet={wallet} cluster={snapshot.network} />
              </div>

              {feed.error && (
                <ErrorBanner
                  message={feed.error}
                  onRetry={() => void feed.refresh({ fresh: true })}
                />
              )}

              <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_316px]">
                <div className="min-w-0 space-y-4">
                  <CoherencePanel snapshot={snapshot} />
                  <KeeperPanel
                    snapshot={snapshot}
                    intent={intent}
                    onStage={stage}
                  />
                  <TradePreview
                    snapshot={snapshot}
                    wallet={wallet}
                    intent={intent}
                    onIntent={setIntent}
                    refreshGroup={() =>
                      feed.refresh({ fresh: true, silent: true })
                    }
                    log={logEvent}
                    now={now}
                  />
                  <div className="xl:hidden">
                    <SessionChart history={feed.history} snapshot={snapshot} />
                  </div>
                  <MarketMonitor
                    snapshot={snapshot}
                    onStage={stage}
                    now={now}
                    cluster={snapshot.network}
                  />
                  <ActivityLedger
                    events={events}
                    onClear={clear}
                    cluster={snapshot.network}
                  />
                </div>

                <aside className="min-w-0 space-y-4">
                  <div className="hidden xl:block">
                    <SessionChart history={feed.history} snapshot={snapshot} />
                  </div>
                  <InvariantCard snapshot={snapshot} />
                  <AddressCard snapshot={snapshot} />
                  <div className="panel-flat p-4">
                    <p className="eyebrow">Read path</p>
                    <div className="mt-2 space-y-2 text-[10px] text-muted">
                      <div className="flex items-center justify-between gap-2">
                        <span>Server reads</span>
                        <span className="mono text-[9.5px] text-fg">
                          {providerLabel(health)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Browser trades</span>
                        <span className="mono text-[9.5px] text-fg">
                          public devnet
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>OrbitFlare key</span>
                        <span
                          className={`mono text-[9.5px] ${
                            health?.orbitflareConfigured
                              ? "text-accent"
                              : "text-amber"
                          }`}
                        >
                          {health?.orbitflareConfigured
                            ? "server-side"
                            : "not configured"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Browser leak check</span>
                        <span className="mono inline-flex items-center gap-1 text-[9.5px] text-accent">
                          <Check size={9} />
                          {health?.clientRpcLeakWarning ? "warning" : "clean"}
                        </span>
                      </div>
                    </div>
                    {healthFailed && (
                      <p className="mt-2 text-[9px] text-amber/80">
                        Health endpoint unreachable; the app still reads the
                        group directly.
                      </p>
                    )}
                  </div>
                </aside>
              </div>

              <footer className="mt-8 border-t border-line/70 pt-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-2.5">
                    <BrandMark size={28} />
                    <div>
                      <p className="text-[11px] font-semibold text-fg">
                        SumOne · probability integrity
                      </p>
                      <p className="mt-0.5 max-w-[72ch] text-[9.5px] leading-relaxed text-faint">
                        Independent dashboard for PREDICT pm-AMM group markets
                        on Solana devnet. Not affiliated with PREDICT. Devnet
                        mUSDC and outcome tokens are test assets with no monetary
                        value. A coherence signal is not a guarantee of profit.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="https://predict-pm-amm.dev"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint transition hover:text-fg"
                    >
                      PREDICT docs <ExternalLink size={9} />
                    </a>
                    <span className="text-line2">/</span>
                    <a
                      href={solscanAccount(snapshot.groupPda, snapshot.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[8.5px] uppercase tracking-[0.1em] text-faint transition hover:text-fg"
                    >
                      Group on Solscan <ExternalLink size={9} />
                    </a>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[8px] uppercase tracking-[0.1em] text-faint/80">
                  <span className="inline-flex items-center gap-1">
                    <Lock size={9} /> server key isolated
                  </span>
                  <span className="text-line2">/</span>
                  <span className="inline-flex items-center gap-1">
                    <ScanLine size={9} /> batched reads
                  </span>
                  <span className="text-line2">/</span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles size={9} /> official quote math
                  </span>
                  <span className="text-line2">/</span>
                  <span className="inline-flex items-center gap-1">
                    <ArrowRight size={9} /> fresh quote before signing
                  </span>
                  <span className="ml-auto inline-flex items-center gap-1">
                    <Radio size={9} />
                    {relativeTime(snapshot.fetchedAt, now)} · {snapshot.readMs}{" "}
                    ms
                  </span>
                </div>
              </footer>
            </>
          )}
        </div>
      </main>

      <GroupSwitcherModal
        open={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        directory={directory}
        loading={directoryLoading}
        error={directoryError}
        activeGroupPda={snapshot?.groupPda ?? selectedGroupPda}
        onSelect={selectGroup}
        onRefresh={() => void refreshDirectory({ fresh: true })}
      />
    </div>
  );
}
