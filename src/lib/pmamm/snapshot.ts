import { PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { expectedLegSeedBps } from "@pm-amm/sdk/math";
import type { ServerConfig } from "@/lib/config";
import { getPmAmmStack } from "./client.server";
import {
  buildRecommendation,
  classifyCoherence,
  sumProbabilities,
  type KeeperLeg,
} from "./keeper";
import { fetchMarkets, marketState } from "./pm-amm-helpers";
import { redactRpcSecrets } from "./redact";
import type {
  CoherenceStatus,
  GroupDirectoryResponse,
  GroupSnapshot,
  GroupSummary,
  OutcomeView,
  Recommendation,
} from "./types";

const CACHE_TTL_MS = 4_000;
const DIRECTORY_CACHE_TTL_MS = 15_000;
const MAX_CACHED_GROUPS = 32;
/** A transient RPC failure may serve the last good snapshot for this long. */
const STALE_TTL_MS = 120_000;

async function retryRpc<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseDelayMs = 250,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, baseDelayMs * (attempt + 1)),
        );
      }
    }
  }
  throw lastError;
}

export class GroupReadError extends Error {
  code: string;
  status: number;
  detail?: string;
  setup?: string[];

  constructor(
    code: string,
    message: string,
    status = 500,
    detail?: string,
    setup?: string[],
  ) {
    super(message);
    this.name = "GroupReadError";
    this.code = code;
    this.status = status;
    this.detail = detail;
    this.setup = setup;
  }
}

interface CacheEntry {
  key: string;
  at: number;
  snapshot: GroupSnapshot;
}

interface DirectoryCacheEntry {
  key: string;
  at: number;
  directory: GroupDirectoryResponse;
}

const globalStore = globalThis as unknown as {
  __sumoneSnapshotCacheMap?: Map<string, CacheEntry>;
  __sumoneSnapshotInFlightMap?: Map<string, Promise<GroupSnapshot>>;
  __sumoneDirectoryCache?: DirectoryCacheEntry;
  __sumoneDirectoryInFlight?: {
    key: string;
    promise: Promise<GroupDirectoryResponse>;
  };
};

function snapshotCacheMap(): Map<string, CacheEntry> {
  if (!globalStore.__sumoneSnapshotCacheMap) {
    globalStore.__sumoneSnapshotCacheMap = new Map();
  }
  return globalStore.__sumoneSnapshotCacheMap;
}

function snapshotInFlightMap(): Map<string, Promise<GroupSnapshot>> {
  if (!globalStore.__sumoneSnapshotInFlightMap) {
    globalStore.__sumoneSnapshotInFlightMap = new Map();
  }
  return globalStore.__sumoneSnapshotInFlightMap;
}

