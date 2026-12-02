# Money paths on a Base fork

The current Peer SDK signals new intents through OrchestratorV4 and verifies buyer TEE proofs through UnifiedPaymentVerifierV5. The suites exercise RampRidge’s quote, wallet, recovery and settlement code against deployed bytecode and real USDC balances on a local fork.

## Run the checks

Install dependencies with `bun install --frozen-lockfile`. Put Foundry’s `anvil` on `PATH` or at `~/.foundry/bin/anvil`. Set `FORK_UPSTREAM_RPC_URL` in your shell to an archive-capable Base mainnet endpoint with historical state and `debug_traceTransaction` support. The browser suite uses Chrome at `CHROME_PATH` or the standard macOS application path.

```bash
bun run test:fork
bun run test:parity
bunx vitest run -c dev/buy-e2e/vitest.e2e.config.ts
bunx vitest run -c tests/send-fork/vitest.config.ts
bunx tsc -p tests/fork/tsconfig.json --noEmit
```

Run the commands sequentially. The main money suite uses port 8547, and the historical replay starts anvil on 8553 behind a read-only RPC proxy on 8554. The browser tests also use 8551, 5291 and 5296. The send suite uses 8560. `GOLDEN_FORK_PORT` and `GOLDEN_PROXY_PORT` select a separate port pair when running parallel jobs. The browser harness requires its fork port to be in 8550–8559.

## What each gate proves

| Gate | Evidence |
| --- | --- |
| `test:fork` | A disposable buyer reads live eligible quotes against available deposits. Anonymous admission returns 401 before the wallet sends anything. The seller suite tests every currently listable platform, oracle pricing and positive and negative spreads. It checks exact deposit, top-up and withdrawal balances, receipt recovery, and refusal before funds move on retired merchant-only listings. Coinbase Smart Wallet v1 and v1.1 exercise real ERC-4337 batches. The V4 fixture also runs here. |
| `test:parity` | Reconstructs a public V4 gate response and buyer proof from historical calldata. The app reproduces the canonical signal, finds it after a lost receipt and cancels it. A quote promising one additional USDC base unit is rejected before submission. The app reproduces the historical settlement through external and smart wallets. A smart wallet submitting another recipient’s proof sees its own payout as unconfirmed while the recorded recipient receives the USDC. Twenty historical V3 cases retain receipt decoding, custody, recovery and original calldata replay. The current SDK’s V3 write refusal is tested directly. |
| Browser | A signed-out player gets a real quote and an actionable sign-in message. In a separate replay a player reopens a paid Wise order, selects the captured row, verifies it and sees the actual USDC credited on the fork. This uses the production exchange and verification components, a simulated extension and the historical attestation response. |
| Send | Direct and smart-wallet USDC sends, including a lost outcome, use the deployed USDC and EntryPoint bytecode. |

The V4 Wise fixture reserves at block 65,189,968 and settles at block 65,190,482. Only public transaction hashes and the released amount are stored. A guarded archive proxy serves reads. The native money suite accepts only a loopback HTTP destination and verifies the Anvil client version before reusing a node. Wallet sends go to anvil, and the attestation mocks intercept the primary and fallback origins. The local indexer reads deposits from fork state, and the local maker-registration stub prevents registration of test handles. [Original signal](https://basescan.org/tx/0xd5a2fbba0956b00ceb5a625d2d204a6f471717d0d6ca5214a27e7a60e4f8c66c) · [Original settlement](https://basescan.org/tx/0x052edeb946bcc8658cc78f6c47d2766a4a5fdb450f0b4168021a747a9e4a7554)

## Production dependencies

Anonymous Curator calls can read quotes and orderbooks. Placing a new order and revealing its payee require authorization from the buyer. Identity prerequisites vary by payment rail. Historical replay exercises the provider response captured onchain. It does not exercise new Privy enrollment, a physical phone, a real bank login or the production paymaster. Current read-only supply, verifier catalogue and oracle coverage are available with `bun run ops:matrix`. [Peer SDK](https://docs.peer.xyz/developer/sdk) · [Buyer proof integration](https://docs.peer.xyz/developer/integrate-zkp2p/integrate-redirect-onramp)

The `*.v3-reference.ts` files and `tests/buy-parity/signal/` preserve the earlier live-admission test design. Those flows used public V3 signing and anonymous maker lookup. The maintained gates above check each current boundary against live read-only responses or a specific historical transaction.
