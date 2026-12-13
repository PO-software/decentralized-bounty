import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodePacked, getAddress, type Hash, keccak256, maxUint256, parseEther, zeroAddress } from "viem";

const WEEK = 7n * 24n * 60n * 60n; // delays and deadlines are uint256: bigint
const LINT = 10n ** 18n;

// Deployment parameters used by the fixture.
const MAX_REVIEWERS = 5;
const MAX_SUBMISSIONS = 2000n; // uint256: viem reads it as a bigint
const REGISTRATION_DELAY = 4n * WEEK;
const OPEN_DELAY = 4n * WEEK;
const REVIEW_DELAY = 1n * WEEK;
const BOUNTY_FEE = 5n * LINT; // burned at each creation
const MIN_FEE = 5n * LINT;
const HUNTERS_STAKE = 5n * LINT;

type Ladder = readonly [bigint, bigint, bigint, bigint];
const LADDER: Ladder = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT];
const ISSUE = "https://github.com/PO-software/decentralized-bounty/issues/12";
const REVIEWERS = 3;
const FEE = MIN_FEE; // per reviewer
// What a bounty locks in escrow: the max reward plus every reviewer's fee.
const LOCKED = LADDER[3] + FEE * BigInt(REVIEWERS); // 415 LINT
// What createBounty takes from the owner: the locked amount plus the creation fee, burned at once.
const PAID = LOCKED + BOUNTY_FEE; // 420 LINT

const REVIEWERS_REGISTRATION = 0; // BountyState.ReviewersRegistration
const OPEN = 1; // BountyState.Open
const IN_REVIEW = 2; // BountyState.ReviewInProgress
const CLOSED = 3; // BountyState.Closed
const CANCELLED = 4; // BountyState.Cancelled
const SUBMISSION_IN_REVIEW = 2; // SubmissionState.ReviewInProgress
const SUBMISSION_REVIEWED = 3; // SubmissionState.ReviewDone

