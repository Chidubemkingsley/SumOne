import { BN } from "@anchor-lang/core";
import type { MarketAccount } from "@pm-amm/sdk";
import { phi, phiInv } from "@pm-amm/sdk/math";

const Q48 = new BN(1).ushln(48);
const SECONDS = 86_400;

export const TEST_NOW = 1_800_000_000;
export const TEST_SECONDS_LEFT = SECONDS;

/** Encode a number as an I80F48 account field. */
export function fx(value: number): BN {
  return new BN(Math.round(value)).mul(Q48);
}

/**
 * Build a synthetic market whose time-adjusted YES price is `price`.
 *
 * Reserves are stored as of `lastAccrual`, and `lZero` is fixed so the market
 * has 100,000,000 raw units of effective liquidity at `TEST_NOW`. Passing an
 * older `lastAccrual` produces a market whose stored reserves need accrual
 * before they can be quoted.
 */
export function makeMarket(
  price: number,
  index: number,
  lastAccrual = TEST_NOW,
  liquidity = 100_000_000,
): MarketAccount {
  const lZero = liquidity / Math.sqrt(SECONDS);
  const lLast = lZero * Math.sqrt(TEST_NOW + SECONDS - lastAccrual);
  const u = phiInv(price);
  const base = u * price + phi(u);
  const y = lLast * base;
  const x = y - u * lLast;

  return {
    name: Buffer.from(`Leg ${index}`),
    endTs: new BN(TEST_NOW + SECONDS),
    lastAccrualTs: new BN(lastAccrual),
    lZero: fx(lZero),
    reserveYes: fx(x),
    reserveNo: fx(y),
    resolved: false,
    winningSide: 0,
  } as unknown as MarketAccount;
}
