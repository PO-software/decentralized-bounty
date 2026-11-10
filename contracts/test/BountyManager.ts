import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, type Hash, zeroAddress } from "viem";

const WEEK = 7 * 24 * 60 * 60;
// A bounty must last at least the reviewer registration period plus the open period.
const MIN_DELAY = BigInt(2 * 4 * WEEK);
type Ladder = readonly [bigint, bigint, bigint, bigint];
const LADDER: Ladder = [100n, 200n, 300n, 400n].map((lint) => lint * 10n ** 18n) as unknown as Ladder;
const ISSUE = "https://github.com/PO-software/decentralized-bounty/issues/12";

/** LADDER with one tier replaced. */
const withTier = (index: number, value: bigint) => LADDER.map((v, i) => (i === index ? value : v)) as unknown as Ladder;

describe("BountyManager", async () => {
  const { viem, networkHelpers } = await network.create();
  // The deployer only pays gas; `admin` is the initial owner passed to the constructor.
  const [deployer, admin, user1, user2] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const ADMIN = getAddress(admin.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);

  async function deployBountyManager() {
    const bountyManager = await viem.deployContract("BountyManager", [ADMIN]);
    return { bountyManager };
  }

  describe("deployment", () => {
    it("makes the initial owner the owner, not the deployer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      assert.equal(await bountyManager.read.owner(), ADMIN);
      assert.notEqual(ADMIN, DEPLOYER);
    });

    it("rejects the zero address as initial owner", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomErrorWithArgs(
        viem.deployContract("BountyManager", [zeroAddress]) as unknown as Promise<Hash>,
        bountyManager,
        "OwnableInvalidOwner",
        [zeroAddress],
      );
    });

    it("requires 4 weeks of reviewer registration and 4 weeks open", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      assert.equal(await bountyManager.read.minDelayForReviewersRegistration(), 4 * WEEK);
      assert.equal(await bountyManager.read.minDelayForOpenBounty(), 4 * WEEK);
    });
  });

  describe("two-step ownership transfer", () => {
    it("keeps the current owner until the new one accepts", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await bountyManager.write.transferOwnership([USER1], { account: admin.account });
      assert.equal(await bountyManager.read.owner(), ADMIN);
      assert.equal(await bountyManager.read.pendingOwner(), USER1);

      await bountyManager.write.acceptOwnership({ account: user1.account });
      assert.equal(await bountyManager.read.owner(), USER1);
      assert.equal(await bountyManager.read.pendingOwner(), zeroAddress);
    });
  });

  describe("reviewer whitelist", () => {
    // The whitelist has no getter yet: its events are what the frontend (and these tests) can see.
    it("emits ReviewerAdded when the owner adds a reviewer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.emitWithArgs(
        bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account }),
        bountyManager,
        "ReviewerAdded",
        [USER1],
      );
    });

    it("emits ReviewerRemoved when the owner removes a reviewer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.removeReviewerFromWhitelist([USER1], { account: admin.account }),
        bountyManager,
        "ReviewerRemoved",
        [USER1],
      );
    });

    it("reverts with OwnableUnauthorizedAccount when anyone else adds a reviewer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomErrorWithArgs(
        bountyManager.write.addReviewerToWhitelist([USER1], { account: user1.account }),
        bountyManager,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("reverts with OwnableUnauthorizedAccount when anyone else removes a reviewer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });

      await viem.assertions.revertWithCustomErrorWithArgs(
        bountyManager.write.removeReviewerFromWhitelist([USER1], { account: user2.account }),
        bountyManager,
        "OwnableUnauthorizedAccount",
        [USER2],
      );
    });

    it("gives the deployer no rights", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomErrorWithArgs(
        bountyManager.write.addReviewerToWhitelist([USER1], { account: deployer.account }),
        bountyManager,
        "OwnableUnauthorizedAccount",
        [DEPLOYER],
      );
    });
  });

  describe("bountyCount and getBounty", () => {
    const REVIEWERS_REGISTRATION = 0; // BountyState.ReviewersRegistration

    it("starts with no bounty and counts each one created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      assert.equal(await bountyManager.read.bountyCount(), 0n);

      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account });
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user2.account });

      assert.equal(await bountyManager.read.bountyCount(), 2n);
    });

    it("returns a new bounty: its owner, ladder, deadline, in reviewer registration, with no winner yet", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY + 3600n], { account: user1.account });
      const createdAt = BigInt(await networkHelpers.time.latest());

      assert.deepEqual(await bountyManager.read.getBounty([1n]), {
        state: REVIEWERS_REGISTRATION,
        bestScore: 0,
        currentWinner: zeroAddress,
        owner: USER1,
        rewardLadder: LADDER,
        deadline: createdAt + MIN_DELAY + 3600n,
      });
    });

    it("returns each bounty under its own id", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account });
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user2.account });

      assert.equal((await bountyManager.read.getBounty([1n])).owner, USER1);
      assert.equal((await bountyManager.read.getBounty([2n])).owner, USER2);
    });

    it("reverts with BountyNotFound for id 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account });

      await viem.assertions.revertWithCustomError(bountyManager.read.getBounty([0n]), bountyManager, "BountyNotFound");
    });

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account });

      await viem.assertions.revertWithCustomError(bountyManager.read.getBounty([2n]), bountyManager, "BountyNotFound");
    });
  });

  describe("createBounty", () => {
    it("creates bounty 1 and emits BountyCreated with the owner, id and issue", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.emitWithArgs(
        bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account }),
        bountyManager,
        "BountyCreated",
        [USER1, 1n, ISSUE],
      );
    });

    it("numbers successive bounties 1, 2, 3, whoever creates them", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user2.account }),
        bountyManager,
        "BountyCreated",
        [USER2, 2n, ISSUE],
      );
      await viem.assertions.emitWithArgs(
        bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account }),
        bountyManager,
        "BountyCreated",
        [USER1, 3n, ISSUE],
      );
    });

    it("accepts a delay of exactly the two minimum periods", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.emit(
        bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY], { account: user1.account }),
        bountyManager,
        "BountyCreated",
      );
    });

    it("reverts with DeadlineTooShort one second below the minimum", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.createBounty([ISSUE, LADDER, MIN_DELAY - 1n], { account: user1.account }),
        bountyManager,
        "DeadlineTooShort",
      );
    });

    it("reverts with IssueUrlRequired for an empty issue URL", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.createBounty(["", LADDER, MIN_DELAY], { account: user1.account }),
        bountyManager,
        "IssueUrlRequired",
      );
    });

    it("reverts with MalformedRewardLadder when the first tier is 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.createBounty([ISSUE, withTier(0, 0n), MIN_DELAY], { account: user1.account }),
        bountyManager,
        "MalformedRewardLadder",
      );
    });

    for (const tier of [1, 2, 3]) {
      it(`reverts with MalformedRewardLadder when tier ${tier + 1} equals tier ${tier}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.createBounty([ISSUE, withTier(tier, LADDER[tier - 1]), MIN_DELAY], {
            account: user1.account,
          }),
          bountyManager,
          "MalformedRewardLadder",
        );
      });
    }

    it("reverts with MalformedRewardLadder for a decreasing ladder", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      const decreasing = [...LADDER].reverse() as unknown as Ladder;

      await viem.assertions.revertWithCustomError(
        bountyManager.write.createBounty([ISSUE, decreasing, MIN_DELAY], { account: user1.account }),
        bountyManager,
        "MalformedRewardLadder",
      );
    });

    it("reverts with DeadlineTooShort for a zero delay", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.createBounty([ISSUE, LADDER, 0n], { account: user1.account }),
        bountyManager,
        "DeadlineTooShort",
      );
    });
  });
});
