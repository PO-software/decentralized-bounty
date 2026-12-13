import { type Address, BaseError, ContractFunctionRevertedError, encodeErrorResult, HttpRequestError } from "viem";
import { describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import { blockTime, bmEvent, scanOf, txOf } from "../test/events";
import type { BountyView } from "./bounties";
import { checkShare, claimableShares, mySharesOf, pastClaim, type Share, shareAmount, shareOf, winnerReward } from "./claims";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const USER3: Address = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
const USER4: Address = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const USER5: Address = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
const USER6: Address = "0x976EA74026E726554dB657fA54763abd0C3a0aa9";
const USER7: Address = "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955";
const LINT = 10n ** 18n;

const HUNTER_2: Share = { role: "hunter", submissionId: 2n };

/** Bounty 7, closed: submission #2 won tier 2. Ladder 100/200/300/400 LINT, 3 seats, fee 5, stake 5. */
const CLOSED: BountyView = {
  id: 7n,
  state: 3,
  owner: USER1,
  rewardLadder: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
  reviewerSeats: 3,
  reviewersJoined: 3,
  reviewerFee: 5n * LINT,
  hunterStake: 5n * LINT,
  issueUrl: "https://github.com/PO-software/decentralized-bounty-testing/issues/3",
  createdAt: 1_794_000_000n,
  registrationEnd: 1_796_000_000n,
  deadline: 1_798_000_000n,
  reviewEnd: 1_800_000_000n,
  winningSubmissionId: 2n,
  bestScore: 2,
  submissionCount: 1n,
};

/** What a node raises when the simulated claim reverts with `errorName`, as viem wraps it. */
function revertedWith(errorName: string) {
  const reverted = new ContractFunctionRevertedError({
    abi: bountyManagerAbi,
    functionName: "submissionClaim",
    data: encodeErrorResult({ abi: bountyManagerAbi, errorName } as Parameters<typeof encodeErrorResult>[0]),
  });
  return new BaseError("Execution reverted", { cause: reverted });
}

const passing = () => ({ simulateContract: vi.fn(async () => ({ result: undefined })) });
const refusing = (errorName: string) => ({
  simulateContract: vi.fn(async () => {
    throw revertedWith(errorName);
  }),
});

describe("shareOf", () => {
  const p = {
    owner: USER1,
    reviewers: [USER3, USER4, USER5],
    submissions: [
      { id: 1n, hunter: USER6 },
      { id: 2n, hunter: USER2 },
    ],
  };

  it("finds the wallet's one role, whatever the case of its address", () => {
    expect(shareOf({ ...p, account: USER1 })).toEqual({ role: "owner" });
    expect(shareOf({ ...p, account: USER3.toLowerCase() as Address })).toEqual({ role: "reviewer" });
    expect(shareOf({ ...p, account: USER2 })).toEqual(HUNTER_2);
    expect(shareOf({ ...p, account: USER7 })).toBeUndefined();
  });
});

describe("shareAmount", () => {
  it("adds up each role's share of a closed bounty", () => {
    expect(shareAmount(CLOSED, HUNTER_2)).toBe(205n * LINT); // the winner: tier 2 + the stake back
    expect(shareAmount(CLOSED, { role: "hunter", submissionId: 1n })).toBe(5n * LINT);
    expect(shareAmount(CLOSED, { role: "reviewer" })).toBe(5n * LINT);
    expect(shareAmount(CLOSED, { role: "owner" })).toBe(200n * LINT); // 400 − 200
  });

  it("gives the owner nothing after a top-tier win, and the whole max reward with no winner", () => {
    expect(shareAmount({ ...CLOSED, bestScore: 4 }, { role: "owner" })).toBe(0n);
    expect(shareAmount({ ...CLOSED, bestScore: 0, winningSubmissionId: 0n }, { role: "owner" })).toBe(400n * LINT);
  });

  it("gives the owner of a cancelled bounty the max reward and every seat's fee back", () => {
    expect(shareAmount({ ...CLOSED, state: 4, bestScore: 0, winningSubmissionId: 0n }, { role: "owner" })).toBe(
      415n * LINT,
    );
  });

  it("winnerReward is the winning tier's reward, 0 with no winner", () => {
    expect(winnerReward(CLOSED)).toBe(200n * LINT);
    expect(winnerReward({ ...CLOSED, bestScore: 0 })).toBe(0n);
  });
});

describe("checkShare", () => {
  const P = { bountyManager: BOUNTY_MANAGER, account: USER2, bountyId: 7n, share: HUNTER_2 };

  it("says claimable when the dry run of the claim passes, from the wallet", async () => {
    const client = passing();

    expect(await checkShare(client as never, P)).toEqual({ status: "claimable" });
    expect(client.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: BOUNTY_MANAGER, functionName: "submissionClaim", args: [7n, 2n], account: USER2 }),
    );
  });

  it("dry-runs the reviewer's and the owner's claims with the bounty id only", async () => {
    const client = passing();
    await checkShare(client as never, { ...P, share: { role: "reviewer" } });
    await checkShare(client as never, { ...P, share: { role: "owner" } });

    expect(client.simulateContract).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ functionName: "reviewerBountyClaim", args: [7n] }),
    );
    expect(client.simulateContract).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ functionName: "ownerBountyClaim", args: [7n] }),
    );
  });

  it("maps the contract's refusals", async () => {
    expect(await checkShare(refusing("SubmissionAlreadyClaimed") as never, P)).toEqual({ status: "claimed" });
    expect(await checkShare(refusing("BountyAlreadyClaimed") as never, { ...P, share: { role: "owner" } })).toEqual({
      status: "claimed",
    });
    expect(await checkShare(refusing("SubmissionStakeBurned") as never, P)).toEqual({ status: "burned" });
    expect(await checkShare(refusing("BountyNotClosed") as never, { ...P, share: { role: "reviewer" } })).toEqual({
      status: "no-fee",
    });
    expect(await checkShare(refusing("NotBountyOwner") as never, { ...P, share: { role: "owner" } })).toEqual({
      status: "refused",
      message: "Only the bounty's owner can claim this.",
    });
  });

  it("throws when the node can't be asked, so the question can be asked again", async () => {
    const client = {
      simulateContract: vi.fn(async () => {
        throw new HttpRequestError({ url: "http://127.0.0.1:8545" });
      }),
    };

    await expect(checkShare(client as never, P)).rejects.toBeInstanceOf(HttpRequestError);
  });
});

