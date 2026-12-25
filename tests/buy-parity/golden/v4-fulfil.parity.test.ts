/** Replay a public Wise buyer-TEE payment on the active V4 deployment, without a wallet or an external proof request. */
import { getContracts } from "@zkp2p/sdk";
import { createPublicClient, erc20Abi, getAddress, http, parseAbi, parseEventLogs, toFunctionSelector, toHex, type Hex, type PublicClient, type Address } from "viem";
import { base } from "viem/chains";
import { expect, it, vi } from "vitest";
import type { BuyQuote } from "@/peer/market";
import { fiatToSend } from "@/peer/buy/amounts";
import { USDC_ADDRESS } from "@/config";
import { cancelBuyIntent, decodeSignalCall, fulfillBuyIntent, parseSignaledIntent, readEscrowIntent, reconcileSignal, signalBuyIntent } from "@/peer/buy/chain";
import { clearPeerClients, createPeerClient } from "@/peer/client";
import { createExternalSender, type ChainReader } from "@/wallet/senders";
import { installAttestationMock } from "./lib/attestation";
import { decodeFulfillCalldata, decodeMetadata, decodePaymentProof, decodeSignalCalldata, locateCall, reconstructAttestationResponse } from "./lib/decode";
import { GOLDEN_FORK_URL, GOLDEN_PROXY_URL, refusedMethods, startGoldenFork } from "./lib/fork";

import { coinbaseSmartSender } from "./lib/smart";
import { wiseV4 } from "./lib/v4-fixture";

vi.mock("@/config", async (load) => ({
  ...(await load<typeof import("@/config")>()),
  BASE_RPC_URL: `http://127.0.0.1:${process.env.GOLDEN_FORK_PORT ?? "8553"}`,
}));

const { intentHash, signalHash, fulfilHash, fulfilBlock } = wiseV4;
const receiptAbi = parseAbi([
  "event IntentSignaled(bytes32 indexed intentHash,address indexed escrow,uint256 indexed depositId,bytes32 paymentMethod,address owner,address to,uint256 amount,bytes32 fiatCurrency,uint256 conversionRate,uint256 timestamp,bytes32 groupId,address arbitrator)",
  "event IntentFulfilled(bytes32 indexed intentHash,address indexed fundsTransferredTo,uint256 amount,address releasedBy)",
]);
const { addresses, abis } = getContracts(8453, "production");

