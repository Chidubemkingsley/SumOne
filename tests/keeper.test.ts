import { describe, expect, it } from "vitest";
import {
  classifyCoherence,
  postTradeProbability,
  sumProbabilities,
} from "@/lib/pmamm/keeper";
import type { MarketState } from "@/lib/pmamm/pm-amm-helpers";

const THRESHOLDS = { target: 1, warning: 0.01, execution: 0.02 };

describe("classifyCoherence", () => {
  it("treats the target and the inside of the warning band as coherent", () => {
    expect(classifyCoherence(1, THRESHOLDS)).toBe("coherent");
    expect(classifyCoherence(1.0099, THRESHOLDS)).toBe("coherent");
    expect(classifyCoherence(0.9901, THRESHOLDS)).toBe("coherent");
  });

  it("uses inclusive warning and execution boundaries", () => {
    expect(classifyCoherence(1.01, THRESHOLDS)).toBe("warning");
    expect(classifyCoherence(1.0199, THRESHOLDS)).toBe("warning");
    expect(classifyCoherence(1.02, THRESHOLDS)).toBe("incoherent");
    expect(classifyCoherence(0.98, THRESHOLDS)).toBe("incoherent");
  });

  it("accepts custom thresholds", () => {
    expect(
      classifyCoherence(1.03, { target: 1, warning: 0.02, execution: 0.05 }),
    ).toBe("warning");
  });
});

describe("sumProbabilities", () => {
  it("adds every active probability", () => {
    expect(sumProbabilities([0.25, 0.25, 0.25, 0.25])).toBe(1);
    expect(sumProbabilities([0.5, 0.4, 0.2])).toBeCloseTo(1.1, 12);
  });

  it("is zero for an empty group", () => {
    expect(sumProbabilities([])).toBe(0);
  });
});

describe("postTradeProbability", () => {
  const state: MarketState = {
    x: 824_000,
    y: 149_500,
    lEff: 1_000_000,
    price: 0.25,
    secondsLeft: 86_400,
    expired: false,
    resolved: false,
    winner: null,
  };

  it("moves the YES price up when buying YES and down when buying NO", () => {
    const yes = postTradeProbability(state, "yes", 1_000_000, 20_000);
    const no = postTradeProbability(state, "no", 1_000_000, 20_000);
    expect(yes.probability).toBeGreaterThan(0.25);
    expect(no.probability).toBeLessThan(0.25);
    expect(yes.probability).toBeLessThanOrEqual(1);
    expect(no.probability).toBeGreaterThanOrEqual(0);
  });

  it("applies the fee before the curve, not after", () => {
    const withFee = postTradeProbability(state, "yes", 1_000_000, 20_000);
    const withoutFee = postTradeProbability(state, "yes", 980_000, 0);
    expect(withFee.probability).toBeCloseTo(withoutFee.probability, 10);
  });

  it("moves more for a larger trade", () => {
    const small = postTradeProbability(state, "yes", 250_000, 5_000);
    const large = postTradeProbability(state, "yes", 2_500_000, 50_000);
    expect(large.probability).toBeGreaterThan(small.probability);
    expect(large.priceImpactPct).toBeGreaterThan(small.priceImpactPct);
  });

  it("clamps a degenerate state into [0, 1]", () => {
    const extreme: MarketState = { ...state, lEff: 1 };
    expect(postTradeProbability(extreme, "yes", 1_000_000, 20_000).probability).toBeLessThanOrEqual(1);
    expect(postTradeProbability(extreme, "no", 1_000_000, 20_000).probability).toBeGreaterThanOrEqual(0);
  });
});
