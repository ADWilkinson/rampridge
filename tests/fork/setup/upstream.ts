/**
 * Hides the upstream RPC address in text that may be printed. The address usually carries an API key, and
 * anvil and viem repeat it in some errors, sometimes with the host or trailing slash normalised.
 */
export function hideUpstream(text: string, upstream: string): string {
  const secrets = [upstream];
  // An address without a scheme doesn't parse; URL's own error would repeat it.
  if (URL.canParse(upstream)) {
    const { href, pathname, search } = new URL(upstream);
    secrets.push(href, pathname + search);
  }
  return secrets.filter((s) => s.length > 1).reduce((hidden, secret) => hidden.split(secret).join("<upstream>"), text);
}
