import { describe, expect, it } from "vitest";

import { bountyPhase, isBountyPhase, PHASES } from "./bountyPhase";

// Reviewers join until 1100 (stored in the bounty), deadline at 5000.
const at = (state: number, now: bigint) => bountyPhase({ state, registrationEnd: 1100n, deadline: 5000n }, now);

describe("bountyPhase", () => {
  it.each([999n, 1050n, 3000n, 6000n])("shows a closed bounty as closed at %i, whatever the clock", (now) => {
    expect(at(2, now)).toBe("closed");
  });

  it.each([999n, 1050n, 3000n, 6000n])("shows a cancelled bounty as cancelled at %i, whatever the clock", (now) => {
    expect(at(3, now)).toBe("cancelled");
  });

  it.each([
    [1099n, "reviewers-join"],
    [1100n, "open"],
    [4999n, "open"],
    [5000n, "ended"],
  ] as const)("follows the clock for a bounty in registration: %i → %s", (now, phase) => {
    expect(at(0, now)).toBe(phase);
  });

  it("trusts the contract when it already says open, even during the registration time", () => {
    expect(at(1, 1050n)).toBe("open");
  });
});

describe("isBountyPhase", () => {
  it("accepts every phase, in filter order", () => {
    expect(PHASES).toEqual(["reviewers-join", "open", "ended", "closed", "cancelled"]);
    expect(PHASES.every(isBountyPhase)).toBe(true);
  });

  it.each(["foo", "all", "", null])("refuses %j", (value) => {
    expect(isBountyPhase(value)).toBe(false);
  });
});
