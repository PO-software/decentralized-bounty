import { describe, expect, it } from "vitest";

import { bountyPhase, isBountyPhase, PHASES } from "./bountyPhase";

// BountyState in the contract.
const REGISTRATION = 0;
const OPEN = 1;
const REVIEW = 2;
const CLOSED = 3;
const CANCELLED = 4;

// Reviewers join until 1100, hunters submit until 5000, reviewers score until 7000 (all stored in the
// bounty). One commit locked, unless said otherwise.
const at = (state: number, now: bigint, submissionCount = 1n) =>
  bountyPhase({ state, registrationEnd: 1100n, deadline: 5000n, reviewEnd: 7000n, submissionCount }, now);

describe("bountyPhase", () => {
  it.each([999n, 1050n, 3000n, 6000n, 8000n])("shows a closed bounty as closed at %i, whatever the clock", (now) => {
    expect(at(CLOSED, now)).toBe("closed");
  });

  it.each([999n, 1050n, 3000n, 6000n, 8000n])("shows a cancelled bounty as cancelled at %i, whatever the clock", (now) => {
    expect(at(CANCELLED, now)).toBe("cancelled");
  });

  it.each([
    [1050n, "reviewers-join"],
    [1099n, "reviewers-join"],
    // The contract refuses reviewers after the registration end: with seats still empty, the
    // bounty can't open any more and waits to be cancelled.
    [1100n, "ended"],
    [3000n, "ended"],
    [8000n, "ended"],
  ] as const)("follows the registration end for a bounty still waiting for reviewers: %i → %s", (now, phase) => {
    expect(at(REGISTRATION, now)).toBe(phase);
  });

  it.each([
    [1050n, "open"], // the last seat was taken before the registration end
    [4999n, "open"],
    [5000n, "review"],
    [6999n, "review"],
    [7000n, "ended"],
  ] as const)("follows the deadline and the review end for an open bounty: %i → %s", (now, phase) => {
    expect(at(OPEN, now)).toBe(phase);
  });

  it.each([
    [1050n, "open"],
    [4999n, "open"],
    // Nothing to review: the contract cancels it at the next call, so it waits for that call.
    [5000n, "ended"],
    [6999n, "ended"],
    [8000n, "ended"],
  ] as const)("ends an open bounty nobody submitted to at its deadline, without a review: %i → %s", (now, phase) => {
    expect(at(OPEN, now, 0n)).toBe(phase);
  });

  it.each([
    [5000n, "review"],
    [6999n, "review"],
    [7000n, "ended"],
  ] as const)("shows a bounty the contract put in review as in review until the review end: %i → %s", (now, phase) => {
    expect(at(REVIEW, now)).toBe(phase);
  });
});

describe("isBountyPhase", () => {
  it("accepts every phase, in filter order", () => {
    expect(PHASES).toEqual(["reviewers-join", "open", "review", "ended", "closed", "cancelled"]);
    expect(PHASES.every(isBountyPhase)).toBe(true);
  });

  it.each(["foo", "all", "", null])("refuses %j", (value) => {
    expect(isBountyPhase(value)).toBe(false);
  });
});