const PR = "https://github.com/PO-software/decentralized-bounty/pull/34";
const PR2 = "https://github.com/PO-software/decentralized-bounty/pull/35";
const PR3 = "https://github.com/PO-software/decentralized-bounty/pull/36";
const SHA1 = `0x${"a1".repeat(20)}` as const;
const SHA2 = `0x${"b2".repeat(20)}` as const;
const SHA3 = `0x${"c3".repeat(20)}` as const;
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
  const [deployer, admin, user1, user2, user3, user4, user5, user6, user7, user8, user9] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const ADMIN = getAddress(admin.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);
  const USER3 = getAddress(user3.account.address);
  const USER4 = getAddress(user4.account.address);
  const USER5 = getAddress(user5.account.address);
  const USER6 = getAddress(user6.account.address);
  const USER7 = getAddress(user7.account.address);

  /** The constructor arguments, with any of them replaced. */
  function constructorArgs(
    token: `0x${string}`,
    p: { owner?: `0x${string}`; maxReviewers?: number; maxSubmissions?: bigint; bountyFees?: bigint } = {},
  ) {
    return [
      p.owner ?? ADMIN,
      p.maxReviewers ?? MAX_REVIEWERS,
      p.maxSubmissions ?? MAX_SUBMISSIONS,
      REGISTRATION_DELAY,
      OPEN_DELAY,
      REVIEW_DELAY,
      p.bountyFees ?? BOUNTY_FEE,
      MIN_FEE,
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

  /** Bounty 1, created by user1. user3, user4 and user5 are in the reviewer pool (no LINT: a seat is free). */
  async function deployWithBountyAndReviewers() {
    const contracts = await deployWithFundedOwners();
    const { bountyManager } = contracts;
    await createBounty(bountyManager, user1.account);
    for (const reviewer of [user3, user4, user5]) {
      await bountyManager.write.addReviewerToWhitelist([reviewer.account.address], { account: admin.account });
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
      assert.equal(await bountyManager.read.maxSubmissionsCount(), MAX_SUBMISSIONS);
      assert.equal(await bountyManager.read.minDelayForReviewersRegistration(), REGISTRATION_DELAY);
      assert.equal(await bountyManager.read.minDelayForOpenBounty(), OPEN_DELAY);
      assert.equal(await bountyManager.read.minDelayForBountyReview(), REVIEW_DELAY);
      assert.equal(await bountyManager.read.bountyFees(), BOUNTY_FEE);
      assert.equal(await bountyManager.read.minReviewersFees(), MIN_FEE);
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

    it("reverts with InvalidMaxSubmissionsCount for a submission cap of 0, as the setter does", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        viem.deployContract("BountyManager", constructorArgs(token.address, { maxSubmissions: 0n })) as unknown as Promise<Hash>,
        bountyManager,
        "InvalidMaxSubmissionsCount",
      );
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

    it("reverts with RenounceOwnershipDisabled, so the reviewer pool and the rules always keep an admin", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.read.renounceOwnership({ account: admin.account.address }),
        bountyManager,
        "RenounceOwnershipDisabled",
      );
      assert.equal(await bountyManager.read.owner(), ADMIN);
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

    it("reverts with AdminCannotReview when the owner adds itself", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.addReviewerToWhitelist([ADMIN], { account: admin.account }),
        bountyManager,
        "AdminCannotReview",
      );
    });

    it("refuses the current owner after a transfer, and accepts the previous one", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);
      await bountyManager.write.transferOwnership([USER1], { account: admin.account });
      await bountyManager.write.acceptOwnership({ account: user1.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.addReviewerToWhitelist([USER1], { account: user1.account }),
        bountyManager,
        "AdminCannotReview",
      );
      await viem.assertions.emitWithArgs(
        bountyManager.write.addReviewerToWhitelist([ADMIN], { account: user1.account }),
        bountyManager,
        "ReviewerAdded",
        [ADMIN],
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
        name: "setBountyFees",
        value: 20n * LINT,
        set: (bm: BountyManager, account: Account) => bm.write.setBountyFees([20n * LINT], { account }),
        get: (bm: BountyManager) => bm.read.bountyFees(),
        event: "BountyFeesChanged",
      },
      {
        name: "setMinReviewersFees",
        value: 8n * LINT,
        set: (bm: BountyManager, account: Account) => bm.write.setMinReviewersFees([8n * LINT], { account }),
        get: (bm: BountyManager) => bm.read.minReviewersFees(),
        event: "MinReviewersFeesChanged",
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

    it("setMaxSubmissionsCount: the owner changes the cap and MaxSubmissionsCountChanged is emitted", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.emitWithArgs(
        bountyManager.write.setMaxSubmissionsCount([3000n], { account: admin.account }),
        bountyManager,
        "MaxSubmissionsCountChanged",
        [3000n],
      );
      assert.equal(await bountyManager.read.maxSubmissionsCount(), 3000n);
    });

    it("setMaxSubmissionsCount: reverts with OwnableUnauthorizedAccount for anyone else", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomErrorWithArgs(
        bountyManager.write.setMaxSubmissionsCount([3000n], { account: user1.account }),
        bountyManager,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("setMaxSubmissionsCount accepts 1 and has no upper bound: nothing loops over the submissions", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      for (const cap of [1n, 4001n, maxUint256]) {
        await bountyManager.write.setMaxSubmissionsCount([cap], { account: admin.account });
        assert.equal(await bountyManager.read.maxSubmissionsCount(), cap);
      }
    });

    it("setMaxSubmissionsCount reverts with InvalidMaxSubmissionsCount for 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployBountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.setMaxSubmissionsCount([0n], { account: admin.account }),
        bountyManager,
        "InvalidMaxSubmissionsCount",
      );
      assert.equal(await bountyManager.read.maxSubmissionsCount(), MAX_SUBMISSIONS);
    });

    it("a lowered cap applies at once to bounties already open: the cap isn't copied into a bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration); // 1 submission
      await bountyManager.write.setMaxSubmissionsCount([1n], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account }),
        bountyManager,
        "SubmissionsLimitReached",
      );
    });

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

    it("never changes a bounty that already exists: its stake and dates stay as created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);
      const before = await bountyManager.read.getBounty([1n]);

      await bountyManager.write.setHuntersStake([HUNTERS_STAKE * 2n], { account: admin.account });
      await bountyManager.write.setMinDelayForReviewersRegistration([WEEK], { account: admin.account });
      await bountyManager.write.setMinDelayForOpenBounty([WEEK], { account: admin.account });
      await bountyManager.write.setMinDelayForBountyReview([2n * WEEK], { account: admin.account });
      await bountyManager.write.setMinReviewersFees([FEE * 2n], { account: admin.account });
      await bountyManager.write.setMaxReviewersCount([3], { account: admin.account });

      assert.deepEqual(await bountyManager.read.getBounty([1n]), before);
      assert.equal(before.huntersStake, HUNTERS_STAKE);
    });

    it("new bounties take the hunter stake in force when they are created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setHuntersStake([10n * LINT], { account: admin.account });
      await createBounty(bountyManager, user1.account);

      const bounty = await bountyManager.read.getBounty([1n]);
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
        // The submission period starts at the registration end, the review period at the submission deadline.
        reviewersRegistrationDeadline: registrationEnd,
        openBountyDeadline: registrationEnd + OPEN_DELAY + 3600n,
        owner: USER1,
        reviewDeadline: registrationEnd + OPEN_DELAY + 3600n + REVIEW_DELAY + 60n,
        reviewersFees: FEE,
        huntersStake: HUNTERS_STAKE,
        submissionCount: 0n,
        winningSubmissionId: 0n, // no winner yet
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
    it("creates bounty 1 and emits BountyCreated with the owner, id, issue and the creation fee burned", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
        USER1,
        1n,
        ISSUE,
        BOUNTY_FEE,
      ]);
    });

    it("numbers successive bounties 1, 2, 3, whoever creates them", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);

      await viem.assertions.emitWithArgs(createBounty(bountyManager, user2.account), bountyManager, "BountyCreated", [
        USER2,
        2n,
        ISSUE,
        BOUNTY_FEE,
      ]);
      await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
        USER1,
        3n,
        ISSUE,
        BOUNTY_FEE,
      ]);
    });

    describe("who can create", () => {
      it("reverts with PrivilegedUserNotAllowed for the admin", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, admin.account),
          bountyManager,
          "PrivilegedUserNotAllowed",
        );
      });

      it("reverts with PrivilegedUserNotAllowed for a reviewer in the pool, before taking any LINT", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });
        const before = await token.read.balanceOf([USER1]);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account),
          bountyManager,
          "PrivilegedUserNotAllowed",
        );
        assert.equal(await token.read.balanceOf([USER1]), before);
      });

      it("follows a change of admin: the new admin can't create, the previous one can", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await bountyManager.write.transferOwnership([USER1], { account: admin.account });
        await bountyManager.write.acceptOwnership({ account: user1.account });

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account),
          bountyManager,
          "PrivilegedUserNotAllowed",
        );
        await shop.write.buy({ account: admin.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, PAID], { account: admin.account });
        await viem.assertions.emitWithArgs(createBounty(bountyManager, admin.account), bountyManager, "BountyCreated", [
          ADMIN,
          1n,
          ISSUE,
          BOUNTY_FEE,
        ]);
      });

      it("accepts a reviewer once removed from the pool", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });
        await bountyManager.write.removeReviewerFromWhitelist([USER1], { account: admin.account });

        await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
          USER1,
          1n,
          ISSUE,
          BOUNTY_FEE,
        ]);
      });
    });

    describe("escrow", () => {
      it("moves the max reward plus every reviewer's fee from the owner to the bounty manager, and burns the creation fee", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        const ownerBefore = await token.read.balanceOf([USER1]);
        const supplyBefore = await token.read.totalSupply();

        await createBounty(bountyManager, user1.account);

        assert.equal(await token.read.balanceOf([USER1]), ownerBefore - PAID);
        assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED);
        assert.equal(await token.read.totalSupply(), supplyBefore - BOUNTY_FEE);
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
          [bountyManager.address, 0n, PAID],
        );
        assert.equal(await bountyManager.read.bountyCount(), 0n);
        assert.equal(await token.read.balanceOf([USER3]), 1000n * LINT);
        assert.equal(await token.read.balanceOf([bountyManager.address]), 0n);
      });

      it("reverts with ERC20InsufficientAllowance when the approval is 1 unit short", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, PAID - 1n], { account: user3.account });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientAllowance",
          [bountyManager.address, PAID - 1n, PAID],
        );
      });

      it("reverts with ERC20InsufficientAllowance for an approval of the locked amount only: the fee needs approving too", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, LOCKED], { account: user3.account });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientAllowance",
          [bountyManager.address, LOCKED, PAID],
        );
        assert.equal(await bountyManager.read.bountyCount(), 0n);
      });

      it("reverts with ERC20InsufficientBalance when the owner holds less LINT than the bounty locks", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("0.1") }); // 100 LINT
        await token.write.approve([bountyManager.address, PAID], { account: user3.account });

        await viem.assertions.revertWithCustomErrorWithArgs(
          createBounty(bountyManager, user3.account),
          token,
          "ERC20InsufficientBalance",
          [USER3, 100n * LINT, PAID],
        );
        assert.equal(await bountyManager.read.bountyCount(), 0n);
      });

      it("uses exactly the approved amount when it equals what the bounty locks plus the creation fee", async () => {
        const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await shop.write.buy({ account: user3.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, PAID], { account: user3.account });

        await createBounty(bountyManager, user3.account);

        assert.equal(await token.read.allowance([USER3, bountyManager.address]), 0n);
      });
    });

    describe("creation fee", () => {
      it("burns the same flat fee for every bounty, whatever its reward and seats", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        const supplyBefore = await token.read.totalSupply();

        await createBounty(bountyManager, user1.account);
        await createBounty(bountyManager, user2.account, { reviewers: 5, ladder: [1n, 2n, 3n, 4n] });

        assert.equal(await token.read.totalSupply(), supplyBefore - 2n * BOUNTY_FEE);
      });

      it("takes only the locked amount and burns nothing when the fee is 0", async () => {
        const { shop, token } = await networkHelpers.loadFixture(deployBountyManager);
        const bountyManager = await viem.deployContract("BountyManager", constructorArgs(token.address, { bountyFees: 0n }));
        await shop.write.buy({ account: user1.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, LOCKED], { account: user1.account });
        const supplyBefore = await token.read.totalSupply();

        await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
          USER1,
          1n,
          ISSUE,
          0n,
        ]);

        assert.equal(await token.read.balanceOf([USER1]), 1000n * LINT - LOCKED);
        assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED);
        assert.equal(await token.read.totalSupply(), supplyBefore);
      });

      it("charges new bounties the fee in force when they are created", async () => {
        const { token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
        await bountyManager.write.setBountyFees([20n * LINT], { account: admin.account });
        const ownerBefore = await token.read.balanceOf([USER1]);
        const supplyBefore = await token.read.totalSupply();

        await viem.assertions.emitWithArgs(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated", [
          USER1,
          1n,
          ISSUE,
          20n * LINT,
        ]);

        assert.equal(await token.read.balanceOf([USER1]), ownerBefore - LOCKED - 20n * LINT);
        assert.equal(await token.read.totalSupply(), supplyBefore - 20n * LINT);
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
    it("seats a reviewer from the pool, without taking any LINT, and emits ReviewerJoinedBounty", async () => {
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
      assert.equal(await token.read.balanceOf([bountyManager.address]), managerBefore);
      assert.equal(await token.read.balanceOf([USER3]), 0n); // a reviewer needs no LINT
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

    it("reverts with NotAuthorizedReviewer for a reviewer removed from the pool", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.removeReviewerFromWhitelist([USER3], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }),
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

  });

  describe("preRegisterSubmission", () => {
    /** An open bounty on a manager capped at 2 submissions per bounty. user2, user6 and user7 hold LINT approved. */
    async function deployOpenBountyCappedAtTwo() {
      const shop = await viem.deployContract("Shop", [ADMIN]);
      const token = await viem.getContractAt("LintToken", await shop.read.token());
      const bountyManager = await viem.deployContract("BountyManager", constructorArgs(token.address, { maxSubmissions: 2n }));
      for (const user of [user1, user2, user6, user7]) {
        await shop.write.buy({ account: user.account, value: parseEther("1") });
        await token.write.approve([bountyManager.address, 1000n * LINT], { account: user.account });
      }
      await createBounty(bountyManager, user1.account);
      for (const reviewer of [user3, user4, user5]) {
        await bountyManager.write.addReviewerToWhitelist([reviewer.account.address], { account: admin.account });
        await bountyManager.write.reviewerJoinBounty([1n], { account: reviewer.account });
      }
      return { token, bountyManager };
    }

    it("accepts submissions up to the cap", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBountyCappedAtTwo);
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account }),
        bountyManager,
        "SubmissionPreRegistered",
        [USER6, 1n, 2n],
      );
    });

    it("reverts with SubmissionsLimitReached once the cap is reached: no stake taken", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployOpenBountyCappedAtTwo);
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account });
      const user7Before = await token.read.balanceOf([USER7]);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER7)], { account: user7.account }),
        bountyManager,
        "SubmissionsLimitReached",
      );
      assert.equal((await bountyManager.read.getBounty([1n])).submissionCount, 2n);
      assert.equal(await token.read.balanceOf([USER7]), user7Before);
    });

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

    it("reverts with PrivilegedUserNotAllowed for one of its reviewers, still in the pool", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER3)], { account: user3.account }),
        bountyManager,
        "PrivilegedUserNotAllowed",
      );
    });

    it("reverts with ReviewerCannotSubmit for one of its reviewers, removed from the pool since: the seat stays", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      await bountyManager.write.removeReviewerFromWhitelist([USER3], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER3)], { account: user3.account }),
        bountyManager,
        "ReviewerCannotSubmit",
      );
    });

    it("reverts with PrivilegedUserNotAllowed for a pool reviewer without a seat on it", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      await bountyManager.write.addReviewerToWhitelist([USER6], { account: admin.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER6)], { account: user6.account }),
        bountyManager,
        "PrivilegedUserNotAllowed",
      );
    });

    it("reverts with PrivilegedUserNotAllowed for the admin", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, ADMIN)], { account: admin.account }),
        bountyManager,
        "PrivilegedUserNotAllowed",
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

    it("still takes the pull request of a hunter added to the reviewer pool after locking, so the stake isn't lost", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await bountyManager.write.addReviewerToWhitelist([USER2], { account: admin.account });

      await viem.assertions.emit(
        bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account }),
        bountyManager,
        "SubmissionOpened",
      );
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

    it("still takes the score of a seated reviewer removed from the pool since: the seat stays", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await bountyManager.write.removeReviewerFromWhitelist([USER3], { account: admin.account });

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
      it(`reverts with NotBountyReviewer for ${who}`, async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

        await viem.assertions.revertWithCustomError(
          bountyManager.write.review([1n, 1n, 2], { account }),
          bountyManager,
          "NotBountyReviewer",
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

    it("takes a 256th score on a bounty with more than 255 seats: the score counts are uint16", async () => {
      const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      const SEATS = 257;
      await bountyManager.write.setMaxReviewersCount([SEATS], { account: admin.account });
      await shop.write.buy({ account: user1.account, value: parseEther("2") }); // 257 fees + the max reward
      await token.write.approve([bountyManager.address, maxUint256], { account: user1.account });
      await createBounty(bountyManager, user1.account, { reviewers: SEATS });
      const seats: `0x${string}`[] = [];
      for (let i = 1; i <= SEATS; i++) {
        const seat = getAddress(`0x${(0x1000 + i).toString(16).padStart(40, "0")}`);
        await networkHelpers.impersonateAccount(seat);
        await networkHelpers.setBalance(seat, parseEther("1"));
        await bountyManager.write.addReviewerToWhitelist([seat], { account: admin.account });
        await bountyManager.write.reviewerJoinBounty([1n], { account: seat });
        seats.push(seat);
      }
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
      await bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account });

      for (const seat of seats.slice(0, 256)) {
        await bountyManager.write.review([1n, 1n, 4], { account: seat });
      }

      const { winningSubmissionId, bestScore } = await bountyManager.read.getBounty([1n]);
      assert.deepEqual({ winningSubmissionId, bestScore }, { winningSubmissionId: 1n, bestScore: 4 });
    });
  });
  /** A second bounty, created by user2 just after bounty 1, with its seats taken by the same reviewers. */
  async function openSecondBounty(bountyManager: BountyManager) {
    await createBounty(bountyManager, user2.account);
    for (const reviewer of [user3, user4, user5]) {
      await bountyManager.write.reviewerJoinBounty([2n], { account: reviewer.account });
    }
  }

  describe("openReview and nextReviewable", () => {
    it("nextReviewable returns 0 when there is no bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      assert.equal(await bountyManager.read.nextReviewable(), 0n);
    });

    it("nextReviewable returns 0 while the open bounty takes submissions", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      assert.equal(await bountyManager.read.nextReviewable(), 0n);
    });

    it("nextReviewable never returns a bounty still waiting for reviewers, even long after its dates", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);

      assert.equal(await bountyManager.read.nextReviewable(), 0n);
    });

    it("nextReviewable returns the lowest open bounty past its deadline, then the next one once it is in review", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      await openSecondBounty(bountyManager);
      const { openBountyDeadline } = await bountyManager.read.getBounty([2n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);

      assert.equal(await bountyManager.read.nextReviewable(), 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      assert.equal(await bountyManager.read.nextReviewable(), 2n);
      await bountyManager.write.openReview([2n], { account: user6.account });
      assert.equal(await bountyManager.read.nextReviewable(), 0n);
    });

    it("moves an open bounty with a submission past its deadline to review, for anyone, and emits BountyStatusUpdate", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.setNextBlockTimestamp(openBountyDeadline + 1n);

      await viem.assertions.emitWithArgs(
        bountyManager.write.openReview([1n], { account: user6.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, IN_REVIEW],
      );
      assert.equal((await bountyManager.read.getBounty([1n])).state, IN_REVIEW);
    });

    it("reverts with BountyNotFinalizable at the exact deadline: submissions are still open", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.setNextBlockTimestamp(openBountyDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.openReview([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("reverts with BountyNotFinalizable for a bounty still waiting for reviewers", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.openReview([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("reverts with BountyNotFinalizable the second time: the bounty is already in review", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.openReview([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("reverts with BountyNotFound for id 0 and for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      for (const id of [0n, 2n]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.openReview([id], { account: user6.account }),
          bountyManager,
          "BountyNotFound",
        );
      }
    });

    it("keeps scores coming in review, until the review end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });

      await viem.assertions.emitWithArgs(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "SubmissionReviewed",
        [USER3, 1n, 1n, 2],
      );
    });
  });

  describe("openReview without any submission", () => {
    /** Bounty 1, open, every seat taken, nobody submitted, cancelled by openReview at its deadline. */
    async function deployEmptyCancelledBounty() {
      const contracts = await deployOpenBounty();
      const { openBountyDeadline } = await contracts.bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await contracts.bountyManager.write.openReview([1n], { account: user6.account });
      return contracts;
    }

    it("cancels an open bounty nobody submitted to, for anyone, and emits BountyStatusUpdate with Cancelled", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.setNextBlockTimestamp(openBountyDeadline + 1n);

      await viem.assertions.emitWithArgs(
        bountyManager.write.openReview([1n], { account: user6.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, CANCELLED],
      );
      assert.equal((await bountyManager.read.getBounty([1n])).state, CANCELLED);
    });

    it("still sends a bounty to review when its only commit was locked, its pull request never sent", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);

      await bountyManager.write.openReview([1n], { account: user6.account });
      assert.equal((await bountyManager.read.getBounty([1n])).state, IN_REVIEW);
    });

    it("leaves nothing for the keeper: nextReviewable and nextFinalizable return 0 once it is cancelled", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployEmptyCancelledBounty);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);

      assert.equal(await bountyManager.read.nextReviewable(), 0n);
      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
      await viem.assertions.revertWithCustomError(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("gives the owner the max reward and every seat's fee back, emptying its escrow", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployEmptyCancelledBounty);

      const received = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));
      assert.equal(received, LOCKED);
      assert.equal(await token.read.balanceOf([bountyManager.address]), 0n);
    });

    it("pays the seats no fee, ever: it can't be closed, even after its review end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployEmptyCancelledBounty);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerBountyClaim([1n], { account: user3.account }),
        bountyManager,
        "BountyNotClosed",
      );
    });
  });

  describe("finalize and nextFinalizable", () => {
    it("nextFinalizable returns 0 when there is no bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
    });

    it("nextFinalizable returns 0 while a bounty waits for reviewers before its registration end", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);

      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
    });

    it("cancels a bounty whose seats are still free after its registration end, for anyone, and emits BountyStatusUpdate", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account }); // 1 seat of 3
      const { reviewersRegistrationDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(reviewersRegistrationDeadline + 1n);
      assert.equal(await bountyManager.read.nextFinalizable(), 1n);

      await viem.assertions.emitWithArgs(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, CANCELLED],
      );
      assert.equal((await bountyManager.read.getBounty([1n])).state, CANCELLED);
      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
    });

    it("reverts with BountyNotFinalizable at the exact registration end: a reviewer can still join", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const { reviewersRegistrationDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.setNextBlockTimestamp(reviewersRegistrationDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("closes a bounty in review after its review end, for anyone, and emits BountyStatusUpdate", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);
      assert.equal(await bountyManager.read.nextFinalizable(), 1n);

      await viem.assertions.emitWithArgs(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, CLOSED],
      );
      assert.equal((await bountyManager.read.getBounty([1n])).state, CLOSED);
      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
    });

    it("reverts with BountyNotFinalizable at the exact review end: reviewers can still score", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      await networkHelpers.time.setNextBlockTimestamp(reviewDeadline);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );
    });

    it("needs openReview first for an open bounty past its review end: nextReviewable returns it, nextFinalizable doesn't", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      const { reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);

      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
      assert.equal(await bountyManager.read.nextReviewable(), 1n);
      await viem.assertions.revertWithCustomError(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyNotFinalizable",
      );

      await bountyManager.write.openReview([1n], { account: user6.account });
      await viem.assertions.emitWithArgs(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyStatusUpdate",
        [1n, CLOSED],
      );
    });

    it("nextFinalizable returns the lowest bounty due, then the next one once it is closed", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await createBounty(bountyManager, user2.account); // bounty 2: no reviewer joins it
      const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);

      assert.equal(await bountyManager.read.nextFinalizable(), 1n);
      await bountyManager.write.finalize([1n], { account: user6.account });
      assert.equal(await bountyManager.read.nextFinalizable(), 2n);
      await bountyManager.write.finalize([2n], { account: user6.account });
      assert.equal(await bountyManager.read.nextFinalizable(), 0n);
    });

    it("reverts with BountyNotFinalizable a second time, once the bounty is closed or cancelled", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await createBounty(bountyManager, user2.account); // bounty 2: no reviewer joins it
      const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);
      await bountyManager.write.finalize([1n], { account: user6.account });
      await bountyManager.write.finalize([2n], { account: user6.account });

      for (const id of [1n, 2n]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.finalize([id], { account: user6.account }),
          bountyManager,
          "BountyNotFinalizable",
        );
      }
    });

    it("reverts with BountyNotFound for id 0 and for an id after the last bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);

      for (const id of [0n, 2n]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.finalize([id], { account: user6.account }),
          bountyManager,
          "BountyNotFound",
        );
      }
    });

    it("refuses any score once the bounty is closed", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });
      await networkHelpers.time.increaseTo(reviewDeadline + 1n);
      await bountyManager.write.finalize([1n], { account: user6.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.review([1n, 1n, 2], { account: user3.account }),
        bountyManager,
        "ReviewNotOpened",
      );
    });
  });
  /** user6 locks SHA2 and sends PR2: submission 2 on bounty 1. */
  async function sendSecond(bountyManager: BountyManager) {
    await bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account });
    await bountyManager.write.submit([1n, 2n, SHA2, PR2], { account: user6.account });
  }

  const THREE_SEATS = [user3, user4, user5];
  const FIVE_SEATS = [user3, user4, user5, user8, user9];

  /** The seats score a submission of bounty 1, in that order (undefined: that seat doesn't). */
  async function scoreBy(
    bountyManager: BountyManager,
    submissionId: bigint,
    scores: readonly (number | undefined)[],
    seats = THREE_SEATS,
  ) {
    for (const [seat, score] of scores.entries()) {
      if (score !== undefined) await bountyManager.write.review([1n, submissionId, score], { account: seats[seat].account });
    }
  }

  /** Ends bounty 1's submissions (openReview) and moves past its review end, without finalizing it. */
  async function endReview(bountyManager: BountyManager) {
    const { openBountyDeadline, reviewDeadline } = await bountyManager.read.getBounty([1n]);
    await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
    await bountyManager.write.openReview([1n], { account: user6.account });
    await networkHelpers.time.increaseTo(reviewDeadline + 1n);
  }

  /** Ends bounty 1's submissions and review (openReview, then finalize) and returns its result. */
  async function close(bountyManager: BountyManager) {
    await endReview(bountyManager);
    await bountyManager.write.finalize([1n], { account: user6.account });
    const { winningSubmissionId, bestScore } = await bountyManager.read.getBounty([1n]);
    return { winningSubmissionId, bestScore };
  }

  /** The LINT a transaction paid `who`: their balance after it minus before. */
  async function paid(token: Contracts["token"], who: `0x${string}`, send: () => Promise<unknown>) {
    const before = await token.read.balanceOf([who]);
    await send();
    return (await token.read.balanceOf([who])) - before;
  }

  /** Bounty 1 cancelled by finalize at its registration end, with only user3 seated. */
  async function deployCancelledBounty() {
    const contracts = await deployWithBountyAndReviewers();
    const { bountyManager } = contracts;
    await bountyManager.write.reviewerJoinBounty([1n], { account: user3.account });
    const { reviewersRegistrationDeadline } = await bountyManager.read.getBounty([1n]);
    await networkHelpers.time.increaseTo(reviewersRegistrationDeadline + 1n);
    await bountyManager.write.finalize([1n], { account: user6.account });
    return contracts;
  }

  /** Bounty 1 with 5 seats, taken by user3, user4, user5, user8 and user9. user2 and user6 can submit. */
  async function deployOpenFiveSeatBounty() {
    const contracts = await deployWithFundedOwners();
    const { shop, token, bountyManager } = contracts;
    await createBounty(bountyManager, user1.account, { reviewers: 5 });
    for (const reviewer of FIVE_SEATS) {
      await bountyManager.write.addReviewerToWhitelist([reviewer.account.address], { account: admin.account });
      await bountyManager.write.reviewerJoinBounty([1n], { account: reviewer.account });
    }
    await shop.write.buy({ account: user6.account, value: parseEther("0.1") });
    await token.write.approve([bountyManager.address, 100n * LINT], { account: user6.account });
    return contracts;
  }

  /** The 5-seat bounty with user2's PR (submission 1) and user6's PR (submission 2) sent. */
  async function deployFiveSeatSubmissions() {
    const contracts = await deployOpenFiveSeatBounty();
    const { bountyManager } = contracts;
    await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
    await bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account });
    await sendSecond(bountyManager);
    return contracts;
  }

  describe("finalize: the winner", () => {
    it("records the submission with the highest final score, and that score", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [1, 1, 1]);
      await scoreBy(bountyManager, 2n, [3, 3, 2]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 3 });
    });

    it("gives a tie to the earliest submission, even when reviewers finished the later one first", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 2n, [2, 2, 2]);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 1n, bestScore: 2 });
    });

    it("lets a later top-tier submission win over an earlier, lower one", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [3, 3, 3]);
      await scoreBy(bountyManager, 2n, [4, 4, 4]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 4 });
    });

    it("gives the top tier to the earliest submission that reached it, whatever the scoring order", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 2n, [4, 4, 4]);
      await scoreBy(bountyManager, 1n, [4, 4, 3]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 1n, bestScore: 4 });
    });

    it("counts a submission only some seats scored: its tier is the highest 2 of the 3 seats backed", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [2, 3, undefined]); // user5 never scores it
      await scoreBy(bountyManager, 2n, [1, 1, 1]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 1n, bestScore: 2 });
    });

    it("doesn't let one high first score win once the other seats score 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [4, 0, 0]);
      await scoreBy(bountyManager, 2n, [1, 1, 1]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 1 });
    });

    it("has no winner when every submission scores 0", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [0, 0, 0]);
      await scoreBy(bountyManager, 2n, [0, 0, 1]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 0n, bestScore: 0 });
    });

    it("has no winner when nobody scored", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 0n, bestScore: 0 });
    });

    it("has no winner when the only commit locked never had its pull request sent", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 0n, bestScore: 0 });
    });

    it("has no winner when nobody submitted: the bounty is cancelled at its deadline, not closed", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });

      const { state, winningSubmissionId, bestScore } = await bountyManager.read.getBounty([1n]);
      assert.deepEqual({ state, winningSubmissionId, bestScore }, { state: CANCELLED, winningSubmissionId: 0n, bestScore: 0 });
    });

    it("doesn't let a submission scored by a single seat win, even at the top tier", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [4, undefined, undefined]);
      await scoreBy(bountyManager, 2n, [1, 1, 1]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 1 });
    });

    it("has no winner when the only score came from a single seat", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [undefined, undefined, 4]);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 0n, bestScore: 0 });
    });

    it("with 5 seats, needs 3 scores to win: two top scores lose to three tier-1 scores", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [4, 4], FIVE_SEATS);
      await scoreBy(bountyManager, 2n, [1, 1, 1], FIVE_SEATS);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 1 });
    });

    it("with 5 seats, needs 3 seats behind a tier: 4, 4, 1 is tier 1, not 4", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [4, 4, 1], FIVE_SEATS); // only 2 seats at 4 or more, 3 at 1 or more
      await scoreBy(bountyManager, 2n, [2, 2, 2], FIVE_SEATS);

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 2 });
    });

    it("with 5 seats, only climbs as scores come in: 2, 3, 4 is tier 2, a fourth 4 makes it 3, a fifth 4", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      const tiers: number[] = [];
      for (const [seat, score] of [2, 3, 4, 4, 4].entries()) {
        await bountyManager.write.review([1n, 1n, score], { account: FIVE_SEATS[seat].account });
        tiers.push((await bountyManager.read.getBounty([1n])).bestScore);
      }

      assert.deepEqual(tiers, [0, 0, 2, 3, 4]);
    });

    it("with 5 seats, leaves no stale winner: 4, 4, 0 isn't a tier yet, so a later 0 can't strand the reward", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [4, 4, 0], FIVE_SEATS); // 2 seats at 4: no tier yet
      await scoreBy(bountyManager, 2n, [3, 3, 3], FIVE_SEATS);
      await scoreBy(bountyManager, 1n, [undefined, undefined, undefined, 0], FIVE_SEATS); // a median would fall 4 → 0 here

      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 2n, bestScore: 3 });
    });

    it("follows the winner's own tier up: 4, 1 is tier 1, then a third 4 makes it tier 4", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [4, 1]);
      const before = await bountyManager.read.getBounty([1n]);
      assert.deepEqual([before.winningSubmissionId, before.bestScore], [1n, 1]);

      await scoreBy(bountyManager, 1n, [undefined, undefined, 4]);
      assert.deepEqual(await close(bountyManager), { winningSubmissionId: 1n, bestScore: 4 });
    });

    it("tracks the leader during the review: getBounty shows it before finalize", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [2, 2]);
      const first = await bountyManager.read.getBounty([1n]);
      await scoreBy(bountyManager, 2n, [3, 3]);
      const second = await bountyManager.read.getBounty([1n]);

      assert.deepEqual(
        [first.winningSubmissionId, first.bestScore, second.winningSubmissionId, second.bestScore, second.state],
        [1n, 2, 2n, 3, OPEN],
      );
    });

    it("emits BountyWinner with the winner's wallet and tier", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await endReview(bountyManager);

      await viem.assertions.emitWithArgs(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "BountyWinner",
        [1n, USER2, 2],
      );
    });

    it("emits NoBountyWinner when nobody wins", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, 0, 0]);
      await endReview(bountyManager);

      await viem.assertions.emitWithArgs(
        bountyManager.write.finalize([1n], { account: user6.account }),
        bountyManager,
        "NoBountyWinner",
        [1n],
      );
    });
  });

  describe("finalize: burned stakes", () => {
    /** Closes bounty 1 and returns the LINT finalize burned (the drop in total supply). */
    async function burnedByClose({ token, bountyManager }: Contracts) {
      const supplyBefore = await token.read.totalSupply();
      await close(bountyManager);
      return supplyBefore - (await token.read.totalSupply());
    }

    it("burns the stake of a submission every seat scored 0, out of the bounty manager's escrow", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      const { token, bountyManager } = contracts;
      await scoreBy(bountyManager, 1n, [0, 0, 0]);
      const escrowBefore = await token.read.balanceOf([bountyManager.address]);

      assert.equal(await burnedByClose(contracts), HUNTERS_STAKE);
      assert.equal(await token.read.balanceOf([bountyManager.address]), escrowBefore - HUNTERS_STAKE);
    });

    it("burns the stake of a 0 from a majority of seats (2 of 3)", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(contracts.bountyManager, 1n, [0, 0, undefined]);

      assert.equal(await burnedByClose(contracts), HUNTERS_STAKE);
    });

    it("keeps the stake of a 0 from a single seat: the other seats didn't show up", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(contracts.bountyManager, 1n, [0, undefined, undefined]);

      assert.equal(await burnedByClose(contracts), 0n);
    });

    it("keeps the stake of a pull request nobody scored", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);

      assert.equal(await burnedByClose(contracts), 0n);
    });

    it("keeps the stake of every submission that reached tier 1, winner or not", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(contracts.bountyManager);
      await scoreBy(contracts.bountyManager, 1n, [1, 1, 1]);
      await scoreBy(contracts.bountyManager, 2n, [2, 2, 2]);

      assert.equal(await burnedByClose(contracts), 0n);
    });

    it("burns the stake of a commit locked but whose pull request was never sent", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithPreRegistration);

      assert.equal(await burnedByClose(contracts), HUNTERS_STAKE);
    });

    it("burns every stake due in one go", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(contracts.bountyManager);
      await scoreBy(contracts.bountyManager, 1n, [0, 0, 0]);
      await scoreBy(contracts.bountyManager, 2n, [0, 0, undefined]);

      assert.equal(await burnedByClose(contracts), 2n * HUNTERS_STAKE);
    });

    it("with 5 seats, burns a 0 from 3 seats but not one from 2", async () => {
      const contracts = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(contracts.bountyManager, 1n, [0, 0, 0], FIVE_SEATS);
      await scoreBy(contracts.bountyManager, 2n, [0, 0], FIVE_SEATS);

      assert.equal(await burnedByClose(contracts), HUNTERS_STAKE);
    });

    it("keeps the stake of 0, 4 with the third seat silent: a 0 from 1 seat of 3 isn't a majority", async () => {
      const contracts = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(contracts.bountyManager, 1n, [0, 4, undefined]);

      assert.equal(await burnedByClose(contracts), 0n);
    });

    it("with 5 seats, keeps the stake of 0, 0, 4: the 0s need 3 seats", async () => {
      const contracts = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(contracts.bountyManager, 1n, [0, 0, 4], FIVE_SEATS);

      assert.equal(await burnedByClose(contracts), 0n);
    });

    it("with 5 seats, burns each stake once: the scores after the third 0, 0 or not, change nothing", async () => {
      const contracts = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(contracts.bountyManager, 1n, [0, 0, 0, 0, 0], FIVE_SEATS);
      await scoreBy(contracts.bountyManager, 2n, [0, 0, 0, 4, 4], FIVE_SEATS);

      assert.equal(await burnedByClose(contracts), 2n * HUNTERS_STAKE);
    });

    it("burns the stake the bounty was created with, not the one the admin set later", async () => {
      const contracts = await networkHelpers.loadFixture(deployOpenBounty);
      const { bountyManager } = contracts;
      await bountyManager.write.setHuntersStake([2n * HUNTERS_STAKE], { account: admin.account });
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
      await bountyManager.write.submit([1n, 1n, SHA1, PR], { account: user2.account });
      await scoreBy(bountyManager, 1n, [0, 0, 0]);

      assert.equal(await burnedByClose(contracts), HUNTERS_STAKE);
    });

    it("burns nothing when nobody submitted: the bounty is cancelled at its deadline", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployOpenBounty);
      const supplyBefore = await token.read.totalSupply();
      const { openBountyDeadline } = await bountyManager.read.getBounty([1n]);
      await networkHelpers.time.increaseTo(openBountyDeadline + 1n);
      await bountyManager.write.openReview([1n], { account: user6.account });

      assert.equal(await token.read.totalSupply(), supplyBefore);
    });
  });

  describe("submissionClaim", () => {
    it("pays the winner their tier's reward and their stake back, and emits SubmissionClaimed", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        viem.assertions.emitWithArgs(
          bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
          bountyManager,
          "SubmissionClaimed",
          [USER2, 1n, 1n, LADDER[1] + HUNTERS_STAKE],
        ),
      );
      assert.equal(received, LADDER[1] + HUNTERS_STAKE);
    });

    it("gives a hunter who reached tier 1 without winning their stake back only", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await sendSecond(bountyManager);
      await scoreBy(bountyManager, 1n, [1, 1, 1]);
      await scoreBy(bountyManager, 2n, [3, 3, 3]);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
      );
      assert.equal(received, HUNTERS_STAKE);
    });

    it("gives the stake back for a pull request nobody scored", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
      );
      assert.equal(received, HUNTERS_STAKE);
    });

    it("gives the stake back for a 0 from a single seat", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, undefined, undefined]);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
      );
      assert.equal(received, HUNTERS_STAKE);
    });

    it("with 5 seats, gives the stake back for a 0 from 2 seats", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [0, 0], FIVE_SEATS);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
      );
      assert.equal(received, HUNTERS_STAKE);
    });

    it("gives the stake back for 0, 4 with the third seat silent", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, 4, undefined]);
      await close(bountyManager);

      const received = await paid(token, USER2, () =>
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
      );
      assert.equal(received, HUNTERS_STAKE);
    });

    it("pays a winner whose tier rose after the majority the new tier's reward, and the owner what's left", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [4, 1, 4]); // tier 1 after two scores, tier 4 after the third
      await close(bountyManager);

      const hunter = await paid(token, USER2, () => bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }));
      const owner = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));
      assert.deepEqual({ hunter, owner }, { hunter: LADDER[3] + HUNTERS_STAKE, owner: 0n });
    });

    it("with 5 seats, reverts with SubmissionStakeBurned for 0, 0, 0, 4, 4: later scores don't bring the stake back", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [0, 0, 0, 4, 4], FIVE_SEATS);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
        bountyManager,
        "SubmissionStakeBurned",
      );
    });

    it("reverts with SubmissionStakeBurned for a 0 from a majority of seats", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, 0, undefined]);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
        bountyManager,
        "SubmissionStakeBurned",
      );
    });

    it("reverts with SubmissionStakeBurned for a commit whose pull request was never sent", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
        bountyManager,
        "SubmissionStakeBurned",
      );
    });

    it("reverts with SubmissionAlreadyClaimed on a second claim", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await close(bountyManager);
      await bountyManager.write.submissionClaim([1n, 1n], { account: user2.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
        bountyManager,
        "SubmissionAlreadyClaimed",
      );
    });

    it("reverts with NotSubmissionOwner for any other wallet, the bounty's owner included", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await close(bountyManager);

      for (const other of [user1, user3, user6]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.submissionClaim([1n, 1n], { account: other.account }),
          bountyManager,
          "NotSubmissionOwner",
        );
      }
    });

    it("reverts with BountyNotClosed while open, in review, and after the review end until finalize runs", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      const claim = () => bountyManager.write.submissionClaim([1n, 1n], { account: user2.account });

      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed"); // open
      await endReview(bountyManager); // in review, then past its end
      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed");
    });

    it("reverts with SubmissionNotFound for submission id 0 and for an id after the last one", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      for (const submissionId of [0n, 2n]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.submissionClaim([1n, submissionId], { account: user2.account }),
          bountyManager,
          "SubmissionNotFound",
        );
      }
    });

    it("reverts with BountyNotFound for an unknown bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([2n, 1n], { account: user2.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });

  describe("reviewerBountyClaim", () => {
    it("pays each seat the full fee, and emits ReviewerBountyClaimed", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await close(bountyManager);

      for (const [seat, address] of [
        [user3, USER3],
        [user4, USER4],
        [user5, USER5],
      ] as const) {
        const received = await paid(token, address, () =>
          viem.assertions.emitWithArgs(
            bountyManager.write.reviewerBountyClaim([1n], { account: seat.account }),
            bountyManager,
            "ReviewerBountyClaimed",
            [address, 1n, FEE],
          ),
        );
        assert.equal(received, FEE);
      }
    });

    it("pays the full fee to a seat that scored nothing (author's rule, 2026-11-25)", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, undefined]);
      await close(bountyManager);

      const received = await paid(token, USER5, () => bountyManager.write.reviewerBountyClaim([1n], { account: user5.account }));
      assert.equal(received, FEE);
    });

    it("pays the full fee to a seated reviewer removed from the pool since", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await bountyManager.write.removeReviewerFromWhitelist([USER3], { account: admin.account });
      await close(bountyManager);

      const received = await paid(token, USER3, () => bountyManager.write.reviewerBountyClaim([1n], { account: user3.account }));
      assert.equal(received, FEE);
    });

    it("pays the full fee even when no pull request was sent, once a commit was locked", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithPreRegistration);
      await close(bountyManager);

      const received = await paid(token, USER3, () => bountyManager.write.reviewerBountyClaim([1n], { account: user3.account }));
      assert.equal(received, FEE);
    });

    it("reverts with BountyAlreadyClaimed on a second claim", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);
      await bountyManager.write.reviewerBountyClaim([1n], { account: user3.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerBountyClaim([1n], { account: user3.account }),
        bountyManager,
        "BountyAlreadyClaimed",
      );
    });

    it("reverts with NotBountyReviewer for a wallet without a seat: the owner, a hunter, a pool reviewer who didn't join", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await bountyManager.write.addReviewerToWhitelist([USER7], { account: admin.account });
      await close(bountyManager);

      for (const other of [user1, user2, user7]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.reviewerBountyClaim([1n], { account: other.account }),
          bountyManager,
          "NotBountyReviewer",
        );
      }
    });

    it("reverts with BountyNotClosed while open and after the review end until finalize runs", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      const claim = () => bountyManager.write.reviewerBountyClaim([1n], { account: user3.account });

      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed");
      await endReview(bountyManager);
      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed");
    });

    it("reverts with BountyNotClosed for a seat on a cancelled bounty: the owner gets every fee back", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployCancelledBounty);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerBountyClaim([1n], { account: user3.account }),
        bountyManager,
        "BountyNotClosed",
      );
    });

    it("reverts with BountyNotFound for an unknown bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.reviewerBountyClaim([2n], { account: user3.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });

  describe("ownerBountyClaim", () => {
    it("gives the owner the max reward minus the winner's reward, and emits OwnerBountyClaimed", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [2, 2, 2]);
      await close(bountyManager);

      const received = await paid(token, USER1, () =>
        viem.assertions.emitWithArgs(
          bountyManager.write.ownerBountyClaim([1n], { account: user1.account }),
          bountyManager,
          "OwnerBountyClaimed",
          [USER1, 1n, LADDER[3] - LADDER[1]],
        ),
      );
      assert.equal(received, LADDER[3] - LADDER[1]);
    });

    it("gives the owner the whole max reward when nobody wins", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, 0, 0]);
      await close(bountyManager);

      const received = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));
      assert.equal(received, LADDER[3]);
    });

    it("pays an owner added to the reviewer pool since: the role rule only applies to creating", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [0, 0, 0]);
      await bountyManager.write.addReviewerToWhitelist([USER1], { account: admin.account });
      await close(bountyManager);

      const received = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));
      assert.equal(received, LADDER[3]);
    });

    it("gives the owner nothing after a top-tier win, but still records the claim", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await scoreBy(bountyManager, 1n, [4, 4, 4]);
      await close(bountyManager);

      const received = await paid(token, USER1, () =>
        viem.assertions.emitWithArgs(
          bountyManager.write.ownerBountyClaim([1n], { account: user1.account }),
          bountyManager,
          "OwnerBountyClaimed",
          [USER1, 1n, 0n],
        ),
      );
      assert.equal(received, 0n);
      await viem.assertions.revertWithCustomError(
        bountyManager.write.ownerBountyClaim([1n], { account: user1.account }),
        bountyManager,
        "BountyAlreadyClaimed",
      );
    });

    it("gives the owner of a cancelled bounty the max reward and every seat's fee back, emptying its escrow", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployCancelledBounty);

      const received = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));
      assert.equal(received, LOCKED);
      assert.equal(await token.read.balanceOf([bountyManager.address]), 0n);
    });

    it("never gives the creation fee back: the owner of a cancelled bounty ends the fee short", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployCancelledBounty);

      await bountyManager.write.ownerBountyClaim([1n], { account: user1.account });

      assert.equal(await token.read.balanceOf([USER1]), 1000n * LINT - BOUNTY_FEE);
    });

    it("reverts with BountyAlreadyClaimed on a second claim", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);
      await bountyManager.write.ownerBountyClaim([1n], { account: user1.account });

      await viem.assertions.revertWithCustomError(
        bountyManager.write.ownerBountyClaim([1n], { account: user1.account }),
        bountyManager,
        "BountyAlreadyClaimed",
      );
    });

    it("reverts with NotBountyOwner for anyone else: a seat, a hunter", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      for (const other of [user3, user2]) {
        await viem.assertions.revertWithCustomError(
          bountyManager.write.ownerBountyClaim([1n], { account: other.account }),
          bountyManager,
          "NotBountyOwner",
        );
      }
    });

    it("reverts with BountyNotClosed while reviewers join, while open, and after the review end until finalize runs", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithBountyAndReviewers);
      const claim = () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account });

      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed"); // reviewers join
      for (const reviewer of THREE_SEATS) {
        await bountyManager.write.reviewerJoinBounty([1n], { account: reviewer.account });
      }
      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed"); // open
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA1, USER2)], { account: user2.account });
      await endReview(bountyManager);
      await viem.assertions.revertWithCustomError(claim(), bountyManager, "BountyNotClosed");
    });

    it("reverts with BountyNotFound for an unknown bounty", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await close(bountyManager);

      await viem.assertions.revertWithCustomError(
        bountyManager.write.ownerBountyClaim([2n], { account: user1.account }),
        bountyManager,
        "BountyNotFound",
      );
    });
  });

  // §8 fund safety: once everyone has claimed, every token a bounty locked was paid out or burned.
  describe("claims: every token accounted for", () => {
    it("one top-tier pull request (§4.10 scenario A): the bounty's escrow ends empty, another bounty's is untouched", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await createBounty(bountyManager, user2.account); // bounty 2, still waiting for reviewers
      await scoreBy(bountyManager, 1n, [4, 4, 3]); // 2 of 3 seats at 4: tier 4
      await close(bountyManager);

      let paidOut = 0n;
      paidOut += await paid(token, USER2, () => bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }));
      for (const seat of THREE_SEATS) {
        paidOut += await paid(token, seat.account.address, () =>
          bountyManager.write.reviewerBountyClaim([1n], { account: seat.account }),
        );
      }
      paidOut += await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));

      assert.equal(paidOut, LOCKED + HUNTERS_STAKE); // hunter 400 + 5, seats 3 × 5, owner 0
      assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED); // bounty 2's escrow only
    });

    it("three pull requests (§4.10 scenario B): paid out + burned = locked, another bounty's escrow is untouched", async () => {
      const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await createBounty(bountyManager, user2.account); // bounty 2, still waiting for reviewers
      await sendSecond(bountyManager);
      await shop.write.buy({ account: user7.account, value: parseEther("0.1") });
      await token.write.approve([bountyManager.address, HUNTERS_STAKE], { account: user7.account });
      await bountyManager.write.preRegisterSubmission([1n, commitment(SHA3, USER7)], { account: user7.account });
      await bountyManager.write.submit([1n, 3n, SHA3, PR3], { account: user7.account });
      await scoreBy(bountyManager, 1n, [2, 2, 3]); // user2: tier 2, the winner
      await scoreBy(bountyManager, 2n, [1, 2, undefined]); // user6: 2 seats at 1 or more, tier 1, stake back
      await scoreBy(bountyManager, 3n, [0, 0, 0]); // user7: 0 from every seat, stake burned
      const supplyBefore = await token.read.totalSupply();
      await close(bountyManager);
      const burned = supplyBefore - (await token.read.totalSupply());

      const winner = await paid(token, USER2, () => bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }));
      const second = await paid(token, USER6, () => bountyManager.write.submissionClaim([1n, 2n], { account: user6.account }));
      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 3n], { account: user7.account }),
        bountyManager,
        "SubmissionStakeBurned",
      );
      let fees = 0n;
      for (const seat of THREE_SEATS) {
        fees += await paid(token, seat.account.address, () =>
          bountyManager.write.reviewerBountyClaim([1n], { account: seat.account }),
        );
      }
      const owner = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));

      assert.deepEqual(
        { winner, second, fees, owner, burned },
        {
          winner: LADDER[1] + HUNTERS_STAKE,
          second: HUNTERS_STAKE,
          fees: FEE * BigInt(REVIEWERS),
          owner: LADDER[3] - LADDER[1],
          burned: HUNTERS_STAKE,
        },
      );
      assert.equal(winner + second + fees + owner + burned, LOCKED + 3n * HUNTERS_STAKE);
      assert.equal(await token.read.balanceOf([bountyManager.address]), LOCKED); // bounty 2's escrow only
    });

    it("five seats, 4, 4, 0 then two more 0s: paid out + burned = locked, no reward stranded", async () => {
      const { token, bountyManager } = await networkHelpers.loadFixture(deployFiveSeatSubmissions);
      await scoreBy(bountyManager, 1n, [4, 4, 0, 0, 0], FIVE_SEATS); // user2: three 0s, stake burned
      await scoreBy(bountyManager, 2n, [3, 3, 3], FIVE_SEATS); // user6: tier 3, the winner
      const supplyBefore = await token.read.totalSupply();
      await close(bountyManager);
      const burned = supplyBefore - (await token.read.totalSupply());

      const winner = await paid(token, USER6, () => bountyManager.write.submissionClaim([1n, 2n], { account: user6.account }));
      await viem.assertions.revertWithCustomError(
        bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }),
        bountyManager,
        "SubmissionStakeBurned",
      );
      let fees = 0n;
      for (const seat of FIVE_SEATS) {
        fees += await paid(token, seat.account.address, () =>
          bountyManager.write.reviewerBountyClaim([1n], { account: seat.account }),
        );
      }
      const owner = await paid(token, USER1, () => bountyManager.write.ownerBountyClaim([1n], { account: user1.account }));

      assert.deepEqual(
        { winner, fees, owner, burned },
        { winner: LADDER[2] + HUNTERS_STAKE, fees: 5n * FEE, owner: LADDER[3] - LADDER[2], burned: HUNTERS_STAKE },
      );
      assert.equal(await token.read.balanceOf([bountyManager.address]), 0n);
    });
  });

  describe("while the shop's sales are paused", () => {
    it("still creates bounties, takes stakes and pays claims with the LINT bought before: the pause only stops buy", async () => {
      const { shop, token, bountyManager } = await networkHelpers.loadFixture(deployWithSubmission);
      await shop.write.pause({ account: admin.account });

      await viem.assertions.emit(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated");
      await viem.assertions.emit(
        bountyManager.write.preRegisterSubmission([1n, commitment(SHA2, USER6)], { account: user6.account }),
        bountyManager,
        "SubmissionPreRegistered",
      );
      await scoreBy(bountyManager, 1n, [4, 4, 4]);
      await close(bountyManager);

      const received = await paid(token, USER2, () => bountyManager.write.submissionClaim([1n, 1n], { account: user2.account }));
      assert.equal(received, HUNTERS_STAKE + LADDER[3]);
      await viem.assertions.revertWithCustomError(
        shop.write.buy({ account: user2.account, value: parseEther("1") }),
        shop,
        "EnforcedPause",
      );
    });
  });
});
