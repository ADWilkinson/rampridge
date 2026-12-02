import { afterEach, describe, expect, it, vi } from "vitest";
import { readIntentPayee } from "../intentPayee";
import { BUYER, fakeSender, INTENT_HASH, PAYEE_HASH, storedOrder } from "./helpers";

const order = storedOrder({ platform: "revolut", owner: BUYER, intentHash: INTENT_HASH, payeeDetailsHash: PAYEE_HASH });
const sender = { ...fakeSender(vi.fn()), getAuthorizationToken: vi.fn(async () => "test-only") };
const fields = { processorName: "revolut", hashedOnchainId: PAYEE_HASH, offchainId: "sample-payee", metadata: { profileType: "BUSINESS" } };

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("private intent payee", () => {
  it("reveals an active order only through its authenticated intent and keeps business routing", async () => {
    const fetcher = vi.fn(async () => Response.json({ success: true, responseObject: fields }));
    vi.stubGlobal("fetch", fetcher);
    expect(await readIntentPayee(order, sender)).toEqual({ handle: "sample-payee", business: true });
    expect(fetcher).toHaveBeenCalledWith(`https://api.zkp2p.xyz/v2/makers/intent/${INTENT_HASH}`, expect.objectContaining({
      cache: "no-store", redirect: "error", headers: { Authorization: "Bearer test-only" },
    }));
  });

  it("never queries details for another wallet, a closed order, or a logged-out session", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await readIntentPayee({ ...order, owner: "0x0000000000000000000000000000000000000001" }, sender)).toBeNull();
    expect(await readIntentPayee({ ...order, status: "cancelled" }, sender)).toBeNull();
    expect(await readIntentPayee(order, null)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(sender.getAuthorizationToken).not.toHaveBeenCalled();
  });

  it.each([{ offchainId: "[redacted]" }, { offchainId: "sam***@email.example" }, { offchainId: "<hidden>" }, { processorName: "wise" }, { hashedOnchainId: INTENT_HASH }])("withholds mismatched or redacted instructions", async (changes) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, responseObject: { ...fields, ...changes } })));
    expect(await readIntentPayee(order, sender)).toBeNull();
  });

  it("keeps authorization failures recoverable", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 })).mockResolvedValueOnce(Response.json({ success: true, responseObject: fields }));
    vi.stubGlobal("fetch", fetcher);
    expect(await readIntentPayee(order, sender)).toBeNull();
    expect((await readIntentPayee(order, sender))?.handle).toBe("sample-payee");
  });
});