it("reads the V4 signal and releases exactly the historical USDC through RampRidge's wallet and fulfilment path", async () => {
  const abi = abis.orchestratorV4;
  if (!abi || !addresses.orchestratorV4) throw new Error("No production OrchestratorV4 deployment");
  const orchestrator = getAddress(addresses.orchestratorV4);
  const archive = createPublicClient({ chain: base, transport: http(GOLDEN_PROXY_URL) });
  const local = createPublicClient({ chain: base, transport: http(GOLDEN_FORK_URL, { retryCount: 0 }) });
  const fork = await startGoldenFork(fulfilBlock - 1);
  const attestations = installAttestationMock([GOLDEN_FORK_URL, GOLDEN_PROXY_URL]);
  clearPeerClients();
  try {
    const [signal, settled, block] = await Promise.all([
      archive.getTransactionReceipt({ hash: signalHash }),
      archive.getTransactionReceipt({ hash: fulfilHash }),
      archive.getBlock({ blockNumber: BigInt(fulfilBlock) }),
    ]);
    const signaledEvent = parseEventLogs({ abi: receiptAbi, logs: signal.logs, eventName: "IntentSignaled" }).find(
      (event) => getAddress(event.address) === orchestrator && event.args.intentHash === intentHash,
    );
    const fulfilledEvent = parseEventLogs({ abi: receiptAbi, logs: settled.logs, eventName: "IntentFulfilled" }).find(
      (event) => getAddress(event.address) === orchestrator && event.args.intentHash === intentHash,
    );
    if (!signaledEvent || !fulfilledEvent) throw new Error("Missing historical V4 events");
    const { owner, depositId, amount } = signaledEvent.args;
    const parsed = parseSignaledIntent(signal.logs, owner, { depositId, orchestrator });
    expect(parsed).toMatchObject({ intentHash, depositId, amount, orchestrator });
    const signalFn = abi.find((entry) => entry.type === "function" && entry.name === "signalIntent");
    if (signalFn?.type !== "function") throw new Error("Missing V4 signalIntent ABI");
    const signalCall = await locateCall(fork.mainnet, signalHash, orchestrator, toFunctionSelector(signalFn), () => true);
    const signalParams = decodeSignalCalldata(abi, signalCall.input).args;
    expect(signalParams.depositId).toBe(depositId);
    expect(decodeSignalCall(signalCall.input)).toEqual({
      referralFees: signalParams.referralFees,
      signatureExpiresAt: Number(signalParams.signatureExpiration) * 1000,
    });

    const release = await locateCall(fork.mainnet, fulfilHash, orchestrator, "0xbfc8c7e2", (input) =>
      decodeFulfillCalldata(abi, input).args.intentHash === intentHash,
    );
    const recorded = decodeFulfillCalldata(abi, release.input);
    const attestation = decodePaymentProof(recorded.args.paymentProof);
    expect(decodeMetadata(attestation.metadata)?.source).toBe("buyer-tee");
    const method = { platform: "wise", actionType: "transfer_wise" };
    attestations.arm(reconstructAttestationResponse(recorded.args, method, toHex(0, { size: 32 })));
    const sender = createExternalSender(
      release.from,
      { getProvider: async () => ({ request: ({ method, params }) => local.request({ method: method as never, params: params as never }) }), switchToBase: async () => undefined },
      { reader: local as unknown as ChainReader, getAuthorizationToken: async () => null, receiptTimeoutMs: 45_000 },
    );
    await fork.fork("anvil_setBalance", [release.from, "0xde0b6b3a7640000"]);
    await fork.fork("evm_setNextBlockTimestamp", [Number(block.timestamp)]);
    const recipient = getAddress(fulfilledEvent.args.fundsTransferredTo);
    const balance = (who: Address) => local.readContract({ address: USDC_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: [who] });
    const before = await balance(recipient);
    const pending = await fork.snapshot();
    const proof = {
      proofType: "buyerTee" as const, encryptedSessionMaterial: "fixture", params: {}, actionPlatform: method.platform, actionType: method.actionType,
    };
    const result = await fulfillBuyIntent(createPeerClient({ sender }), sender, intentHash, orchestrator, proof);
    const receipt = await local.getTransactionReceipt({ hash: result.txHash });
    expect(receipt.status).toBe("success");
    expect(fulfilledEvent.args.amount).toBe(wiseV4.net);
    expect(result.released).toBe(fulfilledEvent.args.amount);
    expect(await balance(recipient) - before).toBe(result.released);
    expect(attestations.requests.map((request) => request.path)).toEqual(["/buyer/verify/wise/transfer_wise"]);
    const submitted = await local.getTransaction({ hash: receipt.transactionHash });
    expect(getAddress(submitted.to!)).toBe(orchestrator);
    expect(decodeFulfillCalldata(abi, submitted.input).canonical).toBe(recorded.canonical);
    await fork.revert(pending);
    const smart = await coinbaseSmartSender(local as PublicClient, fork.fork);
    const bySmartWallet = await fulfillBuyIntent(createPeerClient({ sender: smart.sender }), smart.sender, intentHash, orchestrator, proof);
    expect(smart.batches).toHaveLength(1);
    expect(smart.batches[0]).toHaveLength(1);
    expect(bySmartWallet.txHash).toBe(smart.bundleTxs[0]);
    // The archived recipient is fixed. A different smart wallet can submit its proof,
    // but must never report someone else's credit as its own payout.
    expect(smart.sender.address.toLowerCase()).not.toBe(recipient.toLowerCase());
    expect(bySmartWallet.released).toBeNull();
    expect(bySmartWallet.payout?.state).toBe("checking");
    expect(await balance(recipient) - before).toBe(wiseV4.net);
    expect(refusedMethods).toEqual([]);
  } finally {
    clearPeerClients();
    attestations.restore();
    await fork.stop();
  }
});

