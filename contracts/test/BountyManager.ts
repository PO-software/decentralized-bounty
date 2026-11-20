import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodePacked, getAddress, type Hash, keccak256, maxUint256, parseEther, zeroAddress } from "viem";

const WEEK = 7n * 24n * 60n * 60n; // delays and deadlines are uint256: bigint
const LINT = 10n ** 18n;

// Deployment parameters used by the fixture.
const MAX_REVIEWERS = 5;
const REGISTRATION_DELAY = 4n * WEEK;
const OPEN_DELAY = 4n * WEEK;
const REVIEW_DELAY = 1n * WEEK;
const MIN_FEE = 5n * LINT;
const REVIEWERS_STAKE = 20n * LINT;
const HUNTERS_STAKE = 5n * LINT;

type Ladder = readonly [bigint, bigint, bigint, bigint];
const LADDER: Ladder = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT];
const ISSUE = "https://github.com/PO-software/decentralized-bounty/issues/12";
const REVIEWERS = 3;
const FEE = MIN_FEE; // per reviewer
// What createBounty pulls from the owner: the max reward plus every reviewer's fee.
const LOCKED = LADDER[3] + FEE * BigInt(REVIEWERS); // 415 LINT

const REVIEWERS_REGISTRATION = 0; // BountyState.ReviewersRegistration
const OPEN = 1; // BountyState.Open
const SUBMISSION_IN_REVIEW = 2; // SubmissionState.ReviewInProgress
const SUBMISSION_REVIEWED = 3; // SubmissionState.ReviewDone

const PR = "https://github.com/PO-software/decentralized-bounty/pull/34";
const PR2 = "https://github.com/PO-software/decentralized-bounty/pull/35";
const SHA1 = `0x${"a1".repeat(20)}` as const;
const SHA2 = `0x${"b2".repeat(20)}` as const;
const NO_SHA = `0x${"00".repeat(20)}` as const;
const NO_HASH = `0x${"00".repeat(32)}` as const;

/** What a hunter pre-registers: the hash of their commit and their wallet, so a copy is useless to anyone else. */
const commitment = (sha: `0x${string}`, hunter: `0x${string}`) =>
  keccak256(encodePacked(["bytes20", "address"], [sha, hunter]));

/** LADDER with one tier replaced. */
const withTier = (index: number, value: bigint) => LADDER.map((v, i) => (i === index ? value : v)) as unknown as Ladder;

