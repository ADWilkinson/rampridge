import {
  createPeer, isPeerError, type PeerOptions, type PeerSell, type SellPrepareResult,
} from "@zkp2p/sdk";
import { isCashError as isLegacyError } from "@zkp2p/cash";
import type { Hex } from "viem";
import { canListSellPlatform } from "./platformPolicy";

export type PrepareResult = SellPrepareResult & { accessPolicyRequired: boolean; accessPolicyPaymentMethods: Hex[] };
export type SellerClient = Pick<PeerSell, "capabilities" | "estimate" | "fillStats" | "order" | "orders" | "watch" | "buyer" | "prepareWithdraw" | "prepareTopUp" | "finalizePrepared"> & {
  prepare(input: Parameters<PeerSell["prepare"]>[0]): Promise<PrepareResult>;
};
export const isSellerError = (err: unknown) => isPeerError(err) || isLegacyError(err);

export function createSellerClient(options: PeerOptions): SellerClient {
  const sell = createPeer(options).sell;
  return {
    ...sell,
    async prepare(input) {
      const legs = Array.isArray(input.receive) ? input.receive : [input.receive];
      if (legs.some(leg => !canListSellPlatform(leg.platform))) throw new Error("Peer retired merchant-only enrollment for this payout platform.");
      return { ...await sell.prepare(input), accessPolicyRequired: false, accessPolicyPaymentMethods: [] };
    },
  };
}
