import { type Address, BaseError, ContractFunctionRevertedError, encodeErrorResult, HttpRequestError } from "viem";
import { describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import { blockTime, bmEvent, scanOf, shopEvent, txOf } from "../test/events";
import type { BountyView } from "./bounties";
import type { EventScan } from "./events";
import { fetchHistory } from "./history";

const BOUNTY_MANAGER: Address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const LINT = 10n ** 18n;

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
  issueUrl: `https://github.com/PO-software/decentralized-bounty-testing/issues/${id}`,
  createdAt: 1_790_000_000n,
  registrationEnd: 1_792_000_000n,
  deadline: 1_798_000_000n,
  reviewEnd: 1_800_000_000n,
  winningSubmissionId: 0n,
  bestScore: 0,
  submissionCount: 1n,
  ...p,
});
const B1 = bounty(1n, { winningSubmissionId: 1n, bestScore: 2 }); // closed, #1 won tier 2
const B2 = bounty(2n, { winningSubmissionId: 1n, bestScore: 4 });
const B3 = bounty(3n, { owner: USER2 }); // closed, no winner
const B4 = bounty(4n, { state: 2 }); // in review
const BOUNTIES = [B4, B3, B2, B1];

/** What a node raises when the simulated claim reverts with `errorName`, as viem wraps it. */
function revertedWith(errorName: string) {
  const reverted = new ContractFunctionRevertedError({
    abi: bountyManagerAbi,
    functionName: "submissionClaim",
    data: encodeErrorResult({ abi: bountyManagerAbi, errorName } as Parameters<typeof encodeErrorResult>[0]),
  });
  return new BaseError("Execution reverted", { cause: reverted });
}

const passing = () => vi.fn(async (_call: { functionName: string; args: readonly bigint[] }) => ({ result: undefined }));

const P = { bountyManager: BOUNTY_MANAGER, account: USER2, rate: 1000n, bounties: BOUNTIES };
const historyOf = (scan: EventScan, simulateContract = passing()) => fetchHistory({ simulateContract } as never, { ...P, scan });

