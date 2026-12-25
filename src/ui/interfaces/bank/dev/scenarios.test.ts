import { describe, expect, it } from "vitest";
import { checkPayee, findPlatform, normalizePayee, sellCapabilities } from "@/peer/sell";
import { FakeWorld, createFakeCashClient } from "./fakes";
import { SCENARIOS, scenarioAddress } from "./scenarios";

const cash = createFakeCashClient(
  new FakeWorld({ address: scenarioAddress("test"), kind: "smart", sponsored: true, usdc: 0n, eth: 0n, orders: [], ordersMode: "ok", sendDelayMs: 0, sendFailure: null }),
);
const caps = sellCapabilities(cash);
const drafted = SCENARIOS.flatMap((s) => (s.draft?.legs ?? []).map((leg) => ({ id: s.id, leg, platform: findPlatform(caps, leg.platform) })));

describe("bank harness scenarios", () => {
  it.each(drafted)("$id drafts a payout the app offers ($leg.platform)", ({ leg, platform }) => {
    expect(platform?.currencies).toEqual(expect.arrayContaining(leg.currencies));
    expect(normalizePayee(leg.platform, leg.payee).ok).toBe(true);
  });

  it.each(drafted.filter(({ id }) => id.startsWith("sell-verify")))("$id drafts a handle the app can register", async ({ leg, platform }) => {
    expect(platform?.registration).toBe("peerExtensionIdentity");
    const check = await checkPayee(cash, { ...leg, requiresIdentityAttestation: true });
    expect(check.kind).toBe("needsIdentityAttestation");
  });
});