function decodeName(bytes: number[] | Uint8Array | null | undefined): string {
  if (!bytes || bytes.length === 0) return "";
  try {
    return new TextDecoder("utf-8", { fatal: false })
      .decode(Uint8Array.from(bytes))
      .replace(/\0/g, "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim();
  } catch {
    return "";
  }
}

function bnToNumber(value: { toString(): string } | number | null): number {
  if (value === null) return 0;
  if (typeof value === "number") return value;
  const n = Number(value.toString());
  return Number.isFinite(n) ? n : 0;
}

async function readSnapshotFresh(
  config: ServerConfig,
): Promise<GroupSnapshot> {
  if (!config.groupPda) {
    throw new GroupReadError(
      "GROUP_NOT_CONFIGURED",
      "No PREDICT group is configured.",
      503,
      "Set PM_AMM_GROUP_PDA in .env.local, or run `npm run group:create` to create the SumOne demo group.",
      [
        "npm run group:create",
        "copy the printed groupPda into PM_AMM_GROUP_PDA (.env.local)",
        "restart the dev server",
      ],
    );
  }

  let groupPda: PublicKey;
  try {
    groupPda = new PublicKey(config.groupPda);
  } catch {
    throw new GroupReadError(
      "INVALID_GROUP_PDA",
      "PM_AMM_GROUP_PDA is not a valid Solana public key.",
      500,
    );
  }

  const started = Date.now();
  const { client } = getPmAmmStack(config);
  const now = Math.floor(started / 1000);

  let group;
  try {
    group = await retryRpc(() => client.fetchGroup(groupPda));
  } catch (error) {
    throw new GroupReadError(
      "RPC_READ_FAILED",
      "The RPC could not read the configured group account.",
      502,
      error instanceof Error ? error.message : String(error),
    );
  }

  if (!group) {
    throw new GroupReadError(
      "GROUP_NOT_FOUND",
      "The configured group account does not exist on this cluster.",
      404,
      `No GroupMarket account at ${groupPda.toBase58()}. Check PM_AMM_GROUP_PDA and the RPC cluster.`,
    );
  }

  const legCount = group.legCount;
  if (legCount < 2 || legCount > 32) {
    throw new GroupReadError(
      "INVALID_GROUP",
      `The group reports ${legCount} legs; a coherence market needs 2–32.`,
      422,
    );
  }

  const slots = group.legs.slice(0, legCount);
  const validSlots: { index: number; pda: PublicKey }[] = [];
  for (let i = 0; i < legCount; i++) {
    const pda = slots[i];
    if (!pda || pda.equals(PublicKey.default)) continue;
    validSlots.push({ index: i, pda });
  }

  if (validSlots.length === 0) {
    throw new GroupReadError(
      "NO_LEG_MARKETS",
      "This group has no attached leg markets.",
      422,
      "The GroupMarket exists on devnet, but none of its leg slots point to initialized markets. Open Markets to select a complete active group.",
    );
  }

  let accounts: (MarketAccount | null)[] = [];
  try {
    accounts = await retryRpc(() =>
      fetchMarkets(
        client,
        validSlots.map((slot) => slot.pda),
      ),
    );
  } catch (error) {
    throw new GroupReadError(
      "RPC_BATCH_READ_FAILED",
      "The RPC could not batch-read the group's leg markets.",
      502,
      error instanceof Error ? error.message : String(error),
    );
  }

  const marketsByIndex = new Map<number, MarketAccount>();
  validSlots.forEach((slot, i) => {
    const account = accounts[i];
    if (account) marketsByIndex.set(slot.index, account);
  });

  if (marketsByIndex.size === 0) {
    throw new GroupReadError(
      "NO_LEG_MARKETS",
      "No leg market accounts could be decoded.",
      422,
      "The group exists on devnet, but its leg market accounts are missing or use an incompatible legacy layout. Open Markets to pick another active group.",
    );
  }

  const outcomes: OutcomeView[] = [];
  const seedFallbackBps = expectedLegSeedBps(legCount);
  const marketByPda = new Map<string, MarketAccount>();

  for (let i = 0; i < legCount; i++) {
    const market = marketsByIndex.get(i);
    if (!market) continue;
    const pda = slots[i];
    if (!pda) continue;

    let state;
    try {
      state = marketState(market, now);
    } catch {
      continue;
    }

    const resolved = Boolean(market.resolved);
    const expired = !resolved && state.secondsLeft <= 0;
    const seedBps =
      market.initialPriceBps > 0 ? market.initialPriceBps : seedFallbackBps;
    const seedProbability = seedBps / 10_000;
    const name =
      decodeName(market.name) ||
      `Leg ${i + 1}`;
    const marketId = market.marketId.toString();
    const marketPda = pda.toBase58();

    marketByPda.set(marketPda, market);
    outcomes.push({
      legIndex: i,
      marketPda,
      marketId,
      name,
      probability: state.price,
      seedProbability,
      deltaFromSeed: state.price - seedProbability,
      startTs: bnToNumber(market.startTs),
      endTs: bnToNumber(market.endTs),
      secondsLeft: state.secondsLeft,
      status: resolved ? "resolved" : expired ? "expired" : "active",
      resolved,
      winningSide: state.winner,
      active: !resolved && !expired,
      liquidity: state.lEff,
      yesMint: market.yesMint.toBase58(),
      noMint: market.noMint.toBase58(),
    });
  }

  outcomes.sort((a, b) => a.legIndex - b.legIndex);

  const activeOutcomes = outcomes.filter((o) => o.active);
  const missingLegs = legCount - outcomes.length;
  const inactiveLegs = outcomes.length - activeOutcomes.length;
  const groupResolved = Boolean(group.resolved);
  const groupExpired = !groupResolved && bnToNumber(group.endTs) <= now;
  const notes: string[] = [];

  let aggregate: number | null = null;
  let status: CoherenceStatus;
  let noActionReason: string | null = null;
  let recommendation: Recommendation | null = null;
  const dataQuality: "complete" | "partial" =
    missingLegs === 0 ? "complete" : "partial";

  if (groupResolved) {
    status = "resolved";
    const winningLeg =
      group.winningLeg < legCount ? group.winningLeg : null;
    notes.push(
      winningLeg === null
        ? "The group is resolved. No further trades are possible."
        : `The group is resolved. Leg ${winningLeg + 1} (${
            outcomes.find((o) => o.legIndex === winningLeg)?.name ?? "unknown"
          }) won.`,
    );
  } else if (groupExpired) {
    status = "expired";
    notes.push(
      "The group's trading window has closed and it has not been resolved yet. No swaps are possible.",
    );
  } else if (missingLegs > 0) {
    status = "unknown";
    notes.push(
      `${missingLegs} of ${legCount} leg${
        missingLegs === 1 ? "" : "s"
      } could not be decoded. The aggregate is suppressed so a partial sum cannot trigger an unsafe trade.`,
    );
  } else if (inactiveLegs > 0) {
    status = "unknown";
    notes.push(
      `${inactiveLegs} leg${
        inactiveLegs === 1 ? " is" : "s are"
      } resolved or expired before the group. The aggregate is suppressed because summing only the remaining legs is not the 100% invariant.`,
    );
  } else {
    aggregate = sumProbabilities(outcomes.map((o) => o.probability));
    status = classifyCoherence(aggregate, config.thresholds);

    const keeperLegs: KeeperLeg[] = [];
    for (const outcome of activeOutcomes) {
      const market = marketByPda.get(outcome.marketPda);
      if (!market) continue;
      keeperLegs.push({
        legIndex: outcome.legIndex,
        name: outcome.name,
        marketPda: outcome.marketPda,
        market,
        state: marketState(market, now),
        seedProbability: outcome.seedProbability,
      });
    }

    if (keeperLegs.length === activeOutcomes.length) {
      const result = buildRecommendation(keeperLegs, aggregate, {
        thresholds: config.thresholds,
        baseTradeUsdc: config.keeper.baseTradeUsdc,
        maxTradeUsdc: config.keeper.maxTradeUsdc,
        slippageBps: config.keeper.slippageBps,
        now,
      });
      recommendation = result.recommendation;
      noActionReason = result.reason;
    } else {
      noActionReason =
        "A live Market account was unavailable during keeper analysis; no recommendation was produced.";
    }

    notes.push(
      "The 100% invariant is applied because these outcomes are mutually exclusive and exhaustive. It is not valid for unrelated standalone markets.",
    );
  }

  if (recommendation) {
    noActionReason = null;
  }

  if (dataQuality === "partial") {
    notes.unshift(
      "Partial data: at least one attached leg is missing or undecodable.",
    );
  }

  const endTs = bnToNumber(group.endTs);
  const winningLeg =
    groupResolved && group.winningLeg < legCount ? group.winningLeg : null;

  return {
    name: decodeName(group.name) || "Unnamed PREDICT group",
    groupPda: groupPda.toBase58(),
    groupId: group.groupId.toString(),
    authority: group.authority.toBase58(),
    network: config.network,
    programId: config.programId,
    collateralMint: config.collateralMint,
    rpc: { provider: config.rpcProvider, host: config.rpcHost },
    startTs: bnToNumber(group.startTs),
    endTs,
    secondsLeft: Math.max(0, endTs - now),
    resolved: groupResolved,
    winningLeg,
    legCount,
    activeLegCount: activeOutcomes.length,
    totalSeededBps: group.totalSeededBps,
    outcomes,
    aggregateProbability: aggregate,
    deviation: aggregate === null ? null : aggregate - 1,
    status,
    thresholds: config.thresholds,
    recommendation,
    noActionReason,
    dataQuality,
    notes,
    fetchedAt: Date.now(),
    readMs: Date.now() - started,
    cacheHit: false,
    stale: false,
    staleSince: null,
    staleReason: null,
  };
}

/**
 * Return the last good snapshot when a fresh read fails for a transient reason.
 * The fallback is deliberately short-lived and always labelled `stale`; a
 * market-integrity dashboard must never present old reserves as a live read.
 */
async function withStaleFallback(
  key: string,
  promise: Promise<GroupSnapshot>,
): Promise<GroupSnapshot> {
  try {
    return await promise;
  } catch (error) {
    const retryable =
      !(error instanceof GroupReadError) ||
      (error.status >= 500 && error.code !== "GROUP_NOT_CONFIGURED");
    const fallback = snapshotCacheMap().get(key);
    if (
      retryable &&
      fallback &&
      Date.now() - fallback.at <= STALE_TTL_MS
    ) {
      const reason = redactRpcSecrets(
        error instanceof GroupReadError && error.detail
          ? error.detail
          : error,
      );
      return {
        ...fallback.snapshot,
        cacheHit: true,
        stale: true,
        staleSince: fallback.snapshot.fetchedAt,
        staleReason: reason,
        notes: [
          `Stale snapshot: the latest RPC read failed (${reason}). Showing the last successful read from ${new Date(
            fallback.snapshot.fetchedAt,
          ).toISOString()}. Every quote is rebuilt from fresh browser reads before signing.`,
          ...fallback.snapshot.notes,
        ],
      };
    }
    throw error;
  }
}

/**
 * Cached, single-flight group snapshot. Polls are cheap; `fresh=1` bypasses the
 * 4s cache. Supports an optional `groupPda` override so users can inspect and
 * trade any PREDICT GroupMarket on the configured cluster.
 */
export async function readGroupSnapshot(
  config: ServerConfig,
  opts: { fresh?: boolean; groupPda?: string | null } = {},
): Promise<GroupSnapshot> {
  const override = opts.groupPda?.trim() || null;
  if (override) {
    try {
      new PublicKey(override);
    } catch {
      throw new GroupReadError(
        "INVALID_GROUP_PDA",
        "The requested group address is not a valid Solana public key.",
        400,
      );
    }
  }

  const effectiveConfig: ServerConfig = override
    ? { ...config, groupPda: override }
    : config;
  const key = `${effectiveConfig.groupPda}|${effectiveConfig.rpcUrl}|${effectiveConfig.programId}|${effectiveConfig.collateralMint}`;
  const now = Date.now();
  const cacheMap = snapshotCacheMap();
  const inFlightMap = snapshotInFlightMap();
  const cache = cacheMap.get(key);

  if (!opts.fresh && cache && now - cache.at < CACHE_TTL_MS) {
    return { ...cache.snapshot, cacheHit: true };
  }

  const inFlight = inFlightMap.get(key);
  if (inFlight) {
    const snapshot = await withStaleFallback(key, inFlight);
    return { ...snapshot, cacheHit: true };
  }

  const promise = readSnapshotFresh(effectiveConfig);
  inFlightMap.set(key, promise);

  try {
    const snapshot = await withStaleFallback(key, promise);
    if (!snapshot.stale) {
      if (cacheMap.size >= MAX_CACHED_GROUPS && !cacheMap.has(key)) {
        const oldestKey = cacheMap.keys().next().value;
        if (oldestKey) cacheMap.delete(oldestKey);
      }
      cacheMap.set(key, {
        key,
        at: Date.now(),
        snapshot,
      });
    }
    return snapshot;
  } finally {
    if (inFlightMap.get(key) === promise) {
      inFlightMap.delete(key);
    }
  }
}

async function readDirectoryFresh(
  config: ServerConfig,
): Promise<GroupDirectoryResponse> {
  const started = Date.now();
  const { client } = getPmAmmStack(config);
  const now = Math.floor(started / 1000);

  let rawGroups;
  try {
    rawGroups = await retryRpc(() => client.fetchAllGroups());
  } catch (error) {
    throw new GroupReadError(
      "RPC_DIRECTORY_FAILED",
      "The RPC could not list PREDICT group markets.",
      502,
      error instanceof Error ? error.message : String(error),
    );
  }

  const candidates: {
    groupPda: string;
    groupId: string;
    name: string;
    authority: string;
    legCount: number;
    legPdas: PublicKey[];
    startTs: number;
    endTs: number;
    secondsLeft: number;
    resolved: boolean;
    winningLeg: number | null;
    totalSeededBps: number;
  }[] = [];

  const uniqueLegPdas = new Map<string, PublicKey>();

  for (const entry of rawGroups) {
    const account = entry.account;
    if (!account || account.legCount < 2 || account.legCount > 32) continue;

    const groupPda = entry.publicKey.toBase58();
    const startTs = bnToNumber(account.startTs);
    const endTs = bnToNumber(account.endTs);
    const secondsLeft = Math.max(0, endTs - now);
    const resolved = Boolean(account.resolved);
    const winningLeg =
      resolved && account.winningLeg < account.legCount
        ? account.winningLeg
        : null;
    const legPdas = account.legs
      .slice(0, account.legCount)
      .filter((pda): pda is PublicKey => Boolean(pda) && !pda.equals(PublicKey.default));

    if (!resolved && secondsLeft > 0 && legPdas.length === account.legCount) {
      for (const pda of legPdas) {
        uniqueLegPdas.set(pda.toBase58(), pda);
      }
    }

    candidates.push({
      groupPda,
      groupId: account.groupId.toString(),
      name: decodeName(account.name) || `Group #${account.groupId.toString()}`,
      authority: account.authority.toBase58(),
      legCount: account.legCount,
      legPdas,
      startTs,
      endTs,
      secondsLeft,
      resolved,
      winningLeg,
      totalSeededBps: account.totalSeededBps,
    });
  }

  const decodedLegs = new Map<string, MarketAccount | null>();
  if (uniqueLegPdas.size > 0) {
    const pdaList = Array.from(uniqueLegPdas.values());
    try {
      const markets = await retryRpc(() => fetchMarkets(client, pdaList));
      pdaList.forEach((pda, idx) => {
        decodedLegs.set(pda.toBase58(), markets[idx] ?? null);
      });
    } catch {
      // If leg verification fails transiently, fall back to attachedLegCount checks.
    }
  }

  const groups: GroupSummary[] = candidates.map((item) => {
    const attachedLegCount = item.legPdas.length;
    const verifiedChecked =
      !item.resolved &&
      item.secondsLeft > 0 &&
      attachedLegCount === item.legCount &&
      decodedLegs.size > 0;

    let readableLegCount: number | null = null;
    if (verifiedChecked) {
      readableLegCount = item.legPdas.reduce((count, pda) => {
        const market = decodedLegs.get(pda.toBase58());
        if (!market || market.resolved) return count;
        return count + 1;
      }, 0);
    }

    let status: GroupSummary["status"];
    if (item.resolved) {
      status = "resolved";
    } else if (item.secondsLeft <= 0) {
      status = "expired";
    } else if (
      attachedLegCount < item.legCount ||
      (readableLegCount !== null && readableLegCount < item.legCount)
    ) {
      status = "incomplete";
    } else {
      status = "active";
    }

    return {
      groupPda: item.groupPda,
      groupId: item.groupId,
      name: item.name,
      authority: item.authority,
      legCount: item.legCount,
      attachedLegCount,
      readableLegCount,
      startTs: item.startTs,
      endTs: item.endTs,
      secondsLeft: item.secondsLeft,
      resolved: item.resolved,
      winningLeg: item.winningLeg,
      totalSeededBps: item.totalSeededBps,
      status,
      isDefault: config.groupPda === item.groupPda,
    };
  });

  const statusOrder: Record<GroupSummary["status"], number> = {
    active: 0,
    incomplete: 1,
    expired: 2,
    resolved: 3,
  };
  groups.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return b.endTs - a.endTs;
  });

  return {
    groups,
    defaultGroupPda: config.groupPda,
    fetchedAt: Date.now(),
    readMs: Date.now() - started,
    cacheHit: false,
  };
}

