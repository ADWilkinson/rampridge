/** Live unauthenticated quote and handoff through the real exchange UI. */
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generatePrivateKey } from "viem/accounts";
import { expect, test } from "vitest";
import { DESKTOP, PHONE, launchChrome, removeProfiles, type Page } from "./helpers/cdp";
import { Fork, randomAddress } from "./helpers/fork";
import { harnessUrl, loadHarness, Recorder, requestQuote, snapshot } from "./helpers/flows";
import { ViteServer } from "./helpers/vite";

test.each([DESKTOP, PHONE])("a signed-out buyer on $name can review a live quote and cannot place an order", async (viewport) => {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const fork = new Fork(8551);
  const dir = join(tmpdir(), "rampridge-buy-e2e");
  const vite = new ViteServer(5291, { VITE_BASE_RPC_URL: fork.url, E2E_WITNESS_KEY: generatePrivateKey() }, root);
  let page: Page | undefined;
  try {
    await fork.start();
    await vite.start();
    const buyer = randomAddress();
    await fork.setEth(buyer, "0.05");
    const profiles = join(dir, "profiles");
    mkdirSync(profiles, { recursive: true });
    page = await launchChrome(profiles, 9567);
    await page.viewport(viewport);
    await loadHarness(page, harnessUrl(vite.url, { buyer }));
    const quoted = await requestQuote(page, new Recorder(join(dir, "shots"), "signed-out", viewport), { decreaseBy10: 8 });
    expect(quoted.quotes[0]?.platform).toBe("revolut");
    expect(BigInt(quoted.quotes[0]!.usdcAmount)).toBeGreaterThan(0n);
    await page.click("Confirm offer");
    await page.waitFor("window.__e2e.state().step === 'error'", 45_000, "sign-in required");
    const stopped = await snapshot(page);
    expect(stopped.order).toBe(null);
    expect(stopped.error?.code).toBe("not_connected");
    expect(stopped.error?.message).toMatch(/sign in|log in|identity|verify|authentication|authorization/i);
    expect(await page.eval("window.__e2e.sender.sent.length")).toBe(0);
    expect(await page.eval("window.__e2e.guard.attestation.length")).toBe(0);
    expect(await page.eval("window.__e2e.guard.blocked")).toEqual([]);
  } finally {
    await page?.close();
    await vite.stop();
    await fork.stop();
    removeProfiles();
  }
});
