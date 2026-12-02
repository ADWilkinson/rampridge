/** These listings historically required a Peer Pay merchant group. V4 retired enrollment. */
export function canListSellPlatform(platform: string): boolean {
  return !["venmo", "paypal"].includes(platform.toLowerCase());
}
