/**
 * Historical V3 reads and original calldata plus current V4 SDK signal, cancellation,
 * recovery and settlement against archived Base blocks. Each suite starts a guarded fork.
 * The former V3 live sign/recovery drivers remain in tests/buy-parity/signal as references.
 */
export { default } from "./tests/buy-parity/golden/vitest.golden.config.ts";
