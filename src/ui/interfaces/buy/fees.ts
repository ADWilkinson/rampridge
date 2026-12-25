import { formatUsdc } from "@/peer/format";
import type { BuyOrder } from "@/peer/buy";
import type { BuyQuoteFees } from "@/peer/market";

const usdc = (value: bigint) => `${formatUsdc(value, { rounding: "ceil" })} USDC`;

/**
 * The fee on a buy, and who takes it, in one sentence: "Peer takes a 2.95 USDC
 * fee, already out of the USDC you receive, and may share part of it with
 * RampRidge." Peer's part is the total less everybody else's, so a seller's
 * rate-manager fee is never presented as Peer's. A fee rounds up, so the
 * sentence never claims less than is taken.
 *
 * A quote doesn't say who Peer pays out of its fee. For sellers listed with
 * the TOFIAT code Peer signs a share of it to RampRidge's own wallet
 * (`duplicatesReferrerLeg` in src/peer/buy/chain.ts), hence "may share".
 */
export function feeSentence(fees: BuyQuoteFees): string {
  const ours = fees.referrer > 0n ? fees.referrer : 0n;
  const manager = fees.manager > 0n ? fees.manager : 0n;
  const referral = fees.takerReferral ?? 0n;
  const peer = fees.total - ours - manager - referral;

  const takers: [string, bigint][] = [
    ["Peer", peer],
    ["the seller's rate manager", manager],
    ["a referrer", referral],
    ["RampRidge", ours],
  ];
  const parts = takers.filter(([, fee]) => fee > 0n).map(([who, fee], i) => (i === 0 ? `${who} takes a ${usdc(fee)} fee` : `${who} takes ${usdc(fee)}`));
  // Peer may leave the fee fields out of a quote, so nothing here says there is no fee.
  if (!parts.length) return "Any fee is already out of the USDC you receive.";

  const list = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}`;
  const shared = peer > 0n && ours === 0n ? `, and ${parts.length === 1 ? "may share part of it" : "Peer may share part of its fee"} with RampRidge` : "";
  const text = `${list}, already out of the USDC you receive${shared}.`;
  return text[0]!.toUpperCase() + text.slice(1);
}

/**
 * The sentence for a finished order, or null when its fees aren't on record or
 * no longer fit: a payment that came up short releases less USDC and pays a
 * smaller fee than the one quoted.
 */
export function finishedFeeSentence(order: Pick<BuyOrder, "fees" | "usdcExpected">, received: bigint): string | null {
  const short = order.usdcExpected - received >= 10_000n; // a cent
  return order.fees && !short ? feeSentence(order.fees) : null;
}
