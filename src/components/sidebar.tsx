"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  ExternalLink,
  Gauge,
  Layers,
  ScanLine,
  Server,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type { ExecutionWallet } from "@/lib/wallet/use-execution-wallet";
import type {
  GroupDirectoryResponse,
  GroupSnapshot,
  HealthResponse,
} from "@/lib/pmamm/types";
import type { PublicRuntimeConfig } from "@/lib/config";
import {
  compactAddress,
  solscanAccount,
} from "@/lib/format";
import { BrandLockup } from "./brand";
import { ConnectWalletButton } from "./connect-wallet";
import { GroupSwitcherButton } from "./group-switcher";
import { Pill, Skeleton } from "./ui";
import { WalletCard } from "./wallet-card";

const NAV = [
  { href: "#overview", label: "Overview", icon: Gauge },
  { href: "#keeper", label: "Keeper", icon: ShieldCheck },
  { href: "#execution", label: "Execution", icon: ArrowLeftRight },
  { href: "#markets", label: "Markets", icon: Layers },
  { href: "#activity", label: "Activity", icon: Activity },
];

function useActiveSection() {
  const [active, setActive] = useState("overview");

  useEffect(() => {
    const ids = NAV.map((item) => item.href.slice(1));
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) setActive(visible[0].target.id);
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: [0.05, 0.25, 0.5] },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return [active, setActive] as const;
}

function providerLabel(health: HealthResponse | null) {
  if (!health) return "checking";
  if (health.rpc.provider === "orbitflare") return "OrbitFlare";
  if (health.rpc.provider === "public-devnet") return "Public devnet";
  return "Custom RPC";
}

export function Sidebar({
  snapshot,
  health,
  wallet,
  publicConfig,
  directory,
  selectedGroupPda,
  onOpenSwitcher,
}: {
  snapshot: GroupSnapshot | null;
  health: HealthResponse | null;
  wallet: ExecutionWallet;
  publicConfig: PublicRuntimeConfig;
  directory: GroupDirectoryResponse | null;
  selectedGroupPda: string | null;
  onOpenSwitcher: () => void;
}) {
  const [active, setActive] = useActiveSection();
  const cluster = publicConfig.cluster;
  const groupPda = snapshot?.groupPda ?? selectedGroupPda;
  const programId = snapshot?.programId ?? publicConfig.programId;

  return (
    <aside className="sticky top-0 hidden h-screen w-[272px] shrink-0 flex-col border-r border-line/80 bg-ink/60 px-4 py-5 backdrop-blur-xl lg:flex">
      <div className="px-1">
        <BrandLockup />
      </div>

      <div className="mt-4 space-y-2 px-1">
        <ConnectWalletButton />
        <GroupSwitcherButton
          activeName={snapshot?.name ?? null}
          activeGroupPda={groupPda ?? null}
          directory={directory}
          onOpen={onOpenSwitcher}
        />
      </div>

      <div className="mt-6 px-1">
        <p className="eyebrow mb-2">Workspace</p>
        <nav className="space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setActive(item.href.slice(1))}
                className={`nav-link ${active === item.href.slice(1) ? "nav-link-active" : ""}`}
              >
                <Icon size={14} strokeWidth={1.8} />
                {item.label}
              </a>
            );
          })}
        </nav>
      </div>

      <div className="mt-7 px-1">
        <div className="mb-2 flex items-center justify-between">
          <p className="eyebrow">System</p>
          {health?.ok ? (
            <Pill tone="good">
              <span className="status-dot status-live" />
              live
            </Pill>
          ) : (
            <Pill tone={health ? "warn" : "neutral"}>
              <span className="status-dot" />
              {health ? "degraded" : "checking"}
            </Pill>
          )}
        </div>

        <div className="panel-flat space-y-3 p-3">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] text-faint">
              <Server size={11} />
              <span className="font-mono uppercase tracking-[0.12em]">RPC</span>
            </div>
            <p className="mt-1 text-[12px] font-medium text-fg">
              {providerLabel(health)}
            </p>
            <p className="mt-0.5 truncate font-mono text-[9px] text-faint">
              {health?.rpc.host ?? "—"}
            </p>
            {health && !health.orbitflareConfigured && (
              <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-relaxed text-amber/85">
                <TriangleAlert size={10} className="mt-[2px] shrink-0" />
                Fallback active. Add ORBITFLARE_RPC_URL and
                ORBITFLARE_LICENSE_KEY server-side for dedicated reads.
              </p>
            )}
          </div>

          <div className="hairline" />

          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
                Block
              </p>
              <p className="num mt-1 text-[11px] text-fg">
                {health?.blockHeight
                  ? health.blockHeight.toLocaleString("en-US")
                  : health
                    ? "—"
                    : <Skeleton className="h-3 w-14" />}
              </p>
            </div>
            <div>
              <p className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-faint">
                Latency
              </p>
              <p className="num mt-1 text-[11px] text-fg">
                {health?.latencyMs !== null && health?.latencyMs !== undefined
                  ? `${health.latencyMs} ms`
                  : "—"}
              </p>
            </div>
          </div>

          <div className="hairline" />

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-faint">Cluster</span>
              <Pill tone={cluster === "devnet" ? "cyan" : "bad"}>{cluster}</Pill>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-faint">Group</span>
              {groupPda ? (
                <a
                  href={solscanAccount(groupPda, cluster)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[9.5px] text-muted transition hover:text-fg"
                >
                  {compactAddress(groupPda, 4, 4)}
                  <ExternalLink size={9} />
                </a>
              ) : (
                <span className="font-mono text-[9.5px] text-faint">unset</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-faint">Program</span>
              <a
                href={solscanAccount(programId, cluster)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[9.5px] text-muted transition hover:text-fg"
              >
                {compactAddress(programId, 4, 4)}
                <ExternalLink size={9} />
              </a>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 px-1">
        <WalletCard wallet={wallet} cluster={cluster} />
      </div>

      <div className="mt-auto px-1 pt-5">
        <div className="flex items-center gap-2 text-[9.5px] text-faint">
          <ScanLine size={11} />
          <span>
            {snapshot
              ? `${snapshot.readMs} ms read · ${snapshot.outcomes.length}/${snapshot.legCount} legs`
              : "Awaiting first read"}
          </span>
        </div>
        <p className="mt-2 text-[9px] leading-relaxed text-faint">
          Devnet assets only. No real monetary value. PREDICT pm-AMM · Solana.
        </p>
      </div>
    </aside>
  );
}
