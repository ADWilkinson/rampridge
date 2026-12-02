/** Today's public Curator quote and admission boundary. Authorized reservations are replayed in the V4 suite. */
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPeerClient } from "@/peer/client";
import { signalBuyIntent } from "@/peer/buy/chain";
import { toBuyError } from "@/peer/buy/errors";
import { BUY_PLATFORMS } from "@/peer/platforms";
import { fillableQuotes } from "./helpers/buy";
import { randomAddress, setEthBalance } from "./helpers/anvil";
import { clearRecordedRequests, ESCROW, installOffchain, recordedRequests, uninstallOffchain } from "./helpers/offchain";
import { eoaSender } from "./helpers/senders";

beforeAll(installOffchain);
afterAll(uninstallOffchain);

test("public quotes are eligible and anonymous gating stops before a wallet call", async () => {
  const buyer = randomAddress();
  await setEthBalance(buyer, "1");
  const sender = eoaSender(buyer);
  const peer = createPeerClient({ sender });
  clearRecordedRequests();
  const { quotes } = await fillableQuotes(peer, buyer);
  expect(quotes.length).toBeGreaterThan(0);
  const request = recordedRequests((r) => r.method === "POST" && r.url.includes("/v3/quote/exact-fiat"))[0];
  expect(request?.served).toBe("network");
  expect(request?.body).toMatchObject({ mode: "eligible", user: buyer.toLowerCase(), recipient: buyer.toLowerCase(),
    destinationChainId: 8453, escrowAddresses: [ESCROW] });
  expect(request?.body).not.toHaveProperty("referralFees");
  for (const quote of quotes) {
    expect(BUY_PLATFORMS[quote.platform].live).toBe(true);
    expect(quote.fees.referrer).toBe(0n);
    expect(quote.usdcAmount).toBe(quote.signalAmount - quote.fees.total);
    expect(quote.raw.disputeProtectionRequiresStake).toBe(false);
    expect(quote.raw.whitelistEnabled).toBe(false);
  }
  const send = sender.sendCalls;
  let sends = 0;
  sender.sendCalls = async (...args) => { sends++; return send(...args); };
  const error = await signalBuyIntent(peer, sender, quotes[0]!).catch((e: unknown) => e);
  expect(error).toMatchObject({ status: 401 });
  expect(toBuyError(error, { stage: "signal" }).message).toMatch(/sign in|log in|identity/i);
  expect(sends).toBe(0);
});
