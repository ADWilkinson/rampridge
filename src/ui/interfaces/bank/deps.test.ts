import { APIError, PeerError } from "@zkp2p/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getCashClient } from "@/peer/sell";
import type { SellerClient } from "@/peer/sell/sdk";
import * as spread from "@/peer/sell/spread";
import { BankDepsProvider, useCashClient } from "./deps";

const LISTING = { amount: 2_000_000n, receive: { platform: "revolut", currency: "GBP", payee: "zezima" } } as const;

function clientFor(seller?: Parameters<typeof useCashClient>[0], cashClient?: SellerClient): SellerClient {
  let client: SellerClient | undefined;
  const Probe = () => {
    client = useCashClient(seller);
    return null;
  };
  renderToStaticMarkup(createElement(BankDepsProvider, { value: cashClient ? { cashClient } : {} }, createElement(Probe)));
  return client!;
}

afterEach(() => vi.restoreAllMocks());

describe("the sell window's Peer client", () => {
  it("tries again as the wallet's owner when Peer lets only the owner register a handle", async () => {
    const ownerOnly = new PeerError({ code: "PAYEE_REGISTRATION_FAILED", message: "owner required", retryable: false, remediation: "" }, { cause: new APIError("forbidden", 403) });
    vi.spyOn(getCashClient(), "prepare").mockRejectedValue(ownerOnly);
    const plan = {} as Awaited<ReturnType<typeof spread.prepareOracleSell>>;
    vi.spyOn(spread, "prepareOracleSell").mockResolvedValue(plan);
    const asOwner = vi.spyOn(spread, "getSellSdkClient");
    const getAuthorizationToken = async () => "login-token";

    await expect(clientFor().prepare(LISTING)).rejects.toBe(ownerOnly);
    expect(asOwner).not.toHaveBeenCalled();
    await expect(clientFor({ getAuthorizationToken }).prepare(LISTING)).resolves.toBe(plan);
    expect(asOwner).toHaveBeenCalledWith(getAuthorizationToken);
  });

  it("still uses the harness's client when there is one", () => {
    const fake = {} as SellerClient;
    expect(clientFor({ getAuthorizationToken: async () => null }, fake)).toBe(fake);
  });
});
