/** Test doubles for handler tests: deps over MemoryDb and a scripted chain. Never imported by functions. */

import { getContracts, resolveFiatCurrencyBytes32, resolvePaymentMethodHash } from "@zkp2p/sdk";
import { encodeAbiParameters, encodeEventTopics, erc20Abi } from "viem";
import type { Abi, AbiEvent, Hex } from "viem";
import { FALLBACK_WORLD_RULES } from "../../shared/world.js";
import { peerContracts } from "./chain.js";
import type { ChainGateway, DepositRead, ReceiptLog, ReceiptRead } from "./chain.js";
import type { ApiDeps } from "./deps.js";
import type { TableFetcher } from "./market.js";
import { MemoryDb } from "./memoryDb.js";

export const TEST_SECRET = new TextEncoder().encode("test-session-secret-at-least-32-bytes-long");
export const TEST_CRON_SECRET = "cron-secret-for-tests";

function fakeChain(): ChainGateway {
  return {
    contracts: peerContracts(),
    readDeposit: async () => null,
    effectiveRate: async () => null,
    getReceipt: async () => null,
    verifySiweMessage: async () => false,
  };
}

export interface TestDeps extends ApiDeps {
  memory: MemoryDb;
  clock: { now: number };
  chainStub: ChainGateway;
}

/** Deterministic bytes from a counter, so pids and nonces differ but tests are repeatable. */
function counterBytes(): (length: number) => Uint8Array {
  let seed = 1;
  return (length) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      // The low bits of this generator repeat every 256 draws; the high bits do not.
      out[i] = (seed >>> 16) & 0xff;
    }
    return out;
  };
}

export function testDeps(options: { fetchTable?: TableFetcher } = {}): TestDeps {
  const memory = new MemoryDb();
  const clock = { now: 1_800_000_000_000 };
  const chainStub = fakeChain();
  return {
    memory,
    clock,
    chainStub,
    db: () => memory,
    now: () => clock.now,
    sessionSecret: () => TEST_SECRET,
    sessionNotBefore: () => null,
    cronSecret: () => TEST_CRON_SECRET,
    chain: () => chainStub,
    fetchTable: options.fetchTable ?? (async () => Promise.reject(new Error("no market in this test"))),
    randomBytes: counterBytes(),
    random: () => 0.5,
    worldRules: () => FALLBACK_WORLD_RULES,
  };
}

export function jsonRequest(
  url: string,
  body: unknown,
  init: { token?: string; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...init.headers };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  return new Request(`https://www.rampridge.xyz${url}`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function readBody<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** Encodes a log for `eventName` from `abi` as it would appear in a receipt. */
export function encodeLog(
  abi: Abi,
  eventName: string,
  args: Record<string, unknown>,
  address: string,
  logIndex: number,
): ReceiptLog {
  const event = abi.find((item): item is AbiEvent => item.type === "event" && item.name === eventName);
  if (!event) throw new Error(`No ${eventName} in ABI`);
  const topics = encodeEventTopics({ abi: [event], eventName, args } as never) as Hex[];
  const dataInputs = event.inputs.filter((input) => !input.indexed);
  const data = encodeAbiParameters(
    dataInputs,
    dataInputs.map((input) => args[input.name!]),
  );
  return { address: address.toLowerCase(), topics, data, logIndex };
}

/** Records every database write made from here on, as "transaction <path>", "set <path>" and "update <path>=<JSON>". */
export function recordWrites({ memory }: TestDeps): string[] {
  const writes: string[] = [];
  const transaction = memory.transaction.bind(memory);
  const set = memory.set.bind(memory);
  const update = memory.update.bind(memory);
  memory.transaction = (path, change) => {
    writes.push(`transaction ${path}`);
    return transaction(path, change);
  };
  memory.set = (path, value) => {
    writes.push(`set ${path}`);
    return set(path, value);
  };
  memory.update = (updates) => {
    writes.push(...Object.entries(updates).map(([path, value]) => `update ${path}=${JSON.stringify(value)}`));
    return update(updates);
  };
  return writes;
}

const REVOLUT = resolvePaymentMethodHash("revolut", { env: "production" });
const GBP = resolveFiatCurrencyBytes32("GBP");

/** The wallet that owns `testDeposit`. */
export const TEST_WALLET = "0x4068d180e4051c7abc91bc17b897738622f1cbbb";

/** A live Revolut/GBP deposit of TEST_WALLET's. */
export function testDeposit(overrides: Partial<DepositRead> = {}): DepositRead {
  return {
    depositId: 5559n,
    depositor: TEST_WALLET,
    token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    acceptingIntents: true,
    available: 9_966_326n,
    paymentMethods: [{ hash: REVOLUT, active: true, currencies: [{ code: GBP, minConversionRate: 750_000_000_000_000_000n }] }],
    ...overrides,
  };
}

/** The receipt of a Revolut purchase settled ten seconds ago: `usdc` (6 decimals) to `to` for `pence`. */
export function boughtReceipt(deps: TestDeps, to: string, usdc: bigint, pence: bigint): ReceiptRead {
  const { abis } = getContracts(8453, "production");
  const { orchestrators, usdc: token, verifiers } = deps.chainStub.contracts;
  const intentHash = `0x${"11".repeat(32)}`;
  const verified = {
    intentHash,
    method: REVOLUT,
    currency: GBP,
    amount: pence,
    timestamp: 0n,
    paymentId: `0x${"22".repeat(32)}`,
    payeeId: `0x${"33".repeat(32)}`,
  };
  const fulfilled = { intentHash, fundsTransferredTo: to, amount: usdc, isManualRelease: false };
  return {
    status: "success",
    blockTimestampMs: deps.clock.now - 10_000,
    logs: [
      encodeLog(abis.unifiedPaymentVerifier as Abi, "PaymentVerified", verified, verifiers[0]!, 5),
      encodeLog(erc20Abi, "Transfer", { from: orchestrators[0]!, to, value: usdc }, token, 6),
      encodeLog(abis.orchestratorV3 as Abi, "IntentFulfilled", fulfilled, orchestrators[0]!, 7),
    ],
  };
}