describe("BountyManager", async () => {
  const { viem, networkHelpers } = await network.create();
  // The deployer only pays gas; `admin` is the initial owner passed to the constructor.
  const [deployer, admin, user1, user2, user3, user4, user5, user6] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const ADMIN = getAddress(admin.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);
  const USER3 = getAddress(user3.account.address);
  const USER6 = getAddress(user6.account.address);

  /** The constructor arguments, with any of them replaced. */
  function constructorArgs(token: `0x${string}`, p: { owner?: `0x${string}`; maxReviewers?: number } = {}) {
    return [
      p.owner ?? ADMIN,
      p.maxReviewers ?? MAX_REVIEWERS,
      REGISTRATION_DELAY,
      OPEN_DELAY,
      REVIEW_DELAY,
      MIN_FEE,
      REVIEWERS_STAKE,
      HUNTERS_STAKE,
      token,
    ] as const;
  }

  /** The shop (which creates LINT), then the bounty manager wired to its token. */
  async function deployBountyManager() {
    const shop = await viem.deployContract("Shop", [ADMIN]);
    const token = await viem.getContractAt("LintToken", await shop.read.token());
    const bountyManager = await viem.deployContract("BountyManager", constructorArgs(token.address));
    return { shop, token, bountyManager };
  }

  /** user1 and user2 each buy 1,000 LINT and let the bounty manager take all of it. user3 has nothing. */
  async function deployWithFundedOwners() {
    const contracts = await deployBountyManager();
    const { shop, token, bountyManager } = contracts;
    for (const user of [user1, user2]) {
      await shop.write.buy({ account: user.account, value: parseEther("1") });
      await token.write.approve([bountyManager.address, 1000n * LINT], { account: user.account });
    }
    return contracts;
  }

  type Contracts = Awaited<ReturnType<typeof deployBountyManager>>;
  type BountyManager = Contracts["bountyManager"];
  type Account = typeof user1.account;

  /** createBounty with the default arguments (the minimum delays), any of them replaced. */
  function createBounty(
    bountyManager: BountyManager,
    account: Account,
    p: { reviewers?: number; issue?: string; openDelay?: bigint; reviewDelay?: bigint; fee?: bigint; ladder?: Ladder } = {},
  ) {
    return bountyManager.write.createBounty(
      [
        p.reviewers ?? REVIEWERS,
        p.issue ?? ISSUE,
        p.openDelay ?? OPEN_DELAY,
        p.reviewDelay ?? REVIEW_DELAY,
        p.fee ?? FEE,
        p.ladder ?? LADDER,
      ],
      { account },
    );
  }

  /** Bounty 1, created by user1. user3, user4 and user5 are in the reviewer pool, each with 100 LINT approved. */
  async function deployWithBountyAndReviewers() {
    const contracts = await deployWithFundedOwners();
    const { shop, token, bountyManager } = contracts;
    await createBounty(bountyManager, user1.account);
    for (const reviewer of [user3, user4, user5]) {
      await bountyManager.write.addReviewerToWhitelist([reviewer.account.address], { account: admin.account });
      await shop.write.buy({ account: reviewer.account, value: parseEther("0.1") });
      await token.write.approve([bountyManager.address, 100n * LINT], { account: reviewer.account });
    }
    return contracts;
  }

  /** The same bounty with its 3 seats taken, so it is open. user2 and user6 can submit (LINT approved). */
  async function deployOpenBounty() {
    const contracts = await deployWithBountyAndReviewers();
    const { shop, token, bountyManager } = contracts;
    for (const reviewer of [user3, user4, user5]) {
      await bountyManager.write.reviewerJoinBounty([1n], { account: reviewer.account });
    }
    await shop.write.buy({ account: user6.account, value: parseEther("0.1") });
    await token.write.approve([bountyManager.address, 100n * LINT], { account: user6.account });
    return contracts;
  }

  /** The open bounty with user2's commit SHA1 pre-registered as submission 1, its pull request not sent yet. */
  async function deployWithPreRegistration() {
    const contracts = await deployOpenBounty();
    await contracts.bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
    return contracts;
  }

  /** The same submission with its pull request sent, so the seated reviewers can score it. */
  async function deployWithSubmission() {
    const contracts = await deployWithPreRegistration();
    await contracts.bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account });
    return contracts;
  }

  describe("deployment", () => {
    it("makes the initial owner the owner, not the deployer", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      assert.equal(await bountyManager.read.owner(), ADMIN);
      assert.notEqual(ADMIN, DEPLOYER);
    });

    it("rejects the zero address as initial owner", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomErrorWithArgs(
        viem.deployContract(
          "BountyManager",
          constructorArgs(token.address, { owner: zeroAddress }),
        ) as unknown as Promise<Hash>,
        bountyManager,
        "OwnableInvalidOwner",
        [zeroAddress],
      );
    });

    it("stores the parameters it was deployed with", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      assert.equal(await bountyManager.read.MIN_REVIEWERS_COUNT(), 3);
      assert.equal(await bountyManager.read.maxReviewersCount(), MAX_REVIEWERS);
      assert.equal(await bountyManager.read.minDelayForReviewersRegistration(), REGISTRATION_DELAY);
      assert.equal(await bountyManager.read.minDelayForOpenBounty(), OPEN_DELAY);
      assert.equal(await bountyManager.read.minDelayForBountyReview(), REVIEW_DELAY);
      assert.equal(await bountyManager.read.minReviewersFees(), MIN_FEE);
      assert.equal(await bountyManager.read.reviewersStake(), REVIEWERS_STAKE);
      assert.equal(await bountyManager.read.huntersStake(), HUNTERS_STAKE);
    });

    it("escrows the token the shop sells", async () => {
      const { shop, bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      assert.equal(await bountyManager.read.token(), await shop.read.token());
    });

    it("accepts 3 as the maximum number of reviewers", async () => {
      const { token } = await networkHelpers.loadFixture(deployBountyManager);

      const bountyManager = await viem.deployContract("BountyManager", constructorArgs(token.address, { maxReviewers: 3 }));
      assert.equal(await bountyManager.read.maxReviewersCount(), 3);
    });

    for (const maxReviewers of [0, 1, 2, 4]) {
      it(`reverts with InvalidReviewersCount for a maximum of ${maxReviewers} reviewers`, async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

        await viem.assertions.revertWithCustomError(
          viem.deployContract(
            "BountyManager",
            constructorArgs(token.address, { maxReviewers }),
          ) as unknown as Promise<Hash>,
          bountyManager,
          "InvalidReviewersCount",
        );
      });
    }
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

  describe("admin settings", () => {
    // Each setter: how to call it, how to read the value back, and the event it emits.
    const settings = [
      {
        name: "setMaxReviewersCount",
        value: 7,
        set: (bm: BountyManager, account: Account) => bm.write.setMaxReviewersCount([7], { account }),
        get: (bm: BountyManager) => bm.read.maxReviewersCount(),
        event: "MaxReviewersCountChanged",
      },
      {
        name: "setMinDelayForReviewersRegistration",
        value: 2n * WEEK,
        set: (bm: BountyManager, account: Account) => bm.write.setMinDelayForReviewersRegistration([2n * WEEK], { account }),
        get: (bm: BountyManager) => bm.read.minDelayForReviewersRegistration(),
        event: "MinDelayForReviewersRegistrationChanged",
      },
      {
        name: "setMinDelayForOpenBounty",
        value: 3n * WEEK,
        set: (bm: BountyManager, account: Account) => bm.write.setMinDelayForOpenBounty([3n * WEEK], { account }),
        get: (bm: BountyManager) => bm.read.minDelayForOpenBounty(),
        event: "MinDelayForOpenBountyChanged",
      },
      {
        name: "setMinDelayForBountyReview",
        value: 2n * WEEK,
        set: (bm: BountyManager, account: Account) => bm.write.setMinDelayForBountyReview([2n * WEEK], { account }),
        get: (bm: BountyManager) => bm.read.minDelayForBountyReview(),
        event: "MinDelayForBountyReviewChanged",
      },
      {
        name: "setMinReviewersFees",
        value: 8n * LINT,
        set: (bm: BountyManager, account: Account) => bm.write.setMinReviewersFees([8n * LINT], { account }),
        get: (bm: BountyManager) => bm.read.minReviewersFees(),
        event: "MinReviewersFeesChanged",
      },
      {
        name: "setReviewersStake",
        value: 30n * LINT,
        set: (bm: BountyManager, account: Account) => bm.write.setReviewersStake([30n * LINT], { account }),
        get: (bm: BountyManager) => bm.read.reviewersStake(),
        event: "ReviewersStakeChanged",
      },
      {
        name: "setHuntersStake",
        value: 10n * LINT,
        set: (bm: BountyManager, account: Account) => bm.write.setHuntersStake([10n * LINT], { account }),
        get: (bm: BountyManager) => bm.read.huntersStake(),
        event: "HuntersStakeChanged",
      },
    ] as const;

    for (const setting of settings) {
      it(`${setting.name}: the owner changes the value and ${setting.event} is emitted`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

        // In a loop over all settings, TypeScript can't tie each value to its own event's type.
        await viem.assertions.emitWithArgs(setting.set(bountyManager, admin.account), bountyManager, setting.event, [
          setting.value,
        ] as never);
        assert.equal(await setting.get(bountyManager), setting.value);
      });

      it(`${setting.name}: reverts with OwnableUnauthorizedAccount for anyone else`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

        await viem.assertions.revertWithCustomErrorWithArgs(
          setting.set(bountyManager, user1.account),
          bountyManager,
          "OwnableUnauthorizedAccount",
          [USER1],
        );
      });
    }

    it("setMaxReviewersCount accepts 3", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await bountyManager.write.setMaxReviewersCount([3], { account: admin.account });
      assert.equal(await bountyManager.read.maxReviewersCount(), 3);
    });

    for (const maxReviewers of [0, 1, 2, 4, 6]) {
      it(`setMaxReviewersCount reverts with InvalidReviewersCount for ${maxReviewers}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.setMaxReviewersCount([maxReviewers], { account: admin.account }),
          bountyManager,
          "InvalidReviewersCount",
        );
        assert.equal(await bountyManager.read.maxReviewersCount(), MAX_REVIEWERS);
      });
    }

    it("a raised maximum lets new bounties have more reviewers", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await viem.assertions.revertWithCustomError(
        createBounty(bountyManager, user1.account, { reviewers: 7 }),
        bountyManager,
        "InvalidReviewersCount",
      );

      await bountyManager.write.setMaxReviewersCount([7], { account: admin.account });

      await viem.assertions.emit(createBounty(bountyManager, user1.account, { reviewers: 7 }), bountyManager, "BountyCreated");
    });

    it("a lowered maximum refuses bounties above it", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setMaxReviewersCount([3], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        createBounty(bountyManager, user1.account, { reviewers: 5 }),
        bountyManager,
        "InvalidReviewersCount",
      );
    });

    it("a shorter minimum open delay accepts a shorter submission period for new bounties", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await viem.assertions.revertWithCustomError(
        createBounty(bountyManager, user1.account, { openDelay: WEEK }),
        bountyManager,
        "InvalidOpenDelay",
      );

      await bountyManager.write.setMinDelayForOpenBounty([WEEK], { account: admin.account });

      await viem.assertions.emit(
        createBounty(bountyManager, user1.account, { openDelay: WEEK }),
        bountyManager,
        "BountyCreated",
      );
    });

    it("a raised minimum review delay refuses a shorter review period for new bounties", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setMinDelayForBountyReview([2n * WEEK], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        createBounty(bountyManager, user1.account, { reviewDelay: REVIEW_DELAY }),
        bountyManager,
        "InvalidBountyReviewDelay",
      );
    });

    it("a shorter registration period gives new bounties an earlier registration end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setMinDelayForReviewersRegistration([WEEK], { account: admin.account });
      await createBounty(bountyManager, user1.account);
      const createdAt = BigInt(await networkHelpers.time.latest());

      const bounty = await bountyManager.read.getBounty([1n]);
      assert.equal(bounty.reviewersRegistrationDeadline, createdAt + WEEK);
      assert.equal(bounty.openBountyDeadline, createdAt + WEEK + OPEN_DELAY);
    });

    it("a raised minimum fee refuses a fee below it", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setMinReviewersFees([FEE + 1n], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        createBounty(bountyManager, user1.account, { fee: FEE }),
        bountyManager,
        "ReviewersFeesTooLow",
      );
    });

    it("never changes a bounty that already exists: its stakes and dates stay as created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);
      const before = await bountyManager.read.getBounty([1n]);

      await bountyManager.write.setReviewersStake([REVIEWERS_STAKE * 2n], { account: admin.account });
      await bountyManager.write.setHuntersStake([HUNTERS_STAKE * 2n], { account: admin.account });
      await bountyManager.write.setMinDelayForReviewersRegistration([WEEK], { account: admin.account });
      await bountyManager.write.setMinDelayForOpenBounty([WEEK], { account: admin.account });
      await bountyManager.write.setMinDelayForBountyReview([2n * WEEK], { account: admin.account });
      await bountyManager.write.setMinReviewersFees([FEE * 2n], { account: admin.account });
      await bountyManager.write.setMaxReviewersCount([3], { account: admin.account });

      assert.deepEqual(await bountyManager.read.getBounty([1n]), before);
      assert.equal(before.reviewersStake, REVIEWERS_STAKE);
      assert.equal(before.huntersStake, HUNTERS_STAKE);
    });

    it("new bounties take the stakes in force when they are created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setReviewersStake([30n * LINT], { account: admin.account });
      await bountyManager.write.setHuntersStake([10n * LINT], { account: admin.account });
      await createBounty(bountyManager, user1.account);

      const bounty = await bountyManager.read.getBounty([1n]);
      assert.equal(bounty.reviewersStake, 30n * LINT);
      assert.equal(bounty.huntersStake, 10n * LINT);
    });
  });

  describe("bountyCount and getBounty", () => {
    it("starts with no bounty and counts each one created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      assert.equal(await bountyManager.read.bountyCount(), 0n);

      await createBounty(bountyManager, user1.account);
      await createBounty(bountyManager, user2.account);

      assert.equal(await bountyManager.read.bountyCount(), 2n);
    });

    it("returns a new bounty with everything it was created with, in reviewer registration, with no winner yet", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account, {
        openDelay: OPEN_DELAY + 3600n,
        reviewDelay: REVIEW_DELAY + 60n,
      });
      const createdAt = BigInt(await networkHelpers.time.latest());
      const registrationEnd = createdAt + REGISTRATION_DELAY;

      assert.deepEqual(await bountyManager.read.getBounty([1n]), {
        state: REVIEWERS_REGISTRATION,
        reviewersCount: 0, // reviewers who joined
        reviewersMaxCount: REVIEWERS, // seats
        bestScore: 0,
        currentWinner: zeroAddress,
        // The submission period starts at the registration end, the review period at the submission deadline.
        reviewersRegistrationDeadline: registrationEnd,
        openBountyDeadline: registrationEnd + OPEN_DELAY + 3600n,
        owner: USER1,
        reviewDeadline: registrationEnd + OPEN_DELAY + 3600n + REVIEW_DELAY + 60n,
        reviewersFees: FEE,
        reviewersStake: REVIEWERS_STAKE,
        huntersStake: HUNTERS_STAKE,
        submissionCount: 0n,
        rewardLadder: LADDER,
      });
    });

    it("returns each bounty under its own id", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);
      await createBounty(bountyManager, user2.account);

      assert.equal((await bountyManager.read.getBounty([1n])).owner, USER1);
      assert.equal((await bountyManager.read.getBounty([2n])).owner, USER2);
    });

    it("reverts with BountyNotFound for id 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);

      await viem.assertions.revertWithCustomError(bountyManager.read.getBounty([0n]), bountyManager, "BountyNotFound");
    });

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);

      await viem.assertions.revertWithCustomError(bountyManager.read.getBounty([2n]), bountyManager, "BountyNotFound");
    });
  });

  describe("createBounty", () => {
    it("creates bounty 1 and emits BountyCreated with the owner, id and issue", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
        USER1,
        1n,
        ISSUE,
      ]);
    });

    it("numbers successive bounties 1, 2, 3, whoever creates them", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);

      await viem.assertions.emitWithArgs(createBounty(bountyManager, user2.account), bountyManager, "BountyCreated", [
        USER2,
        2n,
        ISSUE,
      ]);
      await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
        USER1,
        3n,
        ISSUE,
      ]);
    });

    describe("escrow", () => {
      it("moves the max reward plus every reviewer's fee from the owner to the bounty manager", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        const ownerBefore = await token.read.balanceOf([USER1]);

        await createBounty(bountyManager, user1.account);

        assert.equal(await token.read.balanceOf([USER1]), ownerBefore - LOCKED);
        assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED);
      });

      it("charges the fee once per reviewer: 5 reviewers lock 400 + 5 × 5 LINT", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await createBounty(bountyManager, user1.account, { reviewers: 5 });

        assert.equal(await token.read.balanceOf([bountyManager.address]), 425n * LINT);
      });

      it("holds the LINT of every bounty together", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await createBounty(bountyManager, user1.account);
        await createBounty(bountyManager, user2.account, { reviewers: 5 });

        assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED + 425n * LINT);
      });

      it("reverts with ERC20InsufficientAllowance without an approval: no bounty, no LINT moved", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientAllowance",
          [bountyManager.address, 0n, LOCKED],
        );
        assert.equal(await bountyManager.read.bountyCount(), 0n);
        assert.equal(await token.read.balanceOf([USER3]), 1000n * LINT);
        assert.equal(await token.read.balanceOf([bountyManager.address]), 0n);
      });

      it("reverts with ERC20InsufficientAllowance when the approval is 1 unit short", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, LOCKED - 1n], { account: user3.account });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientAllowance",
          [bountyManager.address, LOCKED - 1n, LOCKED],
        );
      });

      it("reverts with ERC20InsufficientBalance when the owner holds less LINT than the bounty locks", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("0.1") }); // 100 LINT
        await token.write.approve([bountyManager.address, LOCKED], { account: user3.account });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientBalance",
          [USER3, 100n * LINT, LOCKED],
        );
        assert.equal(await bountyManager.read.bountyCount(), 0n);
      });

      it("uses exactly the approved amount when it equals what the bounty locks", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, LOCKED], { account: user3.account });

        await createBounty(bountyManager, user3.account);

        assert.equal(await token.read.allowance([USER3, bountyManager.address]), 0n);
      });
    });

    describe("delays", () => {
      it("accepts the minimum open and review delays", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.emit(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated");
      });

      it("reverts with InvalidOpenDelay one second below the minimum open delay", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { openDelay: OPEN_DELAY - 1n }),
          bountyManager,
          "InvalidOpenDelay",
        );
      });

      it("reverts with InvalidOpenDelay for a zero open delay", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { openDelay: 0n }),
          bountyManager,
          "InvalidOpenDelay",
        );
      });

      it("reverts with InvalidBountyReviewDelay one second below the minimum review delay", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { reviewDelay: REVIEW_DELAY - 1n }),
          bountyManager,
          "InvalidBountyReviewDelay",
        );
      });

      it("stores a deadline beyond uint40 as it is: the deadlines are uint256", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await createBounty(bountyManager, user1.account, { openDelay: 2n ** 40n });
        const registrationEnd = BigInt(await networkHelpers.time.latest()) + REGISTRATION_DELAY;

        const bounty = await bountyManager.read.getBounty([1n]);
        assert.equal(bounty.openBountyDeadline, registrationEnd + 2n ** 40n);
      });

      it("reverts with an arithmetic overflow for an open delay past uint256, instead of wrapping around", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        // Panic 0x11: a wrapped deadline would land in the past.
        await viem.assertions.revertWith(createBounty(bountyManager, user1.account, { openDelay: maxUint256 }), "0x11");
      });

      it("reverts with an arithmetic overflow for a review delay past uint256", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWith(createBounty(bountyManager, user1.account, { reviewDelay: maxUint256 }), "0x11");
      });
    });

    describe("reviewers", () => {
      for (const reviewers of [3, 5]) {
        it(`accepts ${reviewers} reviewers`, async () => {
          const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

          await createBounty(bountyManager, user1.account, { reviewers });

          assert.equal((await bountyManager.read.getBounty([1n])).reviewersMaxCount, reviewers);
        });
      }

      for (const reviewers of [0, 1, 2, 4, 6, 7]) {
        it(`reverts with InvalidReviewersCount for ${reviewers} reviewers (odd, from 3 to the maximum of 5)`, async () => {
          const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

          await viem.assertions.revertWithCustomError(
            createBounty(bountyManager, user1.account, { reviewers }),
            bountyManager,
            "InvalidReviewersCount",
          );
        });
      }

      it("accepts a fee equal to the minimum", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.emit(
          createBounty(bountyManager, user1.account, { fee: MIN_FEE }),
          bountyManager,
          "BountyCreated",
        );
      });

      it("reverts with ReviewersFeesTooLow for a fee 1 unit below the minimum", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { fee: MIN_FEE - 1n }),
          bountyManager,
          "ReviewersFeesTooLow",
        );
      });
    });

    describe("issue and ladder", () => {
      it("reverts with IssueUrlRequired for an empty issue URL", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { issue: "" }),
          bountyManager,
          "IssueUrlRequired",
        );
      });

      it("reverts with MalformedRewardLadder when the first tier is 0", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { ladder: withTier(0, 0n) }),
          bountyManager,
          "MalformedRewardLadder",
        );
      });

      for (const tier of [1, 2, 3]) {
        it(`reverts with MalformedRewardLadder when tier ${tier + 1} equals tier ${tier}`, async () => {
          const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

          await viem.assertions.revertWithCustomError(
            createBounty(bountyManager, user1.account, { ladder: withTier(tier, LADDER[tier - 1]) }),
            bountyManager,
            "MalformedRewardLadder",
          );
        });
      }

      it("reverts with MalformedRewardLadder for a decreasing ladder", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        const decreasing = [...LADDER].reverse() as unknown as Ladder;

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { ladder: decreasing }),
          bountyManager,
          "MalformedRewardLadder",
        );
      });
    });
  });

  describe("reviewerJoinBounty", () => {
    it("seats a reviewer from the pool, takes their stake and emits ReviewerJoinedBounty", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const managerBefore = await token.read.balanceOf([bountyManager.address]);

      await viem.assertions.emitWithArgs(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
        bountyManager,
        "ReviewerJoinedBounty",
        [USER3, 1n],
      );

      const bounty = await bountyManager.read.getBounty([1n]);
      assert.equal(bounty.reviewersCount, 1);
      assert.equal(bounty.state, REVIEWERS_REGISTRATION);
      assert.equal(await token.read.balanceOf([bountyManager.address]), managerBefore + REVIEWERS_STAKE);
    });

    it("opens the bounty when the last seat is taken and emits BountyStatusUpdate", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account });
      await bountyManager.write.reviewerJoinBounty([1n], { account: user4.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.reviewerJoinBounty([1n], { account: user5.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, OPEN],
      );

      const bounty = await bountyManager.read.getBounty([1n]);
      assert.equal(bounty.state, OPEN);
      assert.equal(bounty.reviewersCount, REVIEWERS);
    });

    it("accepts a reviewer at the exact registration end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const { reviewersRegistrationDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.setNextBlockTimestamp(reviewersRegistrationDeadline);

      await viem.assertions.emit(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
        bountyManager,
        "ReviewerJoinedBounty",
      );
    });

    it("reverts with ReviewersRegistrationClosed after the registration end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const { reviewersRegistrationDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.increaseTo(reviewersRegistrationDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
        bountyManager,
        "ReviewersRegistrationClosed",
      );
    });

    it("reverts with ReviewersRegistrationClosed once every seat is taken", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      await bountyManager.write.addReviewerToWhitelist([USER6], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user6.account }),
        bountyManager,
        "ReviewersRegistrationClosed",
      );
    });

    it("reverts with NotAuthorizedReviewer for an account outside the pool", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user6.account }),
        bountyManager,
        "NotAuthorizedReviewer",
      );
    });

    it("reverts with ReviewerAlreadyJoined for a second seat", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
        bountyManager,
        "ReviewerAlreadyJoined",
      );
    });

    it("reverts with OwnerCannotReview when the bounty's owner is in the pool", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user1.account }),
        bountyManager,
        "OwnerCannotReview",
      );
    });

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([2n], { account: user3.account }),
        bountyManager,
        "BountyNotFound",
      );
    });

    it("reverts with ERC20InsufficientAllowance when the stake isn't approved: no seat taken", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await token.write.approve([bountyManager.address, 0n], { account: user3.account });

      await viem.assertions.revertWithCustomErrorWithArgs(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
        token,
        "ERC20InsufficientAllowance",
        [bountyManager.address, 0n, REVIEWERS_STAKE],
      );
      assert.equal((await bountyManager.read.getBounty([1n])).reviewersCount, 0);
    });
  });

  describe("preRegisterSubmission", () => {
    it("takes the hunter's stake and emits SubmissionPreRegistered with the hunter, bounty and submission id", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const managerBefore = await token.read.balanceOf([bountyManager.address]);

      await viem.assertions.emitWithArgs(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "SubmissionPreRegistered",
        [USER2, 1n, 1n],
      );

      assert.equal(await token.read.balanceOf([bountyManager.address]), managerBefore + HUNTERS_STAKE);
    });

    it("returns the new submission's id, the next one after the bounty's last submission", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      const { result } = await bountyManager.simulate.preRegisterSubmission([1n, commitment(SHA2, USER6)], {
        account: USER6,
      });

      assert.equal(result, 2n);
    });

    it("counts the pre-registrations in the bounty's submissionCount", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account });

      assert.equal((await bountyManager.read.getBounty([1n])).submissionCount, 2n);
    });

    it("accepts a pre-registration at the exact submission deadline", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.setNextBlockTimestamp(openBountyDeadline);

      await viem.assertions.emit(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "SubmissionPreRegistered",
      );
    });

    it("reverts with SubmissionNotOpened after the submission deadline", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.increaseTo(openBountyDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "SubmissionNotOpened",
      );
    });

    it("reverts with SubmissionNotOpened while reviewers are still joining", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "SubmissionNotOpened",
      );
    });

    it("reverts with OwnerCannotSubmit for the bounty's owner", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER1)], { account: user1.account }),
        bountyManager,
        "OwnerCannotSubmit",
      );
    });

    it("reverts with ReviewerCannotSubmit for one of its reviewers", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER3)], { account: user3.account }),
        bountyManager,
        "ReviewerCannotSubmit",
      );
    });

    it("reverts with CommitShaAddressHashRequired for an all-zero hash", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, NO_HASH], { account: user2.account }),
        bountyManager,
        "CommitShaAddressHashRequired",
      );
    });

    it("reverts with AlreadySubmitted for a hunter's second pre-registration, even with another commit", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER2)], { account: user2.account }),
        bountyManager,
        "AlreadySubmitted",
      );
    });

    it("doesn't block the hunter when someone copies their pending hash and pre-registers it first", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      // user6 front-runs user2's transaction with the same hash.
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user6.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "SubmissionPreRegistered",
        [USER2, 1n, 2n],
      );
    });

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([2n, commitment(SHA1, USER2)], { account: user2.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });

  describe("submit", () => {
    it("emits SubmissionOpened with the hunter, bounty, submission id, commit and pull request, and takes nothing more", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const managerBefore = await token.read.balanceOf([bountyManager.address]);

      await viem.assertions.emitWithArgs(
        bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account }),
        bountyManager,
        "SubmissionOpened",
        [USER2, 1n, 1n, SHA1, PR],
      );

      // The stake was taken at pre-registration.
      assert.equal(await token.read.balanceOf([bountyManager.address]), managerBefore);
    });

    it("accepts the pull request at the exact submission deadline", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.setNextBlockTimestamp(openBountyDeadline);

      await viem.assertions.emit(
        bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account }),
        bountyManager,
        "SubmissionOpened",
      );
    });

    it("reverts with SubmissionNotOpened after the submission deadline, even for a commit pre-registered in time", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.increaseTo(openBountyDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account }),
        bountyManager,
        "SubmissionNotOpened",
      );
    });

    it("reverts with AlreadySubmitted once the pull request was sent, even with another pull request", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, SHA1, PR2], { account: user2.account }),
        bountyManager,
        "AlreadySubmitted",
      );
    });

    it("reverts with NotSubmissionOwner for another account, even with the right commit", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user6.account }),
        bountyManager,
        "NotSubmissionOwner",
      );
    });

    it("reverts with CommitShaMismatch for the owner with another commit than the one pre-registered", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, SHA2, PR], { account: user2.account }),
        bountyManager,
        "CommitShaMismatch",
      );
    });

    it("reverts with CommitShaMismatch for someone who pre-registered a copy of the hunter's hash: it holds the hunter's wallet", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user6.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 2n, SHA1, PR], { account: user6.account }),
        bountyManager,
        "CommitShaMismatch",
      );
    });

    it("accepts the same commit from a later hunter, under a later id, without blocking the first", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      // user6 saw SHA1 in user2's pull request and pre-registers it with their own wallet.
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER6)], { account: user6.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.submit([1n, 2n, SHA1, PR2], { account: user6.account }),
        bountyManager,
        "SubmissionOpened",
        [USER6, 1n, 2n, SHA1, PR2],
      );
    });

    it("reverts with CommitShaRequired for an all-zero commit", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, NO_SHA, PR], { account: user2.account }),
        bountyManager,
        "CommitShaRequired",
      );
    });

    it("reverts with PrUrlRequired for an empty pull request link", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([1n, 1n, SHA1, ""], { account: user2.account }),
        bountyManager,
        "PrUrlRequired",
      );
    });

    for (const [which, submissionId] of [
      ["submission id 0", 0n],
      ["an id after the last submission", 2n],
    ] as const) {
      it(`reverts with SubmissionNotFound for ${which}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.submit([1n, submissionId, SHA1, PR], { account: user2.account }),
          bountyManager,
          "SubmissionNotFound",
        );
      });
    }

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submit([2n, 1n, SHA1, PR], { account: user2.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });

  describe("review", () => {
    it("emits SubmissionReviewed with the reviewer, bounty, submission id and score", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

      await viem.assertions.emitWithArgs(
        bountyManager.write.review([1n, 1n, 3], { account: user3.account }),
        bountyManager,
        "SubmissionReviewed",
        [USER3, 1n, 1n, 3],
      );
    });

    it("marks the submission in review at its first score", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

      await viem.assertions.emitWithArgs(
        bountyManager.write.review([1n, 1n, 3], { account: user3.account }),
        bountyManager,
        "SubmissionStatusUpdate",
        [1n, 1n, SUBMISSION_IN_REVIEW],
      );
    });

    it("marks the submission reviewed when every seat has scored it", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await bountyManager.write.review([1n, 1n, 3], { account: user3.account });
      await bountyManager.write.review([1n, 1n, 4], { account: user4.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.review([1n, 1n, 4], { account: user5.account }),
        bountyManager,
        "SubmissionStatusUpdate",
        [1n, 1n, SUBMISSION_REVIEWED],
      );
    });

    it("lets a reviewer score each submission once", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account });
      await bountyManager.write.submit([1n, 2n, SHA2, PR2], { account: user6.account });
      await bountyManager.write.review([1n, 1n, 3], { account: user3.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.review([1n, 2n, 1], { account: user3.account }),
        bountyManager,
        "SubmissionReviewed",
        [USER3, 1n, 2n, 1],
      );
    });

    for (const score of [0, 4]) {
      it(`accepts score ${score}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

        await viem.assertions.emit(
          bountyManager.write.review([1n, 1n, score], { account: user3.account }),
          bountyManager,
          "SubmissionReviewed",
        );
      });
    }

    for (const score of [5, 255]) {
      it(`reverts with NotAValidScore for score ${score}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.review([1n, 1n, score], { account: user3.account }),
          bountyManager,
          "NotAValidScore",
        );
      });
    }

    it("accepts scores after the submission deadline, during the review period", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.increaseTo(openBountyDeadline);

      await viem.assertions.emit(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "SubmissionReviewed",
      );
    });

    it("accepts a score at the exact review deadline", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.setNextBlockTimestamp(reviewDeadline);

      await viem.assertions.emit(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "SubmissionReviewed",
      );
    });

    it("reverts with ReviewNotOpened after the review deadline", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);

      await networkHelpers.time.increaseTo(reviewDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "ReviewNotOpened",
      );
    });

    it("reverts with SubmissionNotOpenedForReview for a pre-registered submission whose pull request wasn't sent", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "SubmissionNotOpenedForReview",
      );
    });

    it("reverts with SubmissionNotOpenedForReview once every seat has scored the submission", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      for (const reviewer of [user3, user4, user5]) {
        await bountyManager.write.review([1n, 1n, 2], { account: reviewer.account });
      }

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 4], { account: user3.account }),
        bountyManager,
        "SubmissionNotOpenedForReview",
      );
    });

    it("reverts with AlreadyReviewed for a reviewer's second score on the same submission", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await bountyManager.write.review([1n, 1n, 2], { account: user3.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 3], { account: user3.account }),
        bountyManager,
        "AlreadyReviewed",
      );
    });

    for (const [who, account] of [
      ["the bounty's owner", user1.account],
      ["the hunter", user2.account],
      ["an account that isn't seated", user6.account],
    ] as const) {
      it(`reverts with NotReviewerOfThisBounty for ${who}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.review([1n, 1n, 2], { account }),
          bountyManager,
          "NotReviewerOfThisBounty",
        );
      });
    }

    for (const [which, submissionId] of [
      ["submission id 0", 0n],
      ["an id after the last submission", 2n],
    ] as const) {
      it(`reverts with SubmissionNotFound for ${which}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.review([1n, submissionId, 2], { account: user3.account }),
          bountyManager,
          "SubmissionNotFound",
        );
      });
    }

    it("reverts with SubmissionNotFound while reviewers are still joining: no submission exists yet", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "SubmissionNotFound",
      );
    });

    it("reverts with BountyNotFound for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([2n, 1n, 2], { account: user3.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });
});
