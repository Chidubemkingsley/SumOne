/**
 * Shared data contracts for the SumOne dashboard and API.
 *
 * All probabilities are numbers in [0, 1]. "pp" means percentage points:
 * a deviation of 0.12 is displayed as +12.00 pp.
 */

export type Network = "devnet" | "mainnet-beta";

export type CoherenceStatus =
  | "coherent"
  | "warning"
  | "incoherent"
  | "resolved"
  | "expired"
  | "insufficient"
  | "unknown";

export type RpcProvider = "orbitflare" | "public-devnet" | "custom";

export type TradeDirection = "usdcToYes" | "usdcToNo";

export type OutcomeStatus = "active" | "resolved" | "expired";

export interface Thresholds {
  target: number;
  warning: number;
  execution: number;
}

export interface RpcInfo {
  provider: RpcProvider;
  host: string;
}

export interface OutcomeView {
  legIndex: number;
  marketPda: string;
  marketId: string;
  name: string;
  probability: number;
  seedProbability: number;
  deltaFromSeed: number;
  startTs: number;
  endTs: number;
  secondsLeft: number;
  status: OutcomeStatus;
  resolved: boolean;
  winningSide: "yes" | "no" | null;
  active: boolean;
  liquidity: number;
  yesMint: string;
  noMint: string;
}

export interface QuotePlan {
  amountUsdc: number;
  amountRaw: number;
  expectedOutputTokens: number;
  expectedOutputRaw: number;
  minOutputTokens: number;
  minOutputRaw: number;
  feeUsdc: number;
  feeRaw: number;
  maxPayoutUsdc: number;
  impliedTokenPrice: number;
  priceImpactPct: number;
  slippageBps: number;
  quoteAt: number;
}

export interface AlternativePlan {
  legIndex: number;
  outcome: string;
  marketPda: string;
  direction: TradeDirection;
  amountUsdc: number;
  feeUsdc: number;
  expectedAggregate: number;
  improvementPts: number;
  efficiencyPtsPerUsdc: number;
}

export interface Recommendation {
  action: "buy-no" | "buy-yes";
  direction: TradeDirection;
  label: "BUY NO" | "BUY YES";
  legIndex: number;
  outcome: string;
  marketPda: string;
  amountUsdc: number;
  amountRaw: number;
  currentProbability: number;
  expectedProbability: number;
  expectedAggregate: number;
  aggregateBefore: number;
  deviationBefore: number;
  improvementPts: number;
  efficiencyPtsPerUsdc: number;
  feeUsdc: number;
  expectedOutputTokens: number;
  minOutputTokens: number;
  maxPayoutUsdc: number;
  impliedTokenPrice: number;
  priceImpactPct: number;
  slippageBps: number;
  rationale: string;
  assumptions: string[];
  alternatives: AlternativePlan[];
  quoteAt: number;
}

export interface GroupSnapshot {
  name: string;
  groupPda: string;
  groupId: string;
  authority: string;
  network: Network;
  programId: string;
  collateralMint: string;
  rpc: RpcInfo;
  startTs: number;
  endTs: number;
  secondsLeft: number;
  resolved: boolean;
  winningLeg: number | null;
  legCount: number;
  activeLegCount: number;
  totalSeededBps: number;
  outcomes: OutcomeView[];
  aggregateProbability: number | null;
  deviation: number | null;
  status: CoherenceStatus;
  thresholds: Thresholds;
  recommendation: Recommendation | null;
  noActionReason: string | null;
  dataQuality: "complete" | "partial";
  notes: string[];
  fetchedAt: number;
  readMs: number;
  cacheHit: boolean;
  /** True when the latest read failed and this is the last good snapshot. */
  stale: boolean;
  /** Timestamp of the last successful read when `stale` is true. */
  staleSince: number | null;
  /** Redacted reason the fresh read failed. */
  staleReason: string | null;
}

export interface GroupSummary {
  groupPda: string;
  groupId: string;
  name: string;
  authority: string;
  legCount: number;
  attachedLegCount: number;
  readableLegCount: number | null;
  startTs: number;
  endTs: number;
  secondsLeft: number;
  resolved: boolean;
  winningLeg: number | null;
  totalSeededBps: number;
  status: "active" | "incomplete" | "expired" | "resolved";
  isDefault: boolean;
}

export interface GroupDirectoryResponse {
  groups: GroupSummary[];
  defaultGroupPda: string | null;
  fetchedAt: number;
  readMs: number;
  cacheHit: boolean;
}

export interface ApiErrorBody {
  error: string;
  code: string;
  detail?: string;
  setup?: string[];
}

export interface HealthResponse {
  ok: boolean;
  network: Network;
  rpc: RpcInfo;
  blockHeight: number | null;
  slot?: number | null;
  blockhash?: string | null;
  latencyMs: number | null;
  programId: string;
  collateralMint: string;
  groupConfigured: boolean;
  orbitflareConfigured: boolean;
  clientRpcLeakWarning: boolean;
  checkedAt: number;
}

export type TradeIntentSource = "keeper" | "manual" | "stress";

export interface TradeIntent {
  marketPda: string;
  legIndex: number;
  outcome: string;
  direction: TradeDirection;
  amountUsdc: number;
  source: TradeIntentSource;
}

export interface LiveQuote {
  intent: TradeIntent;
  direction: TradeDirection;
  amountUsdc: number;
  amountRaw: number;
  expectedOutputTokens: number;
  expectedOutputRaw: number;
  minOutputTokens: number;
  minOutputRaw: number;
  feeUsdc: number;
  feeRaw: number;
  maxPayoutUsdc: number;
  impliedTokenPrice: number;
  currentProbability: number;
  expectedProbability: number;
  aggregateBefore: number;
  aggregateAfter: number;
  deviationBefore: number;
  deviationAfter: number;
  improvementPts: number;
  improves: boolean;
  priceImpactPct: number;
  slippageBps: number;
  fetchedAt: number;
  expiresAt: number;
  legs: { marketPda: string; probability: number; active: boolean }[];
}

export type ActivityKind =
  | "scan"
  | "drift"
  | "quote"
  | "swap"
  | "confirm"
  | "coherence"
  | "warning"
  | "error"
  | "stress";

export interface ActivityEvent {
  id: string;
  at: number;
  kind: ActivityKind;
  title: string;
  detail: string;
  tone: "neutral" | "good" | "warn" | "bad";
  signature?: string;
  before?: number;
  after?: number;
}
