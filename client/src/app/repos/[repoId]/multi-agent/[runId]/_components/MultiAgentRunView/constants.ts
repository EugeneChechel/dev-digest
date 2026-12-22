/** Constants for the Multi-Agent Review result page. */

/** The two views of the result page; the first is the default. */
export const VIEWS = ["columns", "tabs"] as const;
export type MultiAgentView = (typeof VIEWS)[number];
export const DEFAULT_VIEW: MultiAgentView = "columns";

/** URL search params that hold the page state. */
export const PARAM_VIEW = "view";
export const PARAM_AGENT = "agent";
export const PARAM_TRACE = "trace";

/** Tick of the elapsed-time counter of running columns (ms). */
export const ELAPSED_TICK_MS = 1000;
