import type { SellFill } from "@zkp2p/sdk";

/** Expiry is in unix seconds. A signalled fill with no published expiry remains locked. */
export function isFillLive(fill: Pick<SellFill, "status" | "isExpired" | "expiresAt">, nowSeconds: number): boolean {
  return fill.status === "SIGNALED" && fill.isExpired !== true && (fill.expiresAt === undefined || fill.expiresAt > nowSeconds);
}
