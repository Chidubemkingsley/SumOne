import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { postTradeProbability } from "./keeper";
import { minOutput, marketState, quoteSwap } from "./pm-amm-helpers";
import type {
  LiveQuote,
  TradeDirection,
  TradeIntent,
} from "./types";

export class LiveQuoteError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LiveQuoteError";
    this.code = code;
  }
}

export interface LiveMarket {
  marketPda: string;
  market: MarketAccount | null;
}

/**
 * Browser-side quote built from freshly fetched accounts.
 *
 * It reads every leg in the group (not just the selected market) so the
 * estimated post-trade aggregate is based on one consistent on-chain snapshot.
 */
export function buildLiveQuote(args: {
  intent: Pick<
    TradeIntent,
    "marketPda" | "legIndex" | "outcome" | "direction" | "amountUsdc" | "source"
  >;
  markets: LiveMarket[];
  slippageBps: number;
  now?: number;
  ttlSecs?: number;
}): LiveQuote {
  const now = args.now ?? Math.floor(Date.now() / 1000);
  const ttlSecs = args.ttlSecs ?? 15;
  const { intent } = args;

  if (intent.direction !== "usdcToYes" && intent.direction !== "usdcToNo") {
    throw new LiveQuoteError(
      "BAD_DIRECTION",
      "Only USDC → YES and USDC → NO purchases are supported by this preview.",
    );
  }

  if (!Number.isFinite(intent.amountUsdc) || intent.amountUsdc < 0.25) {
    throw new LiveQuoteError(
      "BAD_AMOUNT",
      "Trade size must be at least 0.25 mUSDC.",
    );
  }

  if (args.markets.length < 2) {
    throw new LiveQuoteError(
      "MISSING_LEGS",
      "At least two leg markets are required to evaluate group coherence.",
    );
  }

  const states = new Map<
    string,
    { market: MarketAccount; state: ReturnType<typeof marketState> }
  >();

  for (const entry of args.markets) {
    if (!entry.market) {
      throw new LiveQuoteError(
        "MISSING_MARKET",
        `Market ${entry.marketPda} could not be read from the RPC. Generate a fresh quote.`,
      );
    }
    const state = marketState(entry.market, now);
    if (entry.market.resolved || state.expired) {
      throw new LiveQuoteError(
        "MARKET_CLOSED",
        "A leg in this group is resolved or expired. No swap can be executed.",
      );
    }
    states.set(entry.marketPda, { market: entry.market, state });
  }

  const selected = states.get(intent.marketPda);
  if (!selected) {
    throw new LiveQuoteError(
      "MARKET_NOT_IN_GROUP",
      "The selected market is not part of the fetched group snapshot.",
    );
  }

  const aggregateBefore = Array.from(states.values()).reduce(
    (total, entry) => total + entry.state.price,
    0,
  );

  const amountRaw = Math.round(intent.amountUsdc * 1_000_000);
  if (amountRaw <= 0) {
    throw new LiveQuoteError("BAD_AMOUNT", "Trade size rounds to zero.");
  }

  const direction = intent.direction as SwapDirection;
  let quote;
  try {
    quote = quoteSwap(selected.market, direction, amountRaw, now);
  } catch (error) {
    throw new LiveQuoteError(
      "QUOTE_FAILED",
      error instanceof Error
        ? error.message
        : "The pm-AMM quote helper rejected this swap.",
    );
  }

  if (quote.out <= 0) {
    throw new LiveQuoteError(
      "ZERO_OUTPUT",
      "The quote produced zero output. Increase the amount or retry with fresh state.",
    );
  }

  const side: "yes" | "no" =
    intent.direction === "usdcToYes" ? "yes" : "no";
  const post = postTradeProbability(
    selected.state,
    side,
    amountRaw,
    quote.fee,
  );

  const aggregateAfter =
    aggregateBefore - selected.state.price + post.probability;
  const deviationBefore = aggregateBefore - 1;
  const deviationAfter = aggregateAfter - 1;
  const improvementPts =
    (Math.abs(deviationBefore) - Math.abs(deviationAfter)) * 100;
  const expectedOutputTokens = quote.out / 1_000_000;

  return {
    intent: {
      ...intent,
      direction: intent.direction as TradeDirection,
    },
    direction: intent.direction as TradeDirection,
    amountUsdc: intent.amountUsdc,
    amountRaw,
    expectedOutputTokens,
    expectedOutputRaw: quote.out,
    minOutputTokens: minOutput(quote, args.slippageBps) / 1_000_000,
    minOutputRaw: minOutput(quote, args.slippageBps),
    feeUsdc: quote.fee / 1_000_000,
    feeRaw: quote.fee,
    maxPayoutUsdc: expectedOutputTokens,
    impliedTokenPrice:
      expectedOutputTokens > 0
        ? intent.amountUsdc / expectedOutputTokens
        : 0,
    currentProbability: selected.state.price,
    expectedProbability: post.probability,
    aggregateBefore,
    aggregateAfter,
    deviationBefore,
    deviationAfter,
    improvementPts,
    improves: improvementPts > 0.0001,
    priceImpactPct: post.priceImpactPct,
    slippageBps: args.slippageBps,
    fetchedAt: now,
    expiresAt: now + ttlSecs,
    legs: Array.from(states.entries()).map(([marketPda, entry]) => ({
      marketPda,
      probability: entry.state.price,
      active: true,
    })),
  };
}
