import { describe, expect, it } from "vitest";
import { buildRecommendation, type KeeperLeg } from "@/lib/pmamm/keeper";
import { marketState } from "@/lib/pmamm/pm-amm-helpers";
import { makeMarket, TEST_NOW } from "./market-fixture";

const THRESHOLDS = { target: 1, warning: 0.01, execution: 0.02 };

function legsAt(prices: number[]): KeeperLeg[] {
  return prices.map((price, index) => {
    const market = makeMarket(price, index);
    return {
      legIndex: index,
      name: `Leg ${index}`,
      marketPda: `market-${index}`,
      market,
      state: marketState(market, TEST_NOW),
      seedProbability: 1 / prices.length,
    };
  });
}

function recommend(prices: number[]) {
  return buildRecommendation(legsAt(prices), prices.reduce((a, b) => a + b, 0), {
    thresholds: THRESHOLDS,
    baseTradeUsdc: 2,
    maxTradeUsdc: 10,
    slippageBps: 100,
    now: TEST_NOW,
  });
}

describe("buildRecommendation", () => {
  it("recommends BUY NO when the aggregate is above 100%", () => {
    const prices = [0.55, 0.3, 0.2, 0.15];
    const { recommendation } = recommend(prices);
    expect(recommendation).not.toBeNull();
    expect(recommendation?.action).toBe("buy-no");
    expect(recommendation?.direction).toBe("usdcToNo");
    expect(recommendation?.expectedAggregate).toBeLessThan(1.2);
    expect(recommendation?.improvementPts).toBeGreaterThan(0);
    expect(recommendation?.amountUsdc).toBeGreaterThanOrEqual(2);
    expect(recommendation?.amountUsdc).toBeLessThanOrEqual(10);
    expect(recommendation?.feeUsdc).toBeGreaterThan(0);
    expect(recommendation?.minOutputTokens).toBeLessThan(
      recommendation?.expectedOutputTokens ?? 0,
    );
    expect(recommendation?.assumptions.join(" ")).toMatch(/2% fee/i);
    expect(recommendation?.assumptions.join(" ")).toMatch(/slippage/i);
  });

  it("recommends BUY YES when the aggregate is below 100%", () => {
    const prices = [0.2, 0.2, 0.2, 0.2];
    const { recommendation } = recommend(prices);
    expect(recommendation).not.toBeNull();
    expect(recommendation?.action).toBe("buy-yes");
    expect(recommendation?.direction).toBe("usdcToYes");
    expect(recommendation?.expectedAggregate).toBeGreaterThan(0.8);
    expect(recommendation?.improvementPts).toBeGreaterThan(0);
  });

  it("does not spend capital inside the coherence band", () => {
    const { recommendation, reason } = recommend([0.25, 0.25, 0.25, 0.25]);
    expect(recommendation).toBeNull();
    expect(reason).toMatch(/inside/i);
  });

  it("monitors the warning band without spending capital", () => {
    const prices = [0.26, 0.25, 0.25, 0.25];
    const { recommendation, reason } = recommend(prices);
    expect(recommendation).toBeNull();
    expect(reason).toMatch(/warning/i);
  });

  it("rejects a group with fewer than two active legs", () => {
    const { recommendation, reason } = buildRecommendation(
      legsAt([0.9]),
      0.9,
      {
        thresholds: THRESHOLDS,
        baseTradeUsdc: 2,
        maxTradeUsdc: 10,
        slippageBps: 100,
        now: TEST_NOW,
      },
    );
    expect(recommendation).toBeNull();
    expect(reason).toMatch(/at least two/i);
  });
});
