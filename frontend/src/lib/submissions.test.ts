import type { Address, Hex } from "viem";
import { describe, expect, it } from "vitest";

import { bmEvent, scanOf } from "../test/events";
import { commitment, copyOf, submissionsOf, type SubmissionView } from "./submissions";

const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const SHA1: Hex = `0x${"a1".repeat(20)}`;
const SHA2: Hex = `0x${"b2".repeat(20)}`;
const PR57 = "https://github.com/PO-software/decentralized-bounty-testing/pull/2";

const preRegistered = (hunter: Address, bountyId: bigint, submissionId: bigint, blockNumber: bigint) =>
  bmEvent("SubmissionPreRegistered", { hunter, bountyId, submissionId }, blockNumber);
const opened = (hunter: Address, bountyId: bigint, submissionId: bigint, commitSha: Hex, prUrl: string, blockNumber: bigint) =>
  bmEvent("SubmissionOpened", { hunter, bountyId, submissionId, commitSha, prUrl }, blockNumber);
const reviewed = (reviewer: Address, bountyId: bigint, submissionId: bigint, score: number, blockNumber: bigint) =>
  bmEvent("SubmissionReviewed", { reviewer, bountyId, submissionId, score }, blockNumber);

describe("submissionsOf", () => {
  it("merges each pre-registration of this bounty with its pull request by id, in id order", () => {
    const scan = scanOf({
      bountyManager: [
        preRegistered(USER2, 7n, 2n, 4n),
        preRegistered(USER1, 7n, 1n, 3n),
        preRegistered(USER1, 8n, 1n, 3n), // another bounty
        opened(USER1, 8n, 1n, SHA2, PR57, 5n), // another bounty
        opened(USER1, 7n, 1n, SHA1, PR57, 20_001n),
      ],
    });

    expect(submissionsOf(scan, 7n)).toEqual([
      { id: 1n, hunter: USER1, opened: { commitSha: SHA1, prUrl: PR57, scores: [] } },
      { id: 2n, hunter: USER2 },
    ]);
  });

  it("attaches each opened submission's scores of this bounty, in the order they were cast", () => {
    const scan = scanOf({
      bountyManager: [
        preRegistered(USER1, 7n, 1n, 3n),
        opened(USER1, 7n, 1n, SHA1, PR57, 4n),
        reviewed(USER2, 7n, 1n, 4, 5n),
        reviewed(USER1, 8n, 1n, 0, 6n), // another bounty
        reviewed(USER3, 7n, 1n, 3, 7n),
      ],
    });

    expect(submissionsOf(scan, 7n)).toEqual([
      {
        id: 1n,
        hunter: USER1,
        opened: {
          commitSha: SHA1,
          prUrl: PR57,
          scores: [
            { reviewer: USER2, score: 4 },
            { reviewer: USER3, score: 3 },
          ],
        },
      },
    ]);
  });
});

describe("copyOf", () => {
  const first: SubmissionView = { id: 1n, hunter: USER1, opened: { commitSha: SHA1, prUrl: PR57, scores: [] } };
  const other: SubmissionView = { id: 2n, hunter: USER2, opened: { commitSha: SHA2, prUrl: PR57, scores: [] } };
  const copy: SubmissionView = { id: 3n, hunter: USER2, opened: { commitSha: SHA1, prUrl: PR57, scores: [] } };
  const locked: SubmissionView = { id: 4n, hunter: USER2 };
  const all = [first, other, copy, locked];

  it("points a later submission of an opened commit to the earliest one", () => {
    expect(copyOf(all, copy)).toBe(1n);
  });

  it("finds no original for the earliest submission of a commit", () => {
    expect(copyOf(all, first)).toBeUndefined();
    expect(copyOf(all, other)).toBeUndefined();
  });

  it("finds no original for a pre-registration whose pull request isn't sent", () => {
    expect(copyOf(all, locked)).toBeUndefined();
  });
});

describe("commitment", () => {
  it("hashes the commit and the wallet like the contract", () => {
    expect(commitment(SHA1, USER2)).toBe("0x73fbfa4ebca0ea72cf5fe6a963af837f566480b9465c3f5e868d661b71c1df7c");
  });

  it("gives another hash for another wallet, so a copied hash is useless", () => {
    expect(commitment(SHA1, USER1)).not.toBe(commitment(SHA1, USER2));
  });
});