it("submits the exact archived V4 reservation, recovers a lost receipt and cancels the order on the fork", async () => {
  const abi = abis.orchestratorV4;
  if (!abi || !addresses.orchestratorV4) throw new Error("No production OrchestratorV4 deployment");
  const orchestrator = getAddress(addresses.orchestratorV4);
  const local = createPublicClient({ chain: base, transport: http(GOLDEN_FORK_URL, { retryCount: 0 }) });
  const mainnet = createPublicClient({ chain: base, transport: http(GOLDEN_PROXY_URL) });
  const fork = await startGoldenFork(fulfilBlock - 1);
  const original = globalThis.fetch;
  clearPeerClients();
  try {
    const stored = await local.readContract({ address: orchestrator, abi, functionName: "getIntent", args: [intentHash] }) as { payeeId: Hex };
    const receipt = await mainnet.getTransactionReceipt({ hash: signalHash });
    const block = await mainnet.getBlock({ blockNumber: receipt.blockNumber });
    const signalFn = abi.find((e) => e.type === "function" && e.name === "signalIntent");
    if (signalFn?.type !== "function") throw new Error("Missing signal ABI");
    const historical = await locateCall(fork.mainnet, signalHash, orchestrator, toFunctionSelector(signalFn), () => true);
    const decoded = decodeSignalCalldata(abi, historical.input);
    const signal = decoded.args as typeof decoded.args & { payerCommitment: Hex };
    expect(getAddress(signal.to)).toBe(historical.from);
    await fork.resetTo(Number(receipt.blockNumber) - 1);
    await fork.fork("anvil_setBalance", [historical.from, toHex(10n ** 18n)]);
    await fork.fork("evm_setNextBlockTimestamp", [Number(block.timestamp)]);
    const sender = createExternalSender(historical.from, {
      getProvider: async () => ({ request: ({ method, params }) => local.request({ method: method as never, params: params as never }) }),
      switchToBase: async () => undefined,
    }, { reader: local as unknown as ChainReader, getAuthorizationToken: async () => null });
    const peer = createPeerClient({ sender });
    const gross = signal.amount;
    const quote: BuyQuote = {
      id: String(signal.depositId), depositId: String(signal.depositId), escrow: signal.escrow, platform: "wise", currency: "EUR",
      fiatAmount: fiatToSend(gross, signal.conversionRate, "EUR"), usdcAmount: wiseV4.net, signalAmount: gross, rate: signal.conversionRate,
      payeeHandle: null, payeeDetailsHash: stored.payeeId, seller: null, fees: { service: gross - wiseV4.net, serviceBps: null, manager: 0n, referrer: 0n, referrerBps: null, total: gross - wiseV4.net },
      sellerAutomatedRelease: false, successRateBps: null, expiresAt: Number(signal.signatureExpiration) * 1000, raw: {} as BuyQuote["raw"],
    };
    let gateCalls = 0;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin === "https://api.zkp2p.xyz" && url.pathname === "/v3/sign") {
        const requested = JSON.parse(String(init?.body));
        expect(getAddress(requested.callerAddress)).toBe(historical.from);
        expect(requested.depositId).toBe(quote.depositId);
        expect(requested.amount).toBe(String(gross));
        gateCalls++;
        return Response.json({ success: true, responseObject: {
          signedIntent: signal.gatingServiceSignature,
          intentData: { signatureExpiration: String(signal.signatureExpiration), payerCommitment: signal.payerCommitment,
            referralFees: signal.referralFees.map(({ recipient, fee }) => ({ recipient, fee: String(fee) })) },
        } });
      }
      return original(input, init);
    };
    const nonce = await local.getTransactionCount({ address: historical.from });
    await expect(signalBuyIntent(peer, sender, { ...quote, usdcAmount: wiseV4.net + 1n })).rejects.toMatchObject({ code: "rate_changed" });
    expect(await local.getTransactionCount({ address: historical.from })).toBe(nonce);
    expect(await readEscrowIntent(peer, quote.escrow, quote.depositId, intentHash)).toEqual({ open: false });
    const placed = await signalBuyIntent(peer, sender, quote);
    expect(gateCalls).toBe(2);
    expect(placed.intentHash).toBe(intentHash);
    expect(placed.orchestrator).toBe(orchestrator);
    const sent = await local.getTransaction({ hash: placed.txHash! });
    expect(decodeSignalCalldata(abi, sent.input).canonical).toBe(decoded.canonical);
    const recovered = await reconcileSignal(peer, historical.from, quote, {
      txHash: null, orchestrator, sentAt: Number(block.timestamp) * 1000, signatureExpiresAt: quote.expiresAt,
    }, { timeoutMs: 1000, intervalMs: 1, sleep: async () => {}, now: Date.now });
    expect(recovered).toMatchObject({ kind: "found", signal: { intentHash } });
    expect(await readEscrowIntent(peer, quote.escrow, quote.depositId, intentHash)).toMatchObject({ open: true });
    const cancelled = await cancelBuyIntent(peer, sender, intentHash, orchestrator);
    expect((await local.getTransactionReceipt({ hash: cancelled })).status).toBe("success");
    expect(await readEscrowIntent(peer, quote.escrow, quote.depositId, intentHash)).toEqual({ open: false });
    expect(refusedMethods).toEqual([]);
  } finally {
    globalThis.fetch = original;
    clearPeerClients();
    await fork.stop();
  }
});
