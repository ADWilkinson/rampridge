import { describe, expect, it, vi } from "vitest";
import { APIError, createPeer, PeerError } from "@zkp2p/sdk";
import {
  getCashClient,
  estimateReceive,
  etaFromFillStats,
  fetchSellRate,
  fillStatsKey,
  formatDuration,
  preferredCurrency,
  sellCapabilities,
} from "../cash";
import * as spread from "../spread";
import { spreadRate } from "../spreadRate";
import { classifySendFailure, provenNotBroadcast, toSellFlowError } from "../errors";
import { createPendingSellStore, memoryStorage, readLastSellDeposit, rememberLastSellDeposit } from "../persistence";
import { cashError, mockCashClient, OWNER, plan, PAYPAL_METHOD, userRejection } from "./helpers";

describe("sellCapabilities", () => {
  const caps = sellCapabilities({ capabilities: () => createPeer({ environment: "production" }).sell.capabilities() });

  it("enforces the 1 USDC recommended minimum over the dust floor", () => {
    expect(caps.minAmount).toBe(1_000_000n);
    expect(caps.hardMinAmount).toBe(10_000n);
    expect(caps.maxAmount).toBeNull();
  });

  it("flags identity-attestation and credential registration routes", () => {
    const byId = Object.fromEntries(caps.platforms.map((p) => [p.platform, p]));
    expect(byId.wise).toMatchObject({ requiresIdentityAttestation: false, registration: null, name: "Wise" });
    expect(byId.paypal).toBeUndefined();
    expect(byId.cashapp).toMatchObject({ requiresIdentityAttestation: false, registration: "peerExtensionCredential" });
    expect(byId.revolut).toMatchObject({ registration: null, payeeLabel: "Revtag" });
    expect(byId.venmo).toBeUndefined();
  });
});

describe("estimates and ETA", () => {
  it("reads the rate for 1 USDC without ETA and scales locally", async () => {
    const client = mockCashClient();
    client.estimate.mockResolvedValue({ kind: "oracle-estimate", currency: "GBP", amount: 1_000_000n, rate: 0.7912, receiveAmount: 0.7912, asOf: 1 });
    const rate = await fetchSellRate(client, { currency: "GBP", platform: "revolut" });
    expect(client.estimate).toHaveBeenCalledWith({ amount: 1_000_000n, currency: "GBP", platform: "revolut" }, { includeEta: false });
    expect(rate).toEqual({ currency: "GBP", platform: "revolut", rate: 0.7912, asOf: 1, stale: false });
    expect(estimateReceive(125_400_000n, rate.rate)).toBe(99.21);
  });

  it("truncates to the cent without losing one to rounding", () => {
    expect(estimateReceive(4_350_000n, 1)).toBe(4.35);
    expect(estimateReceive(4_359_999n, 1)).toBe(4.35);
    expect(estimateReceive(100_000_000n, spreadRate(0.79, 25))).toBe(79.19);
    expect(estimateReceive(1_000_000n, 26_145.5)).toBe(26_145.5);
    for (let cents = 100; cents < 100_000; cents++) expect(estimateReceive(BigInt(cents) * 10_000n, 1)).toBe(cents / 100);
  });

  it("keys fill stats like the SDK and gates liquidity", () => {
    expect(fillStatsKey("revolut", ["USD", "EUR", "GBP"])).toBe("revolut:EUR+GBP+USD");
    const stats = { "venmo:USD": { fills: 40, medianFillSeconds: 1500 }, "monzo:GBP": { fills: 3, medianFillSeconds: 7200 } };
    expect(etaFromFillStats(stats, "venmo", ["USD"])).toEqual({ seconds: 1500, fills: 40, liquidity: "active", label: "Usually fills in ~25 min" });
    expect(etaFromFillStats(stats, "monzo", ["GBP"]).liquidity).toBe("slow");
    expect(etaFromFillStats(stats, "zelle", ["USD"])).toMatchObject({ liquidity: "unproven", seconds: null });
    expect(formatDuration(30)).toBe("~30 sec");
    expect(formatDuration(3 * 3600)).toBe("~3 hr");
    expect(formatDuration(86_400)).toBe("~1 day");
  });

  it("picks a sensible default currency", () => {
    expect(preferredCurrency(["AUD", "EUR", "GBP", "USD"], "en-GB")).toBe("GBP");
    expect(preferredCurrency(["AUD", "EUR", "GBP", "USD"], "en")).toBe("USD");
    expect(preferredCurrency(["CNY"], "en-US")).toBe("CNY");
    expect(preferredCurrency([], "en-US")).toBeNull();
  });
});

