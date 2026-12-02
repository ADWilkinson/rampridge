/** Custom signed-spread preparation and owner-authenticated maker registration.
 * The current SDK sends the unsigned deposit. Cash supplies the public tuple
 * builder used by existing RampRidge spread orders. Both paths retain the
 * same oracle, receipt recovery key and ERC-8021 codes.
 */
import { SELL_ATTRIBUTION_CODE as CASH_ATTRIBUTION_CODE, toSellReferralAttributionCode as toCashReferralAttributionCode, type PreparedTransaction } from "@zkp2p/sdk";
import { errors, normalizeCashPayee, prepareCashDepositParams } from "@zkp2p/cash";
import { isSellerError as isCashError, type PrepareResult } from "@/peer/sell/sdk";
import {
  Zkp2pClient,
  appendAttributionToCalldata,
  type OnchainCurrency,
} from "@zkp2p/sdk";
import { createWalletClient, encodeFunctionData, http, parseAbi, type Hex } from "viem";
import { base } from "viem/chains";
import { BASE_RPC_URL, CHAIN_ID, PEER_API_URL, PEER_REFERRAL_CODE, PEER_REFERRER } from "@/config";
import type { ResolvedLeg } from "./machine";
import { canListSellPlatform } from "./platformPolicy";
import { isValidSpreadBps } from "./spreadRate";

// ---------------------------------------------------------------------------
// Lower-level SDK for signed spreads and owner-authorized maker updates.
// ---------------------------------------------------------------------------

/** The parts of the SDK client the spread path and the spread-order reads use. */
export type SellSdkClient = Pick<
  Zkp2pClient,
  | "chainId"
  | "runtimeEnv"
  | "registerPayeeDetails"
  | "prepareCreateDeposit"
  | "indexer"
  | "withdrawDeposit"
  | "removeFunds"
  | "pruneExpiredIntents"
  | "addFunds"
>;

let sdkClient: Zkp2pClient | null = null;

/** Production, Curator at api.zkp2p.xyz, Base RPC, no account: reads and unsigned prepares only. */
export function getSellSdkClient(getAuthorizationToken?: () => Promise<string | null>): Zkp2pClient {
  if (!getAuthorizationToken && sdkClient) return sdkClient;
  const transport = http(BASE_RPC_URL);
  const client = new Zkp2pClient({
    getAuthorizationToken,
    walletClient: createWalletClient({ chain: base, transport }),
    chainId: CHAIN_ID,
    runtimeEnv: "production",
    rpcTransport: transport,
    rpcUrl: BASE_RPC_URL,
    baseApiUrl: PEER_API_URL,
  } as ConstructorParameters<typeof Zkp2pClient>[0]);
  if (!getAuthorizationToken) sdkClient = client;
  return client;
}

/** The ERC-8021 codes every sell transaction carries, in Peer Cash's order (peer-cash, peer-ref-TOFIAT, rampridge). */
export function sellAttributionCodes(): string[] {
  return [CASH_ATTRIBUTION_CODE, toCashReferralAttributionCode(PEER_REFERRAL_CODE), PEER_REFERRER];
}

const IDENTITY_ATTESTATION_PLATFORMS: ReadonlySet<string> = new Set(["alipay"]);
const ERC20_APPROVE_ABI = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);

type DepositParams = Awaited<ReturnType<typeof prepareCashDepositParams>>;

/** The tuple with the seller's spread on its oracle; refuses a tuple without one (never a fixed rate). */
function withSpread(tuple: OnchainCurrency, spreadBps: number): OnchainCurrency {
  const oracle = tuple.oracleRateConfig;
  if (!oracle) throw new Error("Spread needs a live oracle for every currency");
  return { ...tuple, oracleRateConfig: { ...oracle, spreadBps } };
}

export interface PrepareSpreadSellInput {
  /** USDC base units. */
  amount: bigint;
  legs: readonly Pick<ResolvedLeg, "platform" | "currencies" | "offchainId">[];
  /** Signed oracle offset, in basis points. The owner-update path also accepts zero. */
  spreadBps: number;
  /** Peer's single-order range (Alipay); Peer Cash's default otherwise. */
  intentAmountRange?: { min: bigint; max: bigint };
}

type DepositBuilder = Pick<SellSdkClient, "chainId" | "runtimeEnv" | "registerPayeeDetails" | "prepareCreateDeposit">;

export function prepareSpreadSell(sdk: DepositBuilder, input: PrepareSpreadSellInput): Promise<PrepareResult> {
  if (!input.spreadBps) return Promise.reject(new Error("Invalid spread: 0 bps"));
  return prepareOracleSell(sdk, input);
}

export async function prepareOracleSell(sdk: DepositBuilder, input: PrepareSpreadSellInput): Promise<PrepareResult> {
  const { amount, legs, spreadBps, intentAmountRange } = input;
  if (!isValidSpreadBps(spreadBps)) throw new Error(`Invalid spread: ${spreadBps} bps`);
  if (legs.some(leg => !canListSellPlatform(leg.platform))) throw new Error("Peer retired merchant-only enrollment for this payout platform.");
  if (legs.length === 0) throw errors.invalidPayoutPlatforms("at least one payout leg is required");
  const payouts = legs.map((leg) => {
    const [first, ...rest] = leg.currencies;
    if (!first) throw errors.invalidPayoutCurrencies(leg.platform, "at least one currency is required");
    return {
      processorName: leg.platform,
      ...(rest.length === 0 ? { currency: first } : { currencies: [first, ...rest] }),
      payeeData: normalizeCashPayee(leg.platform, leg.offchainId),
    };
  });

  let params: DepositParams;
  try {
    params = await prepareCashDepositParams(sdk as never, { amount, payouts, ...(intentAmountRange ? { intentAmountRange } : {}) } as never);
  } catch (err) {
    // Peer Cash's buildDepositParams mapping, so the payee check and listing classify both paths alike.
    if (isCashError(err)) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (/identityAttestation is required|identity attestation/i.test(message)) {
      const platforms = legs.map((leg) => leg.platform);
      const platform = platforms.find((p) => IDENTITY_ATTESTATION_PLATFORMS.has(p)) ?? platforms[0] ?? "this platform";
      throw errors.payeeVerificationRequired(platform, err);
    }
    throw errors.payeeRegistrationFailed(err);
  }

  if (!params.currenciesOverride?.length) throw new Error("Peer Cash built no currency tuples");
  const currenciesOverride = params.currenciesOverride.map((leg) => leg.map((tuple) => withSpread(tuple, spreadBps)));
  const referrer = sellAttributionCodes();
  const { prepared } = await sdk.prepareCreateDeposit({ ...params, currenciesOverride, txOverrides: { referrer } } as never);
  const approve: PreparedTransaction = {
    to: params.token as Hex,
    data: appendAttributionToCalldata(
      encodeFunctionData({ abi: ERC20_APPROVE_ABI, functionName: "approve", args: [prepared.to, amount] }),
      referrer,
    ) as Hex,
    value: 0n,
    chainId: CHAIN_ID,
  };
  return {
    txs: [approve, prepared as PreparedTransaction],
    steps: [
      { kind: "approve", description: "Approve Base USDC for the Peer Cash escrow." },
      { kind: "createDeposit", description: "Create the protocol-held cash-out order." },
    ],
    register: { hashedOnchainIds: (params.paymentMethodDataOverride ?? []).map((d) => d.payeeDetails) },
    accessPolicyRequired: false,
    accessPolicyPaymentMethods: [],
  } as PrepareResult;
}
