import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { estimateSwapOutput } from "@pm-amm/sdk/math";
import { minOutput, quoteSwap, type MarketState } from "./pm-amm-helpers";
import type {
  AlternativePlan,
  CoherenceStatus,
  Recommendation,
  Thresholds,
} from "./types";

export interface KeeperLeg {
  legIndex: number;
  name: string;
  marketPda: string;
  market: MarketAccount;
  state: MarketState;
  seedProbability: number;
}

export interface KeeperOptions {
  thresholds: Thresholds;
  baseTradeUsdc: number;
  maxTradeUsdc: number;
  slippageBps: number;
  now: number;
}

export interface RecommendationResult {
  recommendation: Recommendation | null;
  reason: string | null;
}

export function sumProbabilities(prices: number[]): number {
  return prices.reduce((total, p) => total + p, 0);
}

export function classifyCoherence(
  aggregate: number,
  thresholds: Thresholds,
): CoherenceStatus {
  const drift = Math.abs(aggregate - thresholds.target);
  if (drift >= thresholds.execution) return "incoherent";
  if (drift >= thresholds.warning) return "warning";
  return "coherent";
}

/**
 * Probability after a USDC -> YES/NO buy. `amountRaw` is the gross USDC input;
 * the 2% fee is removed before the curve sees it. Official SDK math.
 */
export function postTradeProbability(
  state: MarketState,
  side: "yes" | "no",
  amountRaw: number,
  feeRaw: number,
): { probability: number; priceImpactPct: number } {
  const netIn = Math.max(0, amountRaw - feeRaw);
  const sim = estimateSwapOutput(state.x, state.y, state.lEff, netIn, side);
  return {
    probability: Math.max(0, Math.min(1, sim.priceAfter)),
    priceImpactPct: sim.priceImpact * 100,
  };
}

