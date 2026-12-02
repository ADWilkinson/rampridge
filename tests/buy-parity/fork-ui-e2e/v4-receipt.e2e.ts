/** A real browser recovers an archived V4 order and settles it on an isolated fork with its original public proof. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getContracts, getCurrencyCodeFromHash } from "@zkp2p/sdk";
import { createPublicClient, erc20Abi, formatUnits, getAddress, http, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey } from "viem/accounts";
import { base } from "viem/chains";
import { expect, it } from "vitest";
import { fiatToSend } from "@/peer/buy/amounts";
import { serializeOrder, storageKey } from "@/peer/buy/storage";
import { isFiatCode } from "@/peer/platforms";
import { decodeFulfillCalldata, locateCall, reconstructAttestationResponse } from "../golden/lib/decode";
import { GOLDEN_FORK_URL, GOLDEN_PROXY_URL, refusedMethods, startGoldenFork } from "../golden/lib/fork";
import { wiseV4 } from "../golden/lib/v4-fixture";
import { DESKTOP, launchChrome, removeProfiles, type Page } from "./helpers/cdp";
import { harnessUrl, loadHarness, pickIndexAndVerify, Recorder, snapshot, waitForOutcome } from "./helpers/flows";
import { ViteServer } from "./helpers/vite";

it("recovers the V4 Wise order, verifies the selected payment in the UI and displays the USDC released by the fork", async () => {
  const { addresses, abis } = getContracts(8453, "production");
  const abi = abis.orchestratorV4;
  if (!abi || !addresses.orchestratorV4) throw new Error("Missing OrchestratorV4");
  const orchestrator = getAddress(addresses.orchestratorV4);
  const fork = await startGoldenFork(wiseV4.fulfilBlock - 1);
  const vite = new ViteServer(5296, { VITE_BASE_RPC_URL: GOLDEN_FORK_URL, E2E_WITNESS_KEY: generatePrivateKey() }, fileURLToPath(new URL("../../..", import.meta.url)));
  let page: Page | undefined;
  try {
    const local = createPublicClient({ chain: base, transport: http(GOLDEN_FORK_URL) });
    const mainnet = createPublicClient({ chain: base, transport: http(GOLDEN_PROXY_URL) });
    const { intentHash } = wiseV4;
    const historical = await locateCall(fork.mainnet, wiseV4.fulfilHash, orchestrator, "0xbfc8c7e2", (input) => decodeFulfillCalldata(abi, input).args.intentHash === intentHash);
    const call = decodeFulfillCalldata(abi, historical.input);
    const attestation = reconstructAttestationResponse(call.args, { platform: "wise", actionType: "transfer_wise" }, toHex(0, { size: 32 }));
    const { timestamp } = await mainnet.getBlock({ blockNumber: BigInt(wiseV4.fulfilBlock) });
    const intent = await local.readContract({ address: orchestrator, abi, functionName: "getIntent", args: [intentHash] }) as {
      owner: Address; to: Address; depositId: bigint; escrow: Address; fiatCurrency: Hex; payeeId: Hex; timestamp: bigint; conversionRate: bigint; amount: bigint;
    };
    const currency = getCurrencyCodeFromHash(intent.fiatCurrency);
    if (!currency || !isFiatCode(currency)) throw new Error("Unsupported currency in V4 fixture");
    const units = fiatToSend(intent.amount, intent.conversionRate, currency);
    const shown = Number(formatUnits(units, 6)).toFixed(2);
    const saved = serializeOrder({
      owner: intent.owner, escrow: intent.escrow, depositId: String(intent.depositId), orchestrator, intentHash,
      platform: "wise", currency, usdcGross: intent.amount, usdcExpected: intent.amount, rate: intent.conversionRate,
      fiatToSend: units, fiatToSendText: shown, payeeHandle: null, payeeDetailsHash: intent.payeeId, verifyMethodId: null, memo: null,
      signaledAt: Number(intent.timestamp) * 1_000, expiresAt: (Number(timestamp) + 60) * 1_000,
      signalTxHash: wiseV4.signalHash, status: "active", fees: null, paidClaimedAt: Number(timestamp) * 1_000 - 500,
    });
    const usdcBalance = () => local.readContract({ address: addresses.usdc as Address, abi: erc20Abi, functionName: "balanceOf", args: [intent.to] });
    const before = await usdcBalance();
    await fork.fork("anvil_setBalance", [intent.owner, toHex(10n ** 18n)]);
    await fork.fork("evm_setNextBlockTimestamp", [Number(timestamp)]);
    await vite.start();
    const dir = join(tmpdir(), "rampridge-buy-e2e");
    page = await launchChrome(join(dir, "profiles"), 9651);
    await page.viewport(DESKTOP);
    const rec = new Recorder(join(dir, "shots"), "v4-wise", DESKTOP);
    // The fixture supplies the historical attestor response to the same local URL as the standard UI harness.
    // The SDK receives a synthetic extension message with a single display row; no bank account is involved.
    const script = `
      localStorage.setItem(${JSON.stringify(storageKey(intent.owner))}, ${JSON.stringify(saved)});
      const passthrough = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.origin === location.origin && url.pathname === '/__e2e/attest/buyer/verify/wise/transfer_wise') {
          const body = JSON.parse(init.body);
          if (body.intent.intentHash !== ${JSON.stringify(intentHash)}) throw new Error('Different intent submitted to replay');
          return Response.json(${JSON.stringify(attestation)});
        }
        return passthrough(input, init);
      };
      window.addEventListener('message', (event) => {
        const req = event.data;
        if (event.source !== window || req?.type !== 'open_new_tab' || req.platform !== 'wise') return;
        event.stopImmediatePropagation();
        window.postMessage({
          type: 'metadata_messages_response', status: 'loaded', requestId: 'v4-replay', platform: 'wise', expiresAt: Date.now() + 300_000,
          metadata: [{ hidden: false, originalIndex: 0, params: {}, amount: ${JSON.stringify(shown + " " + currency)}, recipient: 'Test recipient' }],
          buyerTeeCapture: { encryptedSessionMaterial: 'historical-fixture' }
        }, location.origin);
      });
    `;
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: script });
    await loadHarness(page, harnessUrl(vite.url, { buyer: intent.owner, clock: Number(timestamp) * 1_000 - Date.now(), open: "verify" }));
    expect((await snapshot(page)).order?.intentHash).toBe(intentHash);
    await page.click("Verify with Peer");
    await page.waitFor("window.__e2e.state().step === 'selectPayment' || window.__e2e.state().step === 'error'", 30_000, "payment list");
    expect((await snapshot(page)).error).toBeNull();
    await pickIndexAndVerify(page, rec, 0);
    const done = await waitForOutcome(page, rec);
    expect(done.error).toBeNull();
    expect(done.completion?.usdcReceived).toBe(String(wiseV4.net));
    expect(await usdcBalance() - before).toBe(wiseV4.net);
    expect(await page.eval("window.__e2e.sender.sent.length")).toBe(1);
    expect(await page.eval("window.__e2e.guard.blocked")).toEqual([]);
    expect(await page.uiText()).toMatch(/congratulations/i);
    expect(refusedMethods).toEqual([]);
  } finally {
    await page?.close();
    await vite.stop();
    await fork.stop();
    removeProfiles();
  }
});