describe("wallet-scoped seller registration", () => {
  it("keeps public reads anonymous and retries only an owner-authorized maker update", async () => {
    const ownerToken = vi.fn(async () => "fixture-token");
    const publicClient = getCashClient();
    const ownerClient = getCashClient(ownerToken);
    const prepare = vi.spyOn(publicClient, "prepare");
    const ownerPrepare = vi.spyOn(spread, "prepareOracleSell").mockResolvedValue(plan());
    const scopedClient = vi.spyOn(spread, "getSellSdkClient");
    try {
      const input = { amount: 2_000_000n, receive: { platform: "revolut", currency: "USD", payee: "rampridge" } } as const;
      const denied = new PeerError({ code: "PAYEE_REGISTRATION_FAILED", message: "owner required", retryable: false, remediation: "" }, { cause: new APIError("forbidden", 403) });
      prepare.mockRejectedValue(denied);
      await expect(publicClient.prepare(input)).rejects.toBe(denied);
      expect(scopedClient).not.toHaveBeenCalled();
      expect(ownerClient.orders).toBe(publicClient.orders);
      await ownerClient.prepare(input);
      expect(scopedClient).toHaveBeenCalledWith(ownerToken);
      expect(ownerPrepare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: input.amount, spreadBps: 0 }));
      prepare.mockRejectedValue(new Error("unavailable"));
      await expect(ownerClient.prepare(input)).rejects.toThrow("unavailable");
      expect(ownerPrepare).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("toSellFlowError", () => {
  it("asks for a corrected handle when the SDK rejects an unknown payee", () => {
    const err = toSellFlowError(new PeerError({ code: "PAYEE_NOT_FOUND", message: "not found", retryable: false, remediation: "correct handle" }));
    expect(err.message).toContain("payment account");
    expect(err.recovery.action).toBe("none");
  });

  it("is stage-aware for wallet failures", () => {
    expect(toSellFlowError(userRejection(), { stage: "send" }).code).toBe("USER_REJECTED");
    expect(toSellFlowError(userRejection(), { stage: "policy", depositId: "d" })).toMatchObject({
      code: "ACCESS_POLICY_CONFIGURATION_FAILED",
      depositId: "d",
    });
    expect(toSellFlowError(new Error("boom"), { stage: "send" }).recovery.action).toBe("reconcile");
    expect(toSellFlowError(new Error("boom"), { stage: "prepare" }).recovery.action).toBe("retry");
    expect(toSellFlowError(cashError("TRANSACTION_SUBMISSION_UNKNOWN")).recovery.action).toBe("reconcile");
    expect(toSellFlowError(cashError("SIGNER_CHAIN_MISMATCH")).recovery.action).toBe("reconnectWallet");
  });

  it("only treats named pre-send wallet errors as proof nothing was broadcast", () => {
    const nested = { name: "TransactionExecutionError", cause: { name: "InsufficientFundsError" } };
    expect(provenNotBroadcast(nested)).toBe("insufficientFunds");
    expect(provenNotBroadcast({ name: "EstimateGasExecutionError" })).toBe("notSent");
    expect(provenNotBroadcast({ name: "WaitForTransactionReceiptTimeoutError" })).toBeNull();
    expect(provenNotBroadcast(new Error("anything"))).toBeNull();
  });

  it("believes a wallet error that says whether its send could have landed", () => {
    const failure = (mayHaveLanded: boolean) =>
      Object.assign(new Error("Requested resource not available."), { name: "WalletError", code: "unknown", mayHaveLanded });
    expect(classifySendFailure(failure(false))).toMatchObject({ kind: "notSent", message: "Requested resource not available." });
    expect(classifySendFailure(failure(true))).toMatchObject({ kind: "unknown" });
    // Without the flag an unrecognised code stays unknown.
    expect(classifySendFailure(Object.assign(new Error("odd"), { code: "unknown" }))).toMatchObject({ kind: "unknown" });
  });
});

describe("persistence", () => {
  it("round-trips the pending record and ignores corrupt or foreign data", () => {
    const storage = memoryStorage();
    const store = createPendingSellStore(storage);
    store.write({
      v: 1,
      owner: OWNER,
      stage: "sending",
      startedAt: 1,
      amount: "100",
      legs: [{ platform: "venmo", currencies: ["USD"] }],
      knownDepositIds: null,
      accessPolicyPaymentMethods: [PAYPAL_METHOD],
      policyTxHashes: {},
    });
    expect(store.read(OWNER.toUpperCase().replace("0X", "0x"))?.amount).toBe("100");
    storage.setItem(`rampridge:sell:pending:${OWNER.toLowerCase()}`, "{not json");
    expect(store.read(OWNER)).toBeNull();
    storage.setItem(`rampridge:sell:pending:${OWNER.toLowerCase()}`, JSON.stringify({ v: 1, owner: "0xsomeoneelse" }));
    expect(store.read(OWNER)).toBeNull();
  });

  it("remembers the last deposit per wallet", () => {
    const storage = memoryStorage();
    rememberLastSellDeposit(OWNER, { depositId: "0xe_3", txHash: null, at: 5 }, storage);
    expect(readLastSellDeposit(OWNER, storage)).toEqual({ depositId: "0xe_3", txHash: null, at: 5 });
    expect(readLastSellDeposit("0x9999999999999999999999999999999999999999", storage)).toBeNull();
  });
});
