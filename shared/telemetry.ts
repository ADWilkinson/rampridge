import type { ReferrerClass } from "./referrer.js";

/** What the browser sends to POST /api/log (src/lib/telemetry.ts sends it, api/_lib/log.ts reads it). */

/** Funnel steps the client may count. Each is also a metric name under `ops/metrics`. */
export const FUNNEL_EVENTS = [
  "page_view",
  "play",
  "design_done",
  "login",
  "quote",
  "signal_ok",
  "signal_fail",
  "verify_start",
  "fulfil_ok",
  "fulfil_fail",
  "sell_start",
  "deposit_ok",
  "deposit_fail",
  "share_click",
  "gas_fail",
  "send_ok",
  "send_fail",
  "send_unconfirmed",
  "practice_start",
  "practice_done",
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

export const ERROR_KINDS = ["error", "rejection", "report"] as const;
export type ErrorKind = (typeof ERROR_KINDS)[number];

/** One batch from a page. Short keys keep beacons small. */
export interface LogBatch {
  v: 1;
  /** Build id: the entry chunk's name, e.g. "index-B3x9aQ1z". */
  b?: string;
  /** Funnel counts since the last batch. */
  e?: Partial<Record<FunnelEvent, number>>;
  /** Where the visit came from, with the page view. */
  r?: ReferrerClass;
  /** Client errors since the last batch. */
  x?: ClientErrorReport[];
}

export interface ClientErrorReport {
  k: ErrorKind;
  /** Message. */
  m: string;
  /** Stack. */
  s?: string;
  /** location.pathname. */
  p?: string;
  /** Code-supplied context for report() calls, e.g. "fulfil". */
  c?: string;
}
