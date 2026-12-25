import { describe, expect, it } from "vitest";
import { feeSentence, finishedFeeSentence } from "./fees";

describe("feeSentence", () => {
  it("says Peer takes the fee on a live quote, and that RampRidge may get a share of it", () => {
    // A live 100 EUR Revolut quote: 107.035999 USDC reserved, 103.878438 received.
    expect(feeSentence({ serviceBps: 295, service: 3_157_561n, manager: 0n, referrer: 0n, referrerBps: null, total: 3_157_561n })).toBe(
      "Peer takes a 3.16 USDC fee, already out of the USDC you receive, and may share part of it with RampRidge.",
    );
  });

  it("names RampRidge's own fee when the order has one, rounding every fee up", () => {
    expect(feeSentence({ serviceBps: 95, service: 1_202_531n, manager: 0n, referrer: 632_911n, referrerBps: 50, total: 1_835_442n })).toBe(
      "Peer takes a 1.21 USDC fee and RampRidge takes 0.64 USDC, already out of the USDC you receive.",
    );
  });

  it("shows a rate manager's fee as its own, never as Peer's", () => {
    expect(feeSentence({ serviceBps: 95, service: 466_134n, manager: 49_116n, referrer: 0n, referrerBps: null, total: 515_250n })).toBe(
      "Peer takes a 0.47 USDC fee and the seller's rate manager takes 0.05 USDC, already out of the USDC you receive, and Peer may share part of its fee with RampRidge.",
    );
    expect(feeSentence({ serviceBps: 95, service: 1_187_500n, manager: 125_000n, referrer: 625_000n, referrerBps: 50, total: 1_937_500n })).toBe(
      "Peer takes a 1.19 USDC fee, the seller's rate manager takes 0.13 USDC and RampRidge takes 0.63 USDC, already out of the USDC you receive.",
    );
  });

  it("doesn't claim a referral fee for RampRidge, because the quote doesn't say whose it is", () => {
    expect(feeSentence({ serviceBps: null, service: 500_000n, referrer: 0n, referrerBps: null, manager: 0n, takerReferral: 250_000n, total: 750_000n })).toBe(
      "Peer takes a 0.50 USDC fee and a referrer takes 0.25 USDC, already out of the USDC you receive, and Peer may share part of its fee with RampRidge.",
    );
  });

  it("leaves Peer out when the other parts reach the whole total", () => {
    expect(feeSentence({ serviceBps: 95, service: 0n, manager: 300_000n, referrer: 0n, referrerBps: null, total: 300_000n })).toBe(
      "The seller's rate manager takes a 0.30 USDC fee, already out of the USDC you receive.",
    );
  });

  it("doesn't say there is no fee when the quote lists none", () => {
    expect(feeSentence({ serviceBps: 0, service: 0n, manager: 0n, referrer: 0n, referrerBps: null, total: 0n })).toBe("Any fee is already out of the USDC you receive.");
  });
});

describe("finishedFeeSentence", () => {
  const fees = { serviceBps: 295, service: 2_950_000n, manager: 0n, referrer: 0n, referrerBps: null, total: 2_950_000n };
  const order = { fees, usdcExpected: 97_050_000n };

  it("gives the quoted fee when the order paid out in full", () => {
    expect(finishedFeeSentence(order, 97_050_000n)).toBe(feeSentence(fees));
    expect(finishedFeeSentence(order, 97_049_999n)).toBe(feeSentence(fees));
  });

  it("says nothing when a short payment released less, or no fees are on record", () => {
    expect(finishedFeeSentence(order, 48_525_000n)).toBeNull();
    expect(finishedFeeSentence({ ...order, fees: null }, 97_050_000n)).toBeNull();
  });
});
