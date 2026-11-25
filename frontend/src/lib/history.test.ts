import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  type Hash,
  HttpRequestError,
} from "viem";
import { describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import type { BountyView } from "./bounties";
import { fetchHistory } from "./history";

const SHOP: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const BOUNTY_MANAGER: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const LINT = 10n ** 18n;
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hash;

/** Ladder 1,000 / 2,500 / 5,000 / 10,000 LINT, 3 seats, fee 100, stake 50. */
const bounty = (id: bigint, p: Partial<BountyView> = {}): BountyView => ({
  id,
  state: 3,
  owner: USER1,
  rewardLadder: [1000n * LINT, 2500n * LINT, 5000n * LINT, 10000n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 100n * LINT,
  hunterStake: 50n * LINT,
  issueUrl: `https://github.com/acme/vault/issues/${id}`,
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_798_000_000n,
  reviewEnd: 1_800_000_000n,
  winningSubmissionId: 0n,
  bestScore: 0,
  ...p,
});
const B1 = bounty(1n, { winningSubmissionId: 1n, bestScore: 2 }); // closed, #1 won tier 2
const B2 = bounty(2n, { winningSubmissionId: 1n, bestScore: 4 });
const B3 = bounty(3n, { owner: USER2 }); // closed, no winner
const B4 = bounty(4n, { state: 2 }); // in review
const BOUNTIES = [B4, B3, B2, B1];

type FakeLog = { args: Record<string, unknown>; blockNumber: bigint; logIndex: number; transactionHash: Hash };
const log = (blockNumber: bigint, args: Record<string, unknown>, logIndex = 0): FakeLog => ({
  args,
  blockNumber,
  logIndex,
  transactionHash: hash(Number(blockNumber) * 10 + logIndex),
});

/** What a node raises when the simulated claim reverts with `errorName`, as viem wraps it. */
function revertedWith(errorName: string) {
  const reverted = new ContractFunctionRevertedError({
    abi: bountyManagerAbi,
    functionName: "submissionClaim",
    data: encodeErrorResult({ abi: bountyManagerAbi, errorName } as Parameters<typeof encodeErrorResult>[0]),
  });
  return new BaseError("Execution reverted", { cause: reverted });
}

/** A node holding the shop's purchases and the bounty manager's logs by event name; block N has timestamp 1_800_000_000 + N. */
function fakeClient(
  logs: Record<string, FakeLog[]>,
  purchases: FakeLog[] = [],
  simulateContract = vi.fn(async (_call: { functionName: string; args: readonly bigint[] }) => ({ result: undefined })),
) {
  const inRange = (l: FakeLog, { fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) =>
    l.blockNumber >= fromBlock && l.blockNumber <= toBlock;
  return {
    getBlockNumber: vi.fn(async () => 100n),
    getContractEvents: vi.fn(async (range: { fromBlock: bigint; toBlock: bigint }) => purchases.filter((l) => inRange(l, range))),
    getLogs: vi.fn(async (p: { event: { name: string }; fromBlock: bigint; toBlock: bigint }) =>
      (logs[p.event.name] ?? []).filter((l) => inRange(l, p)),
    ),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: 1_800_000_000n + blockNumber })),
    simulateContract,
  };
}

const P = {
  shop: SHOP,
  bountyManager: BOUNTY_MANAGER,
  account: USER2,
  shopFromBlock: 1n,
  bountyManagerFromBlock: 2n,
  rate: 1000n,
  bounties: BOUNTIES,
};

