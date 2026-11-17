import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, type Hash, parseEther, zeroAddress } from "viem";

const WEEK = 7 * 24 * 60 * 60;
const LINT = 10n ** 18n;

// Deployment parameters used by the fixture.
const MAX_REVIEWERS = 5;
const REGISTRATION_DELAY = 4 * WEEK;
const OPEN_DELAY = 4 * WEEK;
const MIN_FEE = 5n * LINT;
const REVIEWERS_STAKE = 20n * LINT;
const HUNTERS_STAKE = 5n * LINT;

// A bounty must last at least the reviewer registration period plus the open period.
const MIN_DELAY = BigInt(REGISTRATION_DELAY + OPEN_DELAY);
type Ladder = readonly [bigint, bigint, bigint, bigint];
const LADDER: Ladder = [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT];
const ISSUE = "https://github.com/PO-software/decentralized-bounty/issues/12";
const REVIEWERS = 3;
const FEE = MIN_FEE; // per reviewer
// What createBounty pulls from the owner: the max reward plus every reviewer's fee.
const LOCKED = LADDER[3] + FEE * BigInt(REVIEWERS); // 415 LINT

const REVIEWERS_REGISTRATION = 0; // BountyState.ReviewersRegistration

/** LADDER with one tier replaced. */
const withTier = (index: number, value: bigint) => LADDER.map((v, i) => (i === index ? value : v)) as unknown as Ladder;

describe("BountyManager", async () => {
  const { viem, networkHelpers } = await network.create();
  // The deployer only pays gas; `admin` is the initial owner passed to the constructor.
  const [deployer, admin, user1, user2, user3] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const ADMIN = getAddress(admin.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);
  const USER3 = getAddress(user3.account.address);

  /** The constructor arguments, with any of them replaced. */
  function constructorArgs(token: `0x${string}`, p: { owner?: `0x${string}`; maxReviewers?: number } = {}) {
    return [
      p.owner ?? ADMIN,
      p.maxReviewers ?? MAX_REVIEWERS,
      REGISTRATION_DELAY,
      OPEN_DELAY,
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

  /** createBounty with the default arguments, any of them replaced. */
  function createBounty(
    bountyManager: BountyManager,
    account: Account,
    p: { issue?: string; ladder?: Ladder; delay?: bigint; reviewers?: number; fee?: bigint } = {},
  ) {
    return bountyManager.write.createBounty(
      [p.issue ?? ISSUE, p.ladder ?? LADDER, p.delay ?? MIN_DELAY, p.reviewers ?? REVIEWERS, p.fee ?? FEE],
      { account },
    );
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
        value: 2 * WEEK,
        set: (bm: BountyManager, account: Account) => bm.write.setMinDelayForReviewersRegistration([2 * WEEK], { account }),
        get: (bm: BountyManager) => bm.read.minDelayForReviewersRegistration(),
        event: "MinDelayForReviewersRegistrationChanged",
      },
      {
        name: "setMinDelayForOpenBounty",
        value: 3 * WEEK,
        set: (bm: BountyManager, account: Account) => bm.write.setMinDelayForOpenBounty([3 * WEEK], { account }),
        get: (bm: BountyManager) => bm.read.minDelayForOpenBounty(),
        event: "MinDelayForOpenBountyChanged",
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

    it("shorter minimum delays accept a closer deadline for new bounties", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

      await bountyManager.write.setMinDelayForReviewersRegistration([WEEK], { account: admin.account });
      await bountyManager.write.setMinDelayForOpenBounty([WEEK], { account: admin.account });

      await viem.assertions.emit(
        createBounty(bountyManager, user1.account, { delay: BigInt(2 * WEEK) }),
        bountyManager,
        "BountyCreated",
      );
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

    it("never changes a bounty that already exists: its stakes and registration end stay as created", async () => {
      const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);
      await createBounty(bountyManager, user1.account);
      const before = await bountyManager.read.getBounty([1n]);

      await bountyManager.write.setReviewersStake([REVIEWERS_STAKE * 2n], { account: admin.account });
      await bountyManager.write.setHuntersStake([HUNTERS_STAKE * 2n], { account: admin.account });
      await bountyManager.write.setMinDelayForReviewersRegistration([WEEK], { account: admin.account });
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
      await createBounty(bountyManager, user1.account, { delay: MIN_DELAY + 3600n });
      const createdAt = await networkHelpers.time.latest();

      assert.deepEqual(await bountyManager.read.getBounty([1n]), {
        state: REVIEWERS_REGISTRATION,
        reviewersCount: 0, // reviewers who joined
        reviewersMaxCount: REVIEWERS, // seats
        bestScore: 0,
        currentWinner: zeroAddress,
        reviewersRegistrationDeadline: createdAt + REGISTRATION_DELAY,
        owner: USER1,
        deadline: createdAt + Number(MIN_DELAY) + 3600,
        reviewersFees: FEE,
        reviewersStake: REVIEWERS_STAKE,
        huntersStake: HUNTERS_STAKE,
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

    describe("deadline", () => {
      it("accepts a delay of exactly the two minimum periods", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.emit(createBounty(bountyManager, user1.account), bountyManager, "BountyCreated");
      });

      it("reverts with DeadlineTooShort one second below the minimum", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { delay: MIN_DELAY - 1n }),
          bountyManager,
          "DeadlineTooShort",
        );
      });

      it("reverts with DeadlineTooShort for a zero delay", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { delay: 0n }),
          bountyManager,
          "DeadlineTooShort",
        );
      });

      it("reverts with SafeCastOverflowedUintDowncast for a deadline beyond uint40, instead of wrapping around", async () => {
        const { bountyManager } = await networkHelpers.loadFixture(deployWithFundedOwners);

        // 2^40 would wrap to "now" with a plain cast.
        await viem.assertions.revertWithCustomError(
          createBounty(bountyManager, user1.account, { delay: 2n ** 40n }),
          bountyManager,
          "SafeCastOverflowedUintDowncast",
        );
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
});
