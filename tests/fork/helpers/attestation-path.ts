/** Map supported Peer attestation transports to the same local test service. */
export function forkAttestationPath(url: URL): string | null {
  switch (url.origin) {
    case "https://attestation-service.zkp2p.xyz":
    case "https://attestation-service-staging.zkp2p.xyz":
    case "https://attestation-proxy.zkp2p.xyz":
    case "https://attestation-service-proxy.up.railway.app":
      return url.pathname;
    case "https://api-staging.zkp2p.xyz":
      if (url.pathname === "/attestation") return "/";
      return url.pathname.startsWith("/attestation/") ? url.pathname.slice("/attestation".length) : null;
    default:
      return null;
  }
}
