// Covers:
//   - formatRate: 0..1 rate as a whole percent, null / NaN show the n/a label
//   - signedDelta: explicit sign for rate, count and USD; null when there is nothing to compare; zero has no sign
//   - deltaDirection: up / down / flat / null
//   - isActiveRunStatus: only queued and running are active
//   - evalsTabHref: deep link to the agent Evals tab
// Pure helpers: no fetch, no clock.
import { describe, it, expect } from "vitest";
import {
  deltaDirection,
  evalsTabHref,
  formatRate,
  isActiveRunStatus,
  signedDelta,
} from "./eval";

describe("formatRate", () => {
  it("formats a rate as a whole percent and shows the label for unknown values", () => {
    // 0.756 rounds to a whole percent
    expect(formatRate(0.756, "n/a")).toBe("76%");
    // zero is a real value, not unknown
    expect(formatRate(0, "n/a")).toBe("0%");
    // null and NaN have no value
    expect(formatRate(null, "n/a")).toBe("n/a");
    expect(formatRate(Number.NaN, "n/a")).toBe("n/a");
  });
});

describe("signedDelta", () => {
  it("writes an explicit sign and no sign for zero", () => {
    // an increase carries a plus
    expect(signedDelta(0.05, "rate")).toBe("+5%");
    // a decrease carries a minus
    expect(signedDelta(-2, "count")).toBe("-2");
    // zero has no sign
    expect(signedDelta(0, "rate")).toBe("0%");
    // nothing to compare gives null
    expect(signedDelta(null, "rate")).toBeNull();
  });

  it("formats USD with the sign in front of the currency", () => {
    // a cost increase is +$ with three decimals for small amounts
    expect(signedDelta(0.012, "usd")).toBe("+$0.012");
    // a cost decrease is -$
    expect(signedDelta(-0.5, "usd")).toBe("-$0.500");
  });
});

describe("deltaDirection / isActiveRunStatus / evalsTabHref", () => {
  it("maps a delta to its direction", () => {
    // positive is up, negative is down, zero is flat, unknown is null
    expect(deltaDirection(0.1)).toBe("up");
    expect(deltaDirection(-0.1)).toBe("down");
    expect(deltaDirection(0)).toBe("flat");
    expect(deltaDirection(undefined)).toBeNull();
  });

  it("treats only queued and running as active", () => {
    // unfinished runs are polled
    expect(isActiveRunStatus("queued")).toBe(true);
    expect(isActiveRunStatus("running")).toBe(true);
    // finished and unknown statuses are not
    expect(isActiveRunStatus("done")).toBe(false);
    expect(isActiveRunStatus("failed")).toBe(false);
    expect(isActiveRunStatus(null)).toBe(false);
  });

  it("links to the agent Evals tab", () => {
    // the dashboard and the finding card use this deep link
    expect(evalsTabHref("a-1")).toBe("/agents/a-1?tab=evals");
  });
});
