import { describe, expect, it } from "vitest";
import { BN } from "@anchor-lang/core";
import type { MarketAccount } from "@pm-amm/sdk";
import { capitalPhi } from "@pm-amm/sdk/math";
import { buildLiveQuote } from "@/lib/pmamm/live-quote";
import { marketState } from "@/lib/pmamm/pm-amm-helpers";
import { TEST_NOW as now, makeMarket as marketAt } from "./market-fixture";

describe("buildLiveQuote", () => {
  const markets = [0.5, 0.25, 0.15, 0.1].map((price, index) => ({
    marketPda: `market-${index}`,
    market: marketAt(price, index),
  }));

  it("reconstructs the intended seed prices from reserves", () => {
    const states = markets.map(({ market }) => marketState(market, now));
    expect(states[0].price).toBeCloseTo(0.5, 6);
    expect(states[1].price).toBeCloseTo(0.25, 4);
    expect(states[2].price).toBeCloseTo(0.15, 4);
    expect(states[3].price).toBeCloseTo(0.1, 4);
    expect(states.reduce((total, state) => total + state.price, 0)).toBeCloseTo(1, 4);
  });

  it("quotes a fee-aware BUY NO that reduces an inflated aggregate", () => {
    const inflated = [0.55, 0.3, 0.2, 0.15].map((price, index) => ({
      marketPda: `inflated-${index}`,
      market: marketAt(price, index),
    }));
    const quote = buildLiveQuote({
      intent: {
        marketPda: "inflated-0",
        legIndex: 0,
        outcome: "Leg 0",
        direction: "usdcToNo",
        amountUsdc: 10,
        source: "keeper",
      },
      markets: inflated,
      slippageBps: 100,
      now,
    });

    expect(quote.aggregateBefore).toBeCloseTo(1.2, 4);
    expect(quote.aggregateAfter).toBeLessThan(quote.aggregateBefore);
    expect(quote.improves).toBe(true);
    expect(quote.feeRaw).toBe(200_000);
    expect(quote.expectedOutputRaw).toBeGreaterThan(0);
    expect(quote.minOutputRaw).toBeLessThan(quote.expectedOutputRaw);
    expect(quote.minOutputRaw).toBe(
      Math.floor((quote.expectedOutputRaw * 9_900) / 10_000),
    );
    expect(quote.expiresAt).toBe(now + 15);
    expect(quote.legs).toHaveLength(4);
  });

  it("marks a BUY YES on an inflated group as not improving coherence", () => {
    const inflated = [0.55, 0.3, 0.2, 0.15].map((price, index) => ({
      marketPda: `inflated-${index}`,
      market: marketAt(price, index),
    }));
    const quote = buildLiveQuote({
      intent: {
        marketPda: "inflated-1",
        legIndex: 1,
        outcome: "Leg 1",
        direction: "usdcToYes",
        amountUsdc: 2,
        source: "stress",
      },
      markets: inflated,
      slippageBps: 200,
      now,
    });

    expect(quote.aggregateAfter).toBeGreaterThan(quote.aggregateBefore);
    expect(quote.improves).toBe(false);
  });

  it("rejects resolved or expired legs", () => {
    const expired = [0.5, 0.5].map((price, index) => ({
      marketPda: `expired-${index}`,
      market: {
        ...marketAt(price, index),
        endTs: new BN(now - 1),
      } as unknown as MarketAccount,
    }));

    expect(() =>
      buildLiveQuote({
        intent: {
          marketPda: "expired-0",
          legIndex: 0,
          outcome: "Expired",
          direction: "usdcToYes",
          amountUsdc: 1,
          source: "manual",
        },
        markets: expired,
        slippageBps: 100,
        now,
      }),
    ).toThrow(/resolved or expired/i);
  });

  it("rejects a market that is not in the group snapshot", () => {
    expect(() =>
      buildLiveQuote({
        intent: {
          marketPda: "not-in-the-group",
          legIndex: 9,
          outcome: "Missing",
          direction: "usdcToYes",
          amountUsdc: 1,
          source: "manual",
        },
        markets,
        slippageBps: 100,
        now,
      }),
    ).toThrow(/not part of the fetched group/i);
  });

  it("requires at least two legs", () => {
    expect(() =>
      buildLiveQuote({
        intent: {
          marketPda: "market-0",
          legIndex: 0,
          outcome: "Leg 0",
          direction: "usdcToYes",
          amountUsdc: 1,
          source: "manual",
        },
        markets: markets.slice(0, 1),
        slippageBps: 100,
        now,
      }),
    ).toThrow(/at least two leg markets/i);
  });
});

describe("marketState", () => {
  it("rescales reserves from lastAccrualTs to now", () => {
    const market = marketAt(0.25, 0, now - 21_600);
    const fresh = marketState(marketAt(0.25, 0), now);
    const staleNow = marketState(market, now);
    expect(staleNow.lEff).toBeCloseTo(fresh.lEff, 6);
    expect(staleNow.x / fresh.x).toBeCloseTo(1, 3);
    expect(staleNow.y / fresh.y).toBeCloseTo(1, 3);
    expect(staleNow.price).toBeCloseTo(fresh.price, 4);
  });

  it("returns terminal prices for resolved markets", () => {
    const yes = {
      ...marketAt(0.5, 0),
      resolved: true,
      winningSide: 1,
    } as unknown as MarketAccount;
    const no = {
      ...marketAt(0.5, 0),
      resolved: true,
      winningSide: 2,
    } as unknown as MarketAccount;
    expect(marketState(yes, now).price).toBe(1);
    expect(marketState(no, now).price).toBe(0);
  });

  it("exposes the current YES price as Φ((y − x) / L_eff)", () => {
    const market = marketAt(0.25, 0);
    const state = marketState(market, now);
    expect(state.price).toBeCloseTo(capitalPhi((state.y - state.x) / state.lEff), 12);
  });
});