describe("fetchHistory", () => {
  it("lists purchases, bounties created, stakes and claims of the wallet, newest first, with signed amounts", async () => {
    const client = fakeClient(
      {
        BountyCreated: [log(5n, { owner: USER2, id: 3n, issueUrl: B3.issueUrl })],
        SubmissionPreRegistered: [log(8n, { hunter: USER2, bountyId: 1n, submissionId: 2n })],
        SubmissionClaimed: [log(40n, { hunter: USER2, bountyId: 1n, submissionId: 2n, claimedAmount: 50n * LINT })],
        OwnerBountyClaimed: [log(41n, { owner: USER2, bountyId: 3n, claimedAmount: 10000n * LINT })],
        ReviewerBountyClaimed: [log(42n, { reviewer: USER2, bountyId: 2n, claimedAmount: 100n * LINT })],
      },
      [log(3n, { buyer: USER2, amount: 21000n * LINT })],
    );

    const rows = await fetchHistory(client as never, P);

    expect(rows).toMatchObject([
      { kind: "claimed", bountyId: 2n, what: "reviewer fee", delta: 100n * LINT, timestamp: 1_800_000_042n },
      { kind: "claimed", bountyId: 3n, what: "owner refund", delta: 10000n * LINT },
      { kind: "claimed", bountyId: 1n, what: "stake back", delta: 50n * LINT },
      { kind: "stake", bountyId: 1n, submissionId: 2n, delta: -50n * LINT, burned: false },
      { kind: "created", bountyId: 3n, delta: -10300n * LINT, txHash: hash(50) },
      { kind: "bought", eth: 21n * 10n ** 18n, delta: 21000n * LINT, timestamp: 1_800_000_003n },
    ]);
    for (const args of [{ owner: USER2 }, { hunter: USER2 }, { reviewer: USER2 }]) {
      expect(client.getLogs).toHaveBeenCalledWith(expect.objectContaining({ address: BOUNTY_MANAGER, args }));
    }
    expect(client.simulateContract).not.toHaveBeenCalled(); // the only stake was claimed
  });

  it("names a winner's claim reward + stake", async () => {
    const client = fakeClient({
      SubmissionClaimed: [log(40n, { hunter: USER2, bountyId: 1n, submissionId: 1n, claimedAmount: 2550n * LINT })],
    });

    expect(await fetchHistory(client as never, P)).toMatchObject([
      { kind: "claimed", bountyId: 1n, what: "reward + stake", delta: 2550n * LINT },
    ]);
  });

  it("orders two rows of one block by their position in it", async () => {
    const client = fakeClient({
      SubmissionPreRegistered: [log(50n, { hunter: USER2, bountyId: 4n, submissionId: 1n }, 1)],
      ReviewerBountyClaimed: [log(50n, { reviewer: USER2, bountyId: 2n, claimedAmount: 100n * LINT }, 3)],
    });

    const rows = await fetchHistory(client as never, P);

    expect(rows.map((row) => row.kind)).toEqual(["claimed", "stake"]);
  });

  it("marks a stake burned when the contract says so", async () => {
    const simulate = vi.fn(async () => {
      throw revertedWith("SubmissionStakeBurned");
    });
    const client = fakeClient({ SubmissionPreRegistered: [log(8n, { hunter: USER2, bountyId: 1n, submissionId: 3n })] }, [], simulate);

    expect(await fetchHistory(client as never, P)).toMatchObject([{ kind: "stake", bountyId: 1n, submissionId: 3n, burned: true }]);
    expect(simulate).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "submissionClaim", args: [1n, 3n], account: USER2 }),
    );
  });

  it("asks no dry run for a claimed stake, or for one on a bounty not closed", async () => {
    const client = fakeClient({
      SubmissionPreRegistered: [
        log(8n, { hunter: USER2, bountyId: 1n, submissionId: 2n }),
        log(9n, { hunter: USER2, bountyId: 4n, submissionId: 1n }),
      ],
      SubmissionClaimed: [log(40n, { hunter: USER2, bountyId: 1n, submissionId: 2n, claimedAmount: 50n * LINT })],
    });

    const rows = await fetchHistory(client as never, P);

    expect(rows.filter((row) => row.kind === "stake")).toMatchObject([{ burned: false }, { burned: false }]);
    expect(client.simulateContract).not.toHaveBeenCalled();
  });

  it("keeps the history when the burned check can't be asked", async () => {
    const simulate = vi.fn(async () => {
      throw new HttpRequestError({ url: "http://127.0.0.1:8545" });
    });
    const client = fakeClient({ SubmissionPreRegistered: [log(8n, { hunter: USER2, bountyId: 1n, submissionId: 3n })] }, [], simulate);

    expect(await fetchHistory(client as never, P)).toMatchObject([{ kind: "stake", burned: false }]);
  });

  it("leaves out a row whose bounty isn't known yet", async () => {
    const client = fakeClient({ BountyCreated: [log(5n, { owner: USER2, id: 9n, issueUrl: "x" })] });

    expect(await fetchHistory(client as never, P)).toEqual([]);
  });
});
