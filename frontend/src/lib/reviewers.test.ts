import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { fetchBountyReviewers, fetchReviewers, type ReviewersClient } from "./reviewers";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";

type ReviewerLog = {
  eventName: "ReviewerAdded" | "ReviewerRemoved";
  args: { reviewer: Address };
  blockNumber: bigint;
};
const added = (reviewer: Address, blockNumber: bigint): ReviewerLog => ({
  eventName: "ReviewerAdded",
  args: { reviewer },
  blockNumber,
});
const removed = (reviewer: Address, blockNumber: bigint): ReviewerLog => ({
  eventName: "ReviewerRemoved",
  args: { reviewer },
  blockNumber,
});

/** A node holding `logs` (oldest first), answering range queries like eth_getLogs. */
function fakeClient(logs: ReviewerLog[], latest = 25_000n) {
  return {
    getBlockNumber: vi.fn(async () => latest),
    getLogs: vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) =>
      logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock),
    ),
  };
}

const reviewersOf = (logs: ReviewerLog[]) =>
  fetchReviewers(fakeClient(logs) as unknown as ReviewersClient, { bountyManager: BOUNTY_MANAGER, fromBlock: 1n });

describe("fetchReviewers", () => {
  it("lists the reviewers added and not removed since, in the order they were added", async () => {
    const logs = [added(USER1, 3n), added(USER2, 4n), added(USER3, 5n), removed(USER2, 6n)];

    expect(await reviewersOf(logs)).toEqual([USER1, USER3]);
  });

  it("lists a reviewer again, last, once removed then added back", async () => {
    const logs = [added(USER1, 3n), added(USER2, 4n), removed(USER1, 5n), added(USER1, 6n)];

    expect(await reviewersOf(logs)).toEqual([USER2, USER1]);
  });

  it("lists a reviewer added twice only once", async () => {
    expect(await reviewersOf([added(USER1, 3n), added(USER1, 4n)])).toEqual([USER1]);
  });

  it("applies events from every chunk, oldest chunk first", async () => {
    // Added in the first 10,000-block chunk, removed in the third.
    expect(await reviewersOf([added(USER1, 3n), removed(USER1, 20_001n)])).toEqual([]);
  });

  it("reads up to the real latest block, not viem's cached one, so a change just confirmed is included", async () => {
    const client = fakeClient([]);

    await fetchReviewers(client as unknown as ReviewersClient, { bountyManager: BOUNTY_MANAGER, fromBlock: 1n });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
  });

  it("reads only the two reviewer events of the bounty manager, in chunks from its deploy block", async () => {
    const client = fakeClient([]);

    await fetchReviewers(client as unknown as ReviewersClient, {
      bountyManager: BOUNTY_MANAGER,
      fromBlock: 1n,
      chunkSize: 10_000n,
    });

    expect(client.getLogs).toHaveBeenCalledTimes(3);
    expect(client.getLogs).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ address: BOUNTY_MANAGER, fromBlock: 1n, toBlock: 10_000n }),
    );
    expect(client.getLogs).toHaveBeenNthCalledWith(3, expect.objectContaining({ fromBlock: 20_001n, toBlock: 25_000n }));
    const [{ events }] = client.getLogs.mock.calls[0] as unknown as [{ events: { name: string }[] }];
    expect(events.map((event) => event.name)).toEqual(["ReviewerAdded", "ReviewerRemoved"]);
  });
});

type JoinLog = { args: { reviewer: Address; bountyId: bigint }; blockNumber: bigint };
const joined = (reviewer: Address, bountyId: bigint, blockNumber: bigint): JoinLog => ({
  args: { reviewer, bountyId },
  blockNumber,
});

/** A node holding `logs` (oldest first), answering eth_getLogs with the indexed bountyId filter. */
function fakeJoinClient(logs: JoinLog[], latest = 25_000n) {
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

describe("fetchBountyReviewers", () => {
  const seatsOf = (logs: JoinLog[], bountyId: bigint) =>
    fetchBountyReviewers(fakeJoinClient(logs) as unknown as ReviewersClient, {
      bountyManager: BOUNTY_MANAGER,
      bountyId,
      fromBlock: 1n,
    });

  it("lists the reviewers who joined this bounty, in the order they joined, across chunks", async () => {
    const logs = [joined(USER2, 7n, 3n), joined(USER1, 8n, 4n), joined(USER3, 7n, 20_001n)];

    expect(await seatsOf(logs, 7n)).toEqual([USER2, USER3]);
  });

  it("asks the node only for ReviewerJoinedBounty events of this bounty, up to the real latest block", async () => {
    const client = fakeJoinClient([]);

    await fetchBountyReviewers(client as unknown as ReviewersClient, {
      bountyManager: BOUNTY_MANAGER,
      bountyId: 7n,
      fromBlock: 1n,
    });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
    expect(client.getLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        address: BOUNTY_MANAGER,
        event: expect.objectContaining({ name: "ReviewerJoinedBounty" }),
        args: { bountyId: 7n },
      }),
    );
  });
});
