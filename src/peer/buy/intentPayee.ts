import type { GetPayeeDetailsResponse } from "@zkp2p/sdk";
import { PEER_API_URL } from "@/config";
import type { TxSender } from "@/wallet/types";
import { PEER_API_TIMEOUT_MS } from "../client";
import { alipayPid } from "../platforms";
import type { PayeeRecord } from "./chain";
import type { BuyOrder } from "./types";

/**
 * Peer SDK 0.17's buy.payment() endpoint. Read the full response so Revolut
 * business accounts and Alipay payment codes retain their special handling.
 * Only the payer's active intent can unlock these details.
 */
export async function readIntentPayee(order: BuyOrder, sender: TxSender | null): Promise<PayeeRecord | null> {
  if (order.status !== "active" || !sender?.getAuthorizationToken || sender.address.toLowerCase() !== order.owner.toLowerCase()) return null;
  if (!/^0x[0-9a-f]{64}$/i.test(order.intentHash)) return null;
  try {
    const token = await sender.getAuthorizationToken();
    if (!token) return null;
    const response = await fetch(`${PEER_API_URL}/v2/makers/intent/${order.intentHash}`, {
      headers: { Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(PEER_API_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data: GetPayeeDetailsResponse = await response.json();
    const maker = data.responseObject;
    if (!data.success || maker?.processorName?.toLowerCase() !== order.platform || maker.hashedOnchainId?.toLowerCase() !== order.payeeDetailsHash.toLowerCase()) return null;
    const handle = maker.offchainId?.trim();
    if (!handle || /[*•]{2,}/.test(handle) || /^(?:[<[(]?(?:redacted|hidden|masked)[>\])]?|null|undefined|n\/a)$/i.test(handle)) return null;
    const profile = maker.metadata?.profileType || (("isBusiness" in maker && maker.isBusiness === true) ? "BUSINESS" : "");
    const recipientId = order.platform === "alipay" ? alipayPid(maker.metadata) : null;
    return { handle, business: String(profile).trim().toUpperCase() === "BUSINESS", ...(recipientId ? { recipientId } : {}) };
  } catch {
    // Auth and network failures keep verification, retry and cancellation available.
    return null;
  }
}
