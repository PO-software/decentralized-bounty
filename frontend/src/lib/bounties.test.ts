import type { Address } from "viem";
import { describe, expect, it, vi } from "vitest";

import {
  activeBountyFor,
  type BountiesClient,
  type BountyCreation,
  type BountyView,
  fetchBountyCreations,
  joinBounties,
  type OnchainBounty,
} from "./bounties";
import { parseIssueUrl } from "./issueUrl";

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
  const first: OnchainBounty = {
    state: 0,
    owner: USER1,
    rewardLadder: LADDER,
    reviewersCount: 1,
    reviewersMaxCount: 3,
    reviewersFees: 5n * 10n ** 18n,
    huntersStake: 5n * 10n ** 18n,
    reviewersRegistrationDeadline: 1_796_000_000n,
    openBountyDeadline: 1_800_000_000n,
    reviewDeadline: 1_800_300_000n,
    winningSubmissionId: 0n,
    bestScore: 0,
  };
  const second: OnchainBounty = {
    state: 3,
    owner: USER2,
    rewardLadder: LADDER,
    reviewersCount: 5,
    reviewersMaxCount: 5,
    reviewersFees: 7n * 10n ** 18n,
    huntersStake: 6n * 10n ** 18n,
    reviewersRegistrationDeadline: 1_796_500_000n,
    openBountyDeadline: 1_800_500_000n,
    reviewDeadline: 1_800_800_000n,
    winningSubmissionId: 4n,
    bestScore: 2,
  };
  const creationOf = (id: bigint, owner: Address, issueUrl: string): [bigint, BountyCreation] => [
    id,
    { id, owner, issueUrl, createdAt: 1_794_000_000n + id },
  ];

  it("gives each on-chain bounty (id = position + 1) its seats taken, dates, result, issue URL and creation time, newest first", () => {
    const creations = new Map([creationOf(1n, USER1, ISSUE_1), creationOf(2n, USER2, ISSUE_2)]);

    expect(joinBounties([first, second], creations)).toEqual([
      {
        id: 2n,
        state: 3,
        owner: USER2,
        rewardLadder: LADDER,
        reviewerSeats: 5,
        reviewersJoined: 5,
        reviewerFee: 7n * 10n ** 18n,
        hunterStake: 6n * 10n ** 18n,
        issueUrl: ISSUE_2,
        createdAt: 1_794_000_002n,
        registrationEnd: 1_796_500_000n,
        deadline: 1_800_500_000n,
        reviewEnd: 1_800_800_000n,
        winningSubmissionId: 4n,
        bestScore: 2,
      },
      {
        id: 1n,
        state: 0,
        owner: USER1,
        rewardLadder: LADDER,
        reviewerSeats: 3,
        reviewersJoined: 1,
        reviewerFee: 5n * 10n ** 18n,
        hunterStake: 5n * 10n ** 18n,
        issueUrl: ISSUE_1,
        createdAt: 1_794_000_001n,
        registrationEnd: 1_796_000_000n,
        deadline: 1_800_000_000n,
        reviewEnd: 1_800_300_000n,
        winningSubmissionId: 0n,
        bestScore: 0,
      },
    ]);
  });

  it("leaves out a bounty whose creation event is missing", () => {
    const creations = new Map([creationOf(2n, USER2, ISSUE_2)]);

    expect(joinBounties([first, second], creations).map((bounty) => bounty.id)).toEqual([2n]);
  });
});

describe("activeBountyFor", () => {
  const NOW = 1_800_000_000n;
  // Reviewers join until NOW + 100, deadline NOW + 1000, review until NOW + 2000: in reviewer registration at NOW.
  const bounty = (id: bigint, issueUrl: string, p: Partial<BountyView> = {}): BountyView => ({
    id,
    state: 0,
    owner: USER1,
    rewardLadder: LADDER,
    reviewerSeats: 3,
    reviewersJoined: 0,
    reviewerFee: 5n * LINT,
    hunterStake: 5n * LINT,
    issueUrl,
    createdAt: NOW - 10n,
    registrationEnd: NOW + 100n,
    deadline: NOW + 1000n,
    reviewEnd: NOW + 2000n,
    winningSubmissionId: 0n,
    bestScore: 0,
    ...p,
  });
  const issue = parseIssueUrl("https://github.com/Acme/Vault/issues/7")!;

  it("finds a bounty on the same issue, whatever the case or form of its stored URL", () => {
    const found = activeBountyFor(issue, [bounty(3n, "https://www.github.com/acme/vault/issues/7/")], NOW);

    expect(found?.bounty.id).toBe(3n);
    expect(found?.phase).toBe("reviewers-join");
  });

  it("counts open, in review and ended bounties as still covering the issue", () => {
    const open = bounty(3n, issue.url, { state: 1, registrationEnd: NOW - 1n });
    const review = bounty(4n, issue.url, { state: 1, registrationEnd: NOW - 100n, deadline: NOW - 1n });
    const ended = bounty(5n, issue.url, { state: 1, registrationEnd: NOW - 100n, deadline: NOW - 50n, reviewEnd: NOW - 1n });
    const neverFilled = bounty(6n, issue.url, { registrationEnd: NOW - 1n });

    expect(activeBountyFor(issue, [open], NOW)?.phase).toBe("open");
    expect(activeBountyFor(issue, [review], NOW)?.phase).toBe("review");
    expect(activeBountyFor(issue, [ended], NOW)?.phase).toBe("ended");
    expect(activeBountyFor(issue, [neverFilled], NOW)?.phase).toBe("ended");
  });

  it("ignores closed and cancelled bounties: the issue is free again", () => {
    const closed = bounty(3n, issue.url, { state: 3 });
    const cancelled = bounty(4n, issue.url, { state: 4 });

    expect(activeBountyFor(issue, [closed, cancelled], NOW)).toBeUndefined();
  });

  it("ignores other issues and stored addresses that aren't GitHub issues", () => {
    const others = [bounty(3n, "https://github.com/acme/vault/issues/8"), bounty(4n, "https://evil.example/issues/7")];

    expect(activeBountyFor(issue, others, NOW)).toBeUndefined();
  });

  it("returns the first active one in the list order (newest first)", () => {
    const list = [bounty(5n, issue.url, { state: 3 }), bounty(4n, issue.url), bounty(2n, issue.url)];

    expect(activeBountyFor(issue, list, NOW)?.bounty.id).toBe(4n);
  });
});