function usdLadder(base: number, max: number): number[] {
  const values = [
    0.25, 0.5, 1, 2, 3, 5, 8, 10,
    base * 0.5,
    base,
    base * 2,
    max,
  ]
    .map((v) => Math.round(v * 100) / 100)
    .filter((v) => v >= 0.25 && v <= max);
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

interface Candidate {
  leg: KeeperLeg;
  direction: SwapDirection;
  amountUsdc: number;
  amountRaw: number;
  expectedOutputRaw: number;
  feeRaw: number;
  minOutputRaw: number;
  expectedProbability: number;
  expectedAggregate: number;
  residual: number;
  improvement: number;
  priceImpactPct: number;
}

/**
 * Incremental corrective recommendation.
 *
 * For each active leg and a bounded ladder of trade sizes, quote the exact swap
 * on the pm-AMM curve, simulate the post-trade probability, and estimate the new
 * group aggregate. Pick the trade that lands closest to 1.00 (then the cheapest).
 * The result is an estimate, not a promise: the browser re-quotes from fresh
 * accounts before signing.
 */
export function buildRecommendation(
  legs: KeeperLeg[],
  aggregate: number,
  opts: KeeperOptions,
): RecommendationResult {
  const status = classifyCoherence(aggregate, opts.thresholds);
  const deviation = aggregate - opts.thresholds.target;

  if (status === "coherent") {
    return {
      recommendation: null,
      reason: `Aggregate is inside the ±${(opts.thresholds.warning * 100).toFixed(
        2,
      )} pp coherence band. No capital should be spent.`,
    };
  }

  if (status === "warning") {
    return {
      recommendation: null,
      reason: `Deviation is above the ${(opts.thresholds.warning * 100).toFixed(
        2,
      )} pp warning threshold but below the ${(
        opts.thresholds.execution * 100
      ).toFixed(2)} pp execution threshold. Monitor only.`,
    };
  }

  if (legs.length < 2) {
    return {
      recommendation: null,
      reason: "At least two active legs are required for a coherence trade.",
    };
  }

  const direction: SwapDirection = deviation > 0 ? "usdcToNo" : "usdcToYes";
  const side = deviation > 0 ? ("no" as const) : ("yes" as const);
  const label = deviation > 0 ? ("BUY NO" as const) : ("BUY YES" as const);
  const amounts = usdLadder(opts.baseTradeUsdc, opts.maxTradeUsdc);
  const candidates: Candidate[] = [];

  for (const leg of legs) {
    for (const amountUsdc of amounts) {
      const amountRaw = Math.round(amountUsdc * 1_000_000);
      if (amountRaw <= 0) continue;

      let quote;
      try {
        quote = quoteSwap(leg.market, direction, amountRaw, opts.now);
      } catch {
        continue;
      }
      if (quote.out <= 0 || quote.fee >= amountRaw) continue;

      const post = postTradeProbability(
        leg.state,
        side,
        amountRaw,
        quote.fee,
      );
      const expectedAggregate =
        aggregate - leg.state.price + post.probability;
      const residual = Math.abs(expectedAggregate - opts.thresholds.target);
      const improvement =
        Math.abs(deviation) - residual;

      // Ignore trades that do not measurably improve coherence.
      if (improvement <= 1e-6) continue;

      candidates.push({
        leg,
        direction,
        amountUsdc,
        amountRaw,
        expectedOutputRaw: quote.out,
        feeRaw: quote.fee,
        minOutputRaw: minOutput(quote, opts.slippageBps),
        expectedProbability: post.probability,
        expectedAggregate,
        residual,
        improvement,
        priceImpactPct: post.priceImpactPct,
      });
    }
  }

  if (candidates.length === 0) {
    return {
      recommendation: null,
      reason:
        "No bounded corrective quote improved the estimated aggregate. The market may be too illiquid for the configured trade range, or the group may be changing between reads.",
    };
  }

  candidates.sort((a, b) => {
    if (Math.abs(a.residual - b.residual) > 1e-6) return a.residual - b.residual;
    if (a.amountUsdc !== b.amountUsdc) return a.amountUsdc - b.amountUsdc;
    return b.improvement - a.improvement;
  });

  const selected = candidates[0];
  const bestPerLeg = new Map<number, Candidate>();
  for (const candidate of candidates) {
    const existing = bestPerLeg.get(candidate.leg.legIndex);
    if (!existing || candidate.residual < existing.residual) {
      bestPerLeg.set(candidate.leg.legIndex, candidate);
    }
  }

  const alternatives: AlternativePlan[] = Array.from(bestPerLeg.values())
    .filter((c) => c.leg.legIndex !== selected.leg.legIndex)
    .sort((a, b) => {
      if (Math.abs(a.residual - b.residual) > 1e-6) {
        return a.residual - b.residual;
      }
      return a.amountUsdc - b.amountUsdc;
    })
    .slice(0, 3)
    .map((c) => ({
      legIndex: c.leg.legIndex,
      outcome: c.leg.name,
      marketPda: c.leg.marketPda,
      direction: c.direction as "usdcToYes" | "usdcToNo",
      amountUsdc: c.amountUsdc,
      feeUsdc: c.feeRaw / 1_000_000,
      expectedAggregate: c.expectedAggregate,
      improvementPts: c.improvement * 100,
      efficiencyPtsPerUsdc: (c.improvement * 100) / c.amountUsdc,
    }));

  const expectedOutputTokens = selected.expectedOutputRaw / 1_000_000;
  const feeUsdc = selected.feeRaw / 1_000_000;
  const deltaFromSeed =
    selected.leg.state.price - selected.leg.seedProbability;
  const directionWord = deltaFromSeed >= 0 ? "above" : "below";
  const signedDeviation = `${deviation >= 0 ? "+" : ""}${(
    deviation * 100
  ).toFixed(2)} pp`;

  const rationale =
    `${selected.leg.name} is the selected leg: its YES price is ${Math.abs(
      deltaFromSeed * 100,
    ).toFixed(2)} pp ${directionWord} its ${(
      selected.leg.seedProbability * 100
    ).toFixed(2)}% seed. A ${selected.amountUsdc.toFixed(
      2,
    )} mUSDC ${label} order is quoted to move YES to ${(
      selected.expectedProbability * 100
    ).toFixed(2)}% and take the group from ${(aggregate * 100).toFixed(
      2,
    )}% to ${(selected.expectedAggregate * 100).toFixed(
      2,
    )}% — ${(selected.improvement * 100).toFixed(
      2,
    )} pp closer to the 100% invariant. The current deviation is ${signedDeviation}.`;

  const recommendation: Recommendation = {
    action: deviation > 0 ? "buy-no" : "buy-yes",
    direction: selected.direction as "usdcToYes" | "usdcToNo",
    label,
    legIndex: selected.leg.legIndex,
    outcome: selected.leg.name,
    marketPda: selected.leg.marketPda,
    amountUsdc: selected.amountUsdc,
    amountRaw: selected.amountRaw,
    currentProbability: selected.leg.state.price,
    expectedProbability: selected.expectedProbability,
    expectedAggregate: selected.expectedAggregate,
    aggregateBefore: aggregate,
    deviationBefore: deviation,
    improvementPts: selected.improvement * 100,
    efficiencyPtsPerUsdc:
      (selected.improvement * 100) / selected.amountUsdc,
    feeUsdc,
    expectedOutputTokens,
    minOutputTokens: selected.minOutputRaw / 1_000_000,
    maxPayoutUsdc: expectedOutputTokens,
    impliedTokenPrice:
      expectedOutputTokens > 0
        ? selected.amountUsdc / expectedOutputTokens
        : 0,
    priceImpactPct: selected.priceImpactPct,
    slippageBps: opts.slippageBps,
    rationale,
    assumptions: [
      `The protocol's 2% fee is charged on the USDC input (${feeUsdc.toFixed(
        4,
      )} mUSDC for this quote).`,
      `Minimum output uses the official helper with ${(
        opts.slippageBps / 100
      ).toFixed(2)}% slippage protection.`,
      "Probabilities are rescaled to now using L_eff = L0·√(T−t); stored reserves are never quoted directly.",
      "The browser re-reads every leg and builds a fresh quote immediately before signing.",
      "A deviation is not risk-free arbitrage. The maximum payout assumes this outcome wins at resolution.",
      "This is one incremental trade; the group is re-measured after confirmation.",
    ],
    alternatives,
    quoteAt: opts.now,
  };

  return { recommendation, reason: null };
}
