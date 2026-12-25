import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setup } from "./global";

const KEY = "not-a-real-key";

let server: Server | undefined;

/** Stands in for a running anvil whose re-fork fails with `error`. */
async function anvilThatCannotReset(error: string): Promise<string> {
  const results: Record<string, unknown> = {
    eth_chainId: { result: "0x2105" },
    web3_clientVersion: { result: "anvil/v1.0.0" },
    anvil_reset: { error: { code: -32603, message: error } },
  };
  const node = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const { method } = JSON.parse(body) as { method: string };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, ...(results[method] as object) }));
    });
  });
  server = node;
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(node.address() as AddressInfo).port}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
  server?.close();
  server = undefined;
});

describe("fork setup", () => {
  it.each([
    ["as given", `https://base.example/v2/${KEY}`, `https://base.example/v2/${KEY}`],
    ["normalised", `https://Base.Example/v2/${KEY}`, `https://base.example/v2/${KEY}`],
    ["in the query", `https://base.example?key=${KEY}`, `https://base.example/?key=${KEY}`],
    ["without a scheme", `base.example/v2/${KEY}`, `base.example/v2/${KEY}`],
  ])("never repeats the upstream key when a re-fork fails (%s)", async (_, upstream, echoed) => {
    vi.stubEnv("FORK_RPC_URL", await anvilThatCannotReset(`error sending request for url (${echoed})`));
    vi.stubEnv("FORK_UPSTREAM_RPC_URL", upstream);
    vi.stubEnv("FORK_KEEP_STATE", undefined);
    // Vitest prints an error's own fields too, so look at the whole of it.
    const failure = await setup().then(
      () => "",
      (e: unknown) => inspect(e),
    );
    expect(failure).toContain("anvil_reset failed: error sending request for url (<upstream>)");
    expect(failure).not.toContain(KEY);
  });
});