describe("fetchHistory", () => {
  it("lists purchases, bounties created, stakes and claims of the wallet, newest first, with signed amounts", async () => {
    const simulate = passing();
    const scan = scanOf({
      shop: [
        shopEvent("TokenPurchased", { buyer: USER2, amount: 21000n * LINT }, 3n),
        shopEvent("TokenPurchased", { buyer: USER1, amount: 5n * LINT }, 4n), // someone else
      ],
      bountyManager: [
        bmEvent("BountyCreated", { owner: USER2, id: 3n, issueUrl: B3.issueUrl, bountyFees: 10n * LINT }, 5n),
        bmEvent("BountyCreated", { owner: USER1, id: 2n, issueUrl: B2.issueUrl, bountyFees: 10n * LINT }, 6n), // someone else's
        bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 1n, submissionId: 2n }, 8n),
        bmEvent("SubmissionPreRegistered", { hunter: USER1, bountyId: 1n, submissionId: 1n }, 9n), // someone else's
        bmEvent("SubmissionClaimed", { hunter: USER2, bountyId: 1n, submissionId: 2n, claimedAmount: 50n * LINT }, 40n),
        bmEvent("OwnerBountyClaimed", { owner: USER2, bountyId: 3n, claimedAmount: 10000n * LINT }, 41n),
        bmEvent("ReviewerBountyClaimed", { reviewer: USER2, bountyId: 2n, claimedAmount: 100n * LINT }, 42n),
        bmEvent("ReviewerBountyClaimed", { reviewer: USER1, bountyId: 2n, claimedAmount: 100n * LINT }, 43n), // someone else's
      ],
    });

    const rows = await historyOf(scan, simulate);

    expect(rows).toMatchObject([
      { kind: "claimed", bountyId: 2n, what: "reviewer fee", delta: 100n * LINT, timestamp: blockTime(42n) },
      { kind: "claimed", bountyId: 3n, what: "owner refund", delta: 10000n * LINT },
      { kind: "claimed", bountyId: 1n, what: "stake back", delta: 50n * LINT },
      { kind: "stake", bountyId: 1n, submissionId: 2n, delta: -50n * LINT, burned: false },
      { kind: "created", bountyId: 3n, creationFee: 10n * LINT, delta: -10310n * LINT, txHash: txOf(5n) }, // 10,300 locked + 10 burned
      { kind: "bought", eth: 21n * 10n ** 18n, delta: 21000n * LINT, timestamp: blockTime(3n) },
    ]);
    expect(rows).toHaveLength(6);
    expect(simulate).not.toHaveBeenCalled(); // the only stake was claimed
  });

  it("counts no creation fee when the bounty was created with none", async () => {
    const scan = scanOf({
      bountyManager: [bmEvent("BountyCreated", { owner: USER2, id: 3n, issueUrl: B3.issueUrl, bountyFees: 0n }, 5n)],
    });

    expect(await historyOf(scan)).toMatchObject([{ kind: "created", bountyId: 3n, creationFee: 0n, delta: -10300n * LINT }]);
  });

  it("names a winner's claim reward + stake", async () => {
    const scan = scanOf({
      bountyManager: [
        bmEvent("SubmissionClaimed", { hunter: USER2, bountyId: 1n, submissionId: 1n, claimedAmount: 2550n * LINT }, 40n),
      ],
    });

    expect(await historyOf(scan)).toMatchObject([
      { kind: "claimed", bountyId: 1n, what: "reward + stake", delta: 2550n * LINT },
    ]);
  });

  it("orders two rows of one block by their position in it", async () => {
    const scan = scanOf({
      bountyManager: [
        bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 4n, submissionId: 1n }, 50n, { logIndex: 1 }),
        bmEvent("ReviewerBountyClaimed", { reviewer: USER2, bountyId: 2n, claimedAmount: 100n * LINT }, 50n, { logIndex: 3 }),
      ],
    });

    const rows = await historyOf(scan);

    expect(rows.map((row) => row.kind)).toEqual(["claimed", "stake"]);
  });

  it("marks a stake burned when the contract says so", async () => {
    const simulate = vi.fn(async () => {
      throw revertedWith("SubmissionStakeBurned");
    });
    const scan = scanOf({ bountyManager: [bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 1n, submissionId: 3n }, 8n)] });

    expect(await historyOf(scan, simulate)).toMatchObject([{ kind: "stake", bountyId: 1n, submissionId: 3n, burned: true }]);
    expect(simulate).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "submissionClaim", args: [1n, 3n], account: USER2 }),
    );
  });

  it("asks no dry run for a claimed stake, or for one on a bounty not closed", async () => {
    const simulate = passing();
    const scan = scanOf({
      bountyManager: [
        bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 1n, submissionId: 2n }, 8n),
        bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 4n, submissionId: 1n }, 9n),
        bmEvent("SubmissionClaimed", { hunter: USER2, bountyId: 1n, submissionId: 2n, claimedAmount: 50n * LINT }, 40n),
      ],
    });

    const rows = await historyOf(scan, simulate);

    expect(rows.filter((row) => row.kind === "stake")).toMatchObject([{ burned: false }, { burned: false }]);
    expect(simulate).not.toHaveBeenCalled();
  });

  it("keeps the history when the burned check can't be asked", async () => {
    const simulate = vi.fn(async () => {
      throw new HttpRequestError({ url: "http://127.0.0.1:8545" });
    });
    const scan = scanOf({ bountyManager: [bmEvent("SubmissionPreRegistered", { hunter: USER2, bountyId: 1n, submissionId: 3n }, 8n)] });

    expect(await historyOf(scan, simulate)).toMatchObject([{ kind: "stake", burned: false }]);
  });

  it("leaves out a row whose bounty isn't known yet", async () => {
    const scan = scanOf({ bountyManager: [bmEvent("BountyCreated", { owner: USER2, id: 9n, issueUrl: "x", bountyFees: 0n }, 5n)] });

    expect(await historyOf(scan)).toEqual([]);
  });
});