/**
 * Lists all GroupMarket accounts on the configured PREDICT program so users
 * can switch between any active categorical group on Solana devnet.
 */
export async function readGroupDirectory(
  config: ServerConfig,
  opts: { fresh?: boolean } = {},
): Promise<GroupDirectoryResponse> {
  const key = `${config.rpcUrl}|${config.programId}|${config.groupPda ?? ""}`;
  const now = Date.now();
  const cached = globalStore.__sumoneDirectoryCache;

  if (!opts.fresh && cached && cached.key === key && now - cached.at < DIRECTORY_CACHE_TTL_MS) {
    return { ...cached.directory, cacheHit: true };
  }

  const inFlight = globalStore.__sumoneDirectoryInFlight;
  if (inFlight && inFlight.key === key) {
    const directory = await inFlight.promise;
    return { ...directory, cacheHit: true };
  }

  const promise = readDirectoryFresh(config);
  globalStore.__sumoneDirectoryInFlight = { key, promise };

  try {
    const directory = await promise;
    globalStore.__sumoneDirectoryCache = {
      key,
      at: Date.now(),
      directory,
    };
    return directory;
  } finally {
    if (globalStore.__sumoneDirectoryInFlight?.promise === promise) {
      globalStore.__sumoneDirectoryInFlight = undefined;
    }
  }
}
