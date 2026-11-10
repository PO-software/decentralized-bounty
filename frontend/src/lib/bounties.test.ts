import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import { type BountiesClient, type BountyCreation, fetchBountyCreations, joinBounties, type OnchainBounty } from "./bounties";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const ISSUE_1 = "https://github.com/a/b/issues/1";
const ISSUE_2 = "https://github.com/a/b/issues/2";
const LINT = 10n ** 18n;
const LADDER = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT] as const;

type CreatedLog = { args: { owner: Address; id: bigint; issueUrl: string }; blockNumber: bigint };
const created = (id: bigint, owner: Address, issueUrl: string, blockNumber: bigint): CreatedLog => ({
  args: { owner, id, issueUrl },
  blockNumber,
});

/** A node holding `logs`, answering range queries; block N has timestamp 1_794_000_000 + N. */
function fakeClient(logs: CreatedLog[], latest = 25_000n) {
  return {
    getBlockNumber: vi.fn(async () => latest),
    getContractEvents: vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) =>
      logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock),
    ),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1_794_000_000n + blockNumber })),
  };
}

const read = (client: ReturnType<typeof fakeClient>) =>
  fetchBountyCreations(client as unknown as BountiesClient, { bountyManager: BOUNTY_MANAGER, fromBlock: 1n });

describe("fetchBountyCreations", () => {
  it("maps each bounty id to its owner, issue URL and creation time", async () => {
    const creations = await read(fakeClient([created(1n, USER1, ISSUE_1, 3n), created(2n, USER2, ISSUE_2, 20_001n)]));

    expect([...creations.values()]).toEqual([
      { id: 1n, owner: USER1, issueUrl: ISSUE_1, createdAt: 1_794_000_003n },
      { id: 2n, owner: USER2, issueUrl: ISSUE_2, createdAt: 1_794_020_001n },
    ]);
    expect(creations.get(2n)?.issueUrl).toBe(ISSUE_2);
  });

  it("reads the bounty manager's BountyCreated events in chunks, up to a fresh block number", async () => {
    const client = fakeClient([]);

    await fetchBountyCreations(client as unknown as BountiesClient, {
      bountyManager: BOUNTY_MANAGER,
      fromBlock: 1n,
      chunkSize: 10_000n,
    });

    expect(client.getBlockNumber).toHaveBeenCalledWith({ cacheTime: 0 });
    expect(client.getContractEvents).toHaveBeenCalledTimes(3);
    expect(client.getContractEvents).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ address: BOUNTY_MANAGER, eventName: "BountyCreated", fromBlock: 1n, toBlock: 10_000n }),
    );
    expect(client.getContractEvents).toHaveBeenNthCalledWith(3, expect.objectContaining({ fromBlock: 20_001n, toBlock: 25_000n }));
  });

  it("reads each creation block's timestamp once", async () => {
    const client = fakeClient([created(1n, USER1, ISSUE_1, 3n), created(2n, USER2, ISSUE_2, 3n)]);

    await read(client);

    expect(client.getBlock).toHaveBeenCalledOnce();
  });
});

describe("joinBounties", () => {
  const first: OnchainBounty = { state: 0, owner: USER1, rewardLadder: LADDER, deadline: 1_800_000_000n };
  const second: OnchainBounty = { state: 3, owner: USER2, rewardLadder: LADDER, deadline: 1_800_500_000n };
  const creationOf = (id: bigint, owner: Address, issueUrl: string): [bigint, BountyCreation] => [
    id,
    { id, owner, issueUrl, createdAt: 1_794_000_000n + id },
  ];

  it("gives each on-chain bounty (id = position + 1) its issue URL and creation time, newest first", () => {
    const creations = new Map([creationOf(1n, USER1, ISSUE_1), creationOf(2n, USER2, ISSUE_2)]);

    expect(joinBounties([first, second], creations)).toEqual([
      { ...second, id: 2n, issueUrl: ISSUE_2, createdAt: 1_794_000_002n },
      { ...first, id: 1n, issueUrl: ISSUE_1, createdAt: 1_794_000_001n },
    ]);
  });

  it("leaves out a bounty whose creation event is missing", () => {
    const creations = new Map([creationOf(2n, USER2, ISSUE_2)]);

    expect(joinBounties([first, second], creations).map((bounty) => bounty.id)).toEqual([2n]);
  });
});
