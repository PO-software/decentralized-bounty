import type { Address, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";

import { commitment, copyOf, fetchSubmissions, type SubmissionsClient, type SubmissionView } from "./submissions";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SHA1: Hex = `0x${"a1".repeat(20)}`;
const SHA2: Hex = `0x${"b2".repeat(20)}`;
const PR57 = "https://github.com/acme/vault/pull/57";

type Log = { eventName: "SubmissionPreRegistered" | "SubmissionOpened"; args: Record<string, unknown>; blockNumber: bigint };

const preRegistered = (hunter: Address, bountyId: bigint, submissionId: bigint, blockNumber: bigint): Log => ({
  eventName: "SubmissionPreRegistered",
  args: { hunter, bountyId, submissionId },
  blockNumber,
});
const opened = (hunter: Address, bountyId: bigint, submissionId: bigint, commitSha: Hex, prUrl: string, blockNumber: bigint): Log => ({
  eventName: "SubmissionOpened",
  args: { hunter, bountyId, submissionId, commitSha, prUrl },
  blockNumber,
});

/** A node holding `logs` (oldest first), answering eth_getLogs per event with the indexed bountyId filter. */
function fakeClient(logs: Log[], latest = 25_000n) {
  return {
    getBlockNumber: vi.fn(async () => latest),
    getLogs: vi.fn(
      async ({
        event,
        fromBlock,
        toBlock,
        args,
      }: {
        event: { name: string };
        fromBlock: bigint;
        toBlock: bigint;
        args: { bountyId: bigint };
      }) =>
        logs.filter(
          (log) =>
            log.eventName === event.name &&
            log.blockNumber >= fromBlock &&
            log.blockNumber <= toBlock &&
            log.args.bountyId === args.bountyId,
        ),
    ),
  };
}

describe("fetchSubmissions", () => {
  it("merges each pre-registration with its pull request by id, in id order, across chunks", async () => {
    const logs = [
      preRegistered(USER1, 7n, 1n, 3n),
      preRegistered(USER1, 8n, 1n, 3n), // another bounty
      preRegistered(USER2, 7n, 2n, 4n),
      opened(USER1, 7n, 1n, SHA1, PR57, 20_001n),
    ];

    const submissions = await fetchSubmissions(fakeClient(logs) as unknown as SubmissionsClient, {
      bountyManager: BOUNTY_MANAGER,
      bountyId: 7n,
      fromBlock: 1n,
    });

    expect(submissions).toEqual([
      { id: 1n, hunter: USER1, opened: { commitSha: SHA1, prUrl: PR57 } },
      { id: 2n, hunter: USER2 },
    ]);
  });

  it("asks the node for both events of this bounty only, up to the real latest block", async () => {
    const client = fakeClient([]);

    await fetchSubmissions(client as unknown as SubmissionsClient, { bountyManager: BOUNTY_MANAGER, bountyId: 7n, fromBlock: 1n });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
    for (const name of ["SubmissionPreRegistered", "SubmissionOpened"]) {
      // The last chunk of each event ends at the latest block.
      expect(client.getLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          address: BOUNTY_MANAGER,
          event: expect.objectContaining({ name }),
          args: { bountyId: 7n },
          toBlock: 25_000n,
        }),
      );
    }
  });
});

describe("copyOf", () => {
  const first: SubmissionView = { id: 1n, hunter: USER1, opened: { commitSha: SHA1, prUrl: PR57 } };
  const other: SubmissionView = { id: 2n, hunter: USER2, opened: { commitSha: SHA2, prUrl: PR57 } };
  const copy: SubmissionView = { id: 3n, hunter: USER2, opened: { commitSha: SHA1, prUrl: PR57 } };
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
