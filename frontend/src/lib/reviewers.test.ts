import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import { bmEvent, scanOf } from "../test/events";
import { bountyReviewers, reviewerPool } from "./reviewers";

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";

const added = (reviewer: Address, blockNumber: bigint) => bmEvent("ReviewerAdded", { reviewer }, blockNumber);
const removed = (reviewer: Address, blockNumber: bigint) => bmEvent("ReviewerRemoved", { reviewer }, blockNumber);
const joined = (reviewer: Address, bountyId: bigint, blockNumber: bigint) =>
  bmEvent("ReviewerJoinedBounty", { reviewer, bountyId }, blockNumber);

const reviewersOf = (events: ReturnType<typeof bmEvent>[]) => reviewerPool(scanOf({ bountyManager: events }));

describe("reviewerPool", () => {
  it("lists the reviewers added and not removed since, in the order they were added", () => {
    const events = [added(USER1, 3n), added(USER2, 4n), added(USER3, 5n), removed(USER2, 6n)];

    expect(reviewersOf(events)).toEqual([USER1, USER3]);
  });

  it("lists a reviewer again, last, once removed then added back", () => {
    const events = [added(USER1, 3n), added(USER2, 4n), removed(USER1, 5n), added(USER1, 6n)];

    expect(reviewersOf(events)).toEqual([USER2, USER1]);
  });

  it("lists a reviewer added twice only once", () => {
    expect(reviewersOf([added(USER1, 3n), added(USER1, 4n)])).toEqual([USER1]);
  });

  it("ignores the other events of the bounty manager", () => {
    expect(reviewersOf([added(USER1, 3n), joined(USER2, 7n, 4n)])).toEqual([USER1]);
  });
});

describe("bountyReviewers", () => {
  it("lists the reviewers who joined this bounty, in the order they joined", () => {
    const scan = scanOf({ bountyManager: [joined(USER2, 7n, 3n), joined(USER1, 8n, 4n), joined(USER3, 7n, 20_001n)] });

    expect(bountyReviewers(scan, 7n)).toEqual([USER2, USER3]);
  });
});
