import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress } from "viem";

import BountyManagerModule from "../ignition/modules/BountyManager.js";

const WEEK = 7n * 24n * 60n * 60n; // the delays are uint256: bigint
const LINT = 10n ** 18n;

describe("Ignition deployment (BountyManagerModule)", async () => {
  const { ignition, viem, networkHelpers } = await network.create();
  const [deployer, admin] = await viem.getWalletClients();
  const ADMIN = getAddress(admin.account.address);

  async function deployModule() {
    return ignition.deploy(BountyManagerModule, { parameters: { BountyManagerModule: { admin: ADMIN } } });
  }

  it("wires the bounty manager to the token the shop created", async () => {
    const { shop, lintToken, bountyManager } = await networkHelpers.loadFixture(deployModule);

    assert.equal(await shop.read.token(), lintToken.address);
    assert.equal(await bountyManager.read.token(), lintToken.address);
  });

  it("makes the admin parameter the owner of both contracts, not the deployer", async () => {
    const { shop, bountyManager } = await networkHelpers.loadFixture(deployModule);

    assert.equal(await shop.read.owner(), ADMIN);
    assert.equal(await bountyManager.read.owner(), ADMIN);
    assert.notEqual(ADMIN, getAddress(deployer.account.address));
  });

  it("deploys with the default bounty rules", async () => {
    const { bountyManager } = await networkHelpers.loadFixture(deployModule);

    assert.equal(await bountyManager.read.maxReviewersCount(), 5);
    assert.equal(await bountyManager.read.maxSubmissionsCount(), 2000n);
    assert.equal(await bountyManager.read.minDelayForReviewersRegistration(), 4n * WEEK);
    assert.equal(await bountyManager.read.minDelayForOpenBounty(), 4n * WEEK);
    assert.equal(await bountyManager.read.minDelayForBountyReview(), 4n * WEEK);
    assert.equal(await bountyManager.read.bountyFees(), 10n * LINT);
    assert.equal(await bountyManager.read.minReviewersFees(), 100n * LINT);
    assert.equal(await bountyManager.read.huntersStake(), 50n * LINT);
  });
});
