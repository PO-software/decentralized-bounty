import type { Address, Hex } from "viem";
import { describe, expect, it, vi } from "vitest";

import { fetchSubmissions, type SubmissionsClient } from "./submissions";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SHA1: Hex = `0x${"a1".repeat(20)}`;
const SHA2: Hex = `0x${"b2".repeat(20)}`;

type SubmissionLog = {
  args: { hunter: Address; bountyId: bigint; prUrl: string; commitSha: Hex };
  blockNumber: bigint;
};
const submitted = (hunter: Address, bountyId: bigint, n: number, commitSha: Hex, blockNumber: bigint): SubmissionLog => ({
  args: { hunter, bountyId, prUrl: `https://github.com/acme/vault/pull/${n}`, commitSha },
  blockNumber,
});

/** A node holding `logs` (oldest first), answering eth_getLogs with the indexed bountyId filter. */
function fakeClient(logs: SubmissionLog[], latest = 25_000n) {
  return {
    getBlockNumber: vi.fn(async () => latest),
    getLogs: vi.fn(
      async ({ fromBlock, toBlock, args }: { fromBlock: bigint; toBlock: bigint; args: { bountyId: bigint } }) =>
        logs.filter(
          (log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock && log.args.bountyId === args.bountyId,
        ),
    ),
  };
}

describe("fetchSubmissions", () => {
  it("lists this bounty's submissions in the order they were sent, across chunks", async () => {
    const logs = [submitted(USER1, 7n, 57, SHA1, 3n), submitted(USER2, 8n, 58, SHA2, 4n), submitted(USER2, 7n, 59, SHA2, 20_001n)];

    const submissions = await fetchSubmissions(fakeClient(logs) as unknown as SubmissionsClient, {
      bountyManager: BOUNTY_MANAGER,
      bountyId: 7n,
      fromBlock: 1n,
    });

    expect(submissions).toEqual([
      { hunter: USER1, prUrl: "https://github.com/acme/vault/pull/57", commitSha: SHA1 },
      { hunter: USER2, prUrl: "https://github.com/acme/vault/pull/59", commitSha: SHA2 },
    ]);
  });

  it("asks the node only for SubmissionCreated events of this bounty, up to the real latest block", async () => {
    const client = fakeClient([]);

    await fetchSubmissions(client as unknown as SubmissionsClient, { bountyManager: BOUNTY_MANAGER, bountyId: 7n, fromBlock: 1n });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
    expect(client.getLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        address: BOUNTY_MANAGER,
        event: expect.objectContaining({ name: "SubmissionCreated" }),
        args: { bountyId: 7n },
      }),
    );
  });
});