describe("pastClaim", () => {
  it("finds the claim of a hunter's share: its amount, transaction and time", () => {
    const scan = scanOf({
      bountyManager: [
        bmEvent("SubmissionClaimed", { hunter: USER2, bountyId: 7n, submissionId: 1n, claimedAmount: 5n * LINT }, 30n),
        bmEvent("SubmissionClaimed", { hunter: USER2, bountyId: 7n, submissionId: 2n, claimedAmount: 205n * LINT }, 40n),
      ],
    });

    expect(pastClaim(scan, { account: USER2, bountyId: 7n, share: HUNTER_2 })).toEqual({
      amount: 205n * LINT,
      txHash: txOf(40n),
      timestamp: blockTime(40n),
    });
  });

  it("matches the reviewer's and the owner's claims by their own wallet field", () => {
    const scan = scanOf({
      bountyManager: [
        bmEvent("ReviewerBountyClaimed", { reviewer: USER3, bountyId: 7n, claimedAmount: 1n }, 30n),
        bmEvent("ReviewerBountyClaimed", { reviewer: USER2, bountyId: 7n, claimedAmount: 5n * LINT }, 31n),
        bmEvent("OwnerBountyClaimed", { owner: USER2, bountyId: 7n, claimedAmount: 300n * LINT }, 32n),
      ],
    });

    expect(pastClaim(scan, { account: USER2, bountyId: 7n, share: { role: "reviewer" } })?.amount).toBe(5n * LINT);
    expect(pastClaim(scan, { account: USER2, bountyId: 7n, share: { role: "owner" } })?.amount).toBe(300n * LINT);
    expect(pastClaim(scan, { account: USER3, bountyId: 7n, share: { role: "owner" } })).toBeUndefined();
  });

  it("finds nothing for a share not claimed yet", () => {
    expect(pastClaim(scanOf({}), { account: USER2, bountyId: 7n, share: HUNTER_2 })).toBeUndefined();
  });
});

/** USER1 owns bounty 3, sits on 4 and 5, and locked submission #2 of 6; USER2 and USER3 act elsewhere. */
const SHARES_SCAN = scanOf({
  bountyManager: [
    bmEvent("BountyCreated", { owner: USER1, id: 3n, issueUrl: "https://github.com/a/b/issues/1", bountyFees: 10n * LINT }, 3n),
    bmEvent("BountyCreated", { owner: USER2, id: 4n, issueUrl: "https://github.com/a/b/issues/2", bountyFees: 10n * LINT }, 4n),
    bmEvent("ReviewerJoinedBounty", { reviewer: USER1, bountyId: 4n }, 5n),
    bmEvent("ReviewerJoinedBounty", { reviewer: USER1, bountyId: 5n }, 6n),
    bmEvent("ReviewerJoinedBounty", { reviewer: USER3, bountyId: 6n }, 7n),
    bmEvent("SubmissionPreRegistered", { hunter: USER1, bountyId: 6n, submissionId: 2n }, 8n),
  ],
});

describe("mySharesOf", () => {
  it("finds the wallet's bounties from the three events that name it", () => {
    expect(mySharesOf(SHARES_SCAN, USER1)).toEqual(
      new Map<bigint, Share>([
        [3n, { role: "owner" }],
        [4n, { role: "reviewer" }],
        [5n, { role: "reviewer" }],
        [6n, HUNTER_2],
      ]),
    );
    expect(mySharesOf(SHARES_SCAN, USER3)).toEqual(new Map<bigint, Share>([[6n, { role: "reviewer" }]]));
  });
});

describe("claimableShares", () => {
  it("keeps only the shares the contract would pay, newest bounty first, and dry-runs only ended bounties", async () => {
    const b6 = { ...CLOSED, id: 6n }; // USER1 won it: 205
    const b5 = { ...CLOSED, id: 5n }; // reviewer, already claimed
    const b4 = { ...CLOSED, id: 4n, state: 1 }; // still open: no dry run
    const b3 = { ...CLOSED, id: 3n, bestScore: 4 }; // owner after a top-tier win: 0
    const client = {
      simulateContract: vi.fn(async ({ args }: { args: readonly bigint[] }) => {
        if (args[0] === 5n) throw revertedWith("BountyAlreadyClaimed");
        return { result: undefined };
      }),
    };

    const rows = await claimableShares(client as never, {
      scan: SHARES_SCAN,
      bountyManager: BOUNTY_MANAGER,
      account: USER1,
      bounties: [b6, b5, b4, b3],
    });

    expect(rows).toEqual([{ bounty: b6, share: HUNTER_2, amount: 205n * LINT }]);
    expect(client.simulateContract.mock.calls.map(([call]) => call.args[0])).toEqual([6n, 5n, 3n]);
  });
});
