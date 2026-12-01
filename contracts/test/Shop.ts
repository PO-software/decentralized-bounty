import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, getContractAddress, parseEther, zeroAddress, type Address, type Hash } from "viem";

// Fixed price: 1 ETH = 1,000 LINT (both 18 decimals).
const RATE = 1000n;

describe("Shop", async () => {
  const { viem, networkHelpers } = await network.create();
  const publicClient = await viem.getPublicClient();
  // The deployer only pays gas; `admin` is the initial owner passed to the constructor.
  const [deployer, admin, user1, user2] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const ADMIN = getAddress(admin.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);

  async function deployShop() {
    const shop = await viem.deployContract("Shop", [ADMIN]);
    const token = await viem.getContractAt("LintToken", await shop.read.token());
    return { shop, token };
  }

  async function deployShopWithSales() {
    const { shop, token } = await deployShop();
    await shop.write.buy({ account: user1.account, value: parseEther("1") });
    await shop.write.buy({ account: user2.account, value: parseEther("0.5") });
    return { shop, token };
  }

  const shopBalance = (shop: Address) => publicClient.getBalance({ address: shop });

  describe("deployment", () => {
    it("makes the initial owner the shop owner, not the deployer", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      assert.equal(await shop.read.owner(), ADMIN);
      assert.notEqual(ADMIN, DEPLOYER);
      assert.equal(await shop.read.pendingOwner(), zeroAddress);
    });

    it("rejects the zero address as initial owner", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        viem.deployContract("Shop", [zeroAddress]) as unknown as Promise<Hash>,
        shop,
        "OwnableInvalidOwner",
        [zeroAddress],
      );
    });

    it("exposes the LintToken it created in its constructor", async () => {
      // A contract's nonce starts at 1 (EIP-161), so the shop's first
      // `new LintToken()` lands at the CREATE address for (shop, nonce 1).
      const { shop } = await networkHelpers.loadFixture(deployShop);

      assert.equal(
        await shop.read.token(),
        getContractAddress({ from: getAddress(shop.address), nonce: 1n }),
      );
    });

    it("is the owner of its LintToken (the only minter)", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShop);

      assert.equal(await token.read.symbol(), "LINT");
      assert.equal(await token.read.owner(), getAddress(shop.address));
    });

    it("exposes the fixed rate of 1,000 LINT per ETH", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      assert.equal(BigInt(await shop.read.RATE()), RATE);
    });

    it("starts with no LINT supply and no ETH", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShop);

      assert.equal(await token.read.totalSupply(), 0n);
      assert.equal(await shopBalance(shop.address), 0n);
    });
  });

  describe("buy", () => {
    it("mints msg.value × rate LINT to the buyer", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShop);

      await shop.write.buy({ account: user1.account, value: parseEther("0.5") });

      assert.equal(await token.read.balanceOf([USER1]), parseEther("500"));
      assert.equal(await token.read.totalSupply(), parseEther("500"));
    });

    it("converts 1 wei into 1,000 LINT base units", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShop);

      await shop.write.buy({ account: user1.account, value: 1n });

      assert.equal(await token.read.balanceOf([USER1]), RATE);
    });

    it("keeps the paid ETH in the shop", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);
      const value = parseEther("2");

      await viem.assertions.balancesHaveChanged(
        shop.write.buy({ account: user1.account, value }),
        [
          { address: shop.address, amount: value },
          { address: USER1, amount: -value },
        ],
      );
    });

    it("emits TokenPurchased with the buyer and the minted amount", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.emitWithArgs(
        shop.write.buy({ account: user1.account, value: parseEther("1") }),
        shop,
        "TokenPurchased",
        [USER1, parseEther("1") * RATE],
      );
    });

    it("emits the mint Transfer on the token", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.emitWithArgs(
        shop.write.buy({ account: user1.account, value: parseEther("1") }),
        token,
        "Transfer",
        [zeroAddress, USER1, parseEther("1") * RATE],
      );
    });

    it("adds up successive purchases from several buyers", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShopWithSales);

      await shop.write.buy({ account: user1.account, value: parseEther("0.25") });

      assert.equal(await token.read.balanceOf([USER1]), parseEther("1250"));
      assert.equal(await token.read.balanceOf([USER2]), parseEther("500"));
      assert.equal(await token.read.totalSupply(), parseEther("1750"));
      assert.equal(await shopBalance(shop.address), parseEther("1.75"));
    });

    it("reverts with MinimalAmountRequired when no ETH is sent", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomError(
        shop.write.buy({ account: user1.account, value: 0n }),
        shop,
        "MinimalAmountRequired",
      );
    });
  });

  describe("plain ETH and unknown calls", () => {
    it("rejects a plain ETH transfer (no receive function)", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revert(
        user1.sendTransaction({ to: shop.address, value: parseEther("1") }),
      );
      assert.equal(await shopBalance(shop.address), 0n);
    });

    it("rejects a call to an unknown function (no fallback function)", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revert(
        user1.sendTransaction({ to: shop.address, data: "0xdeadbeef", value: parseEther("1") }),
      );
      assert.equal(await shopBalance(shop.address), 0n);
    });
  });

  describe("minting access", () => {
    it("does not let a user mint LINT directly on the token", async () => {
      const { token } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.mint([USER1, parseEther("1000")], { account: user1.account }),
        token,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("does not let the shop owner mint LINT directly either", async () => {
      const { token } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.mint([ADMIN, parseEther("1000")], { account: admin.account }),
        token,
        "OwnableUnauthorizedAccount",
        [ADMIN],
      );
    });
  });

  describe("withdraw", () => {
    it("sends the whole ETH balance to the owner", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);
      const total = parseEther("1.5");

      await viem.assertions.balancesHaveChanged(shop.write.withdraw({ account: admin.account }), [
        { address: shop.address, amount: -total },
        { address: ADMIN, amount: total },
      ]);
      assert.equal(await shopBalance(shop.address), 0n);
    });

    it("leaves the buyers' LINT untouched", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployShopWithSales);

      await shop.write.withdraw({ account: admin.account });

      assert.equal(await token.read.balanceOf([USER1]), parseEther("1000"));
      assert.equal(await token.read.totalSupply(), parseEther("1500"));
    });

    it("also withdraws ETH forced into the shop without a purchase", async () => {
      // selfdestruct or a block reward can credit a contract without calling it.
      const { shop } = await networkHelpers.loadFixture(deployShop);
      await networkHelpers.setBalance(shop.address, parseEther("3"));

      await viem.assertions.balancesHaveChanged(shop.write.withdraw({ account: admin.account }), [
        { address: shop.address, amount: -parseEther("3") },
        { address: ADMIN, amount: parseEther("3") },
      ]);
    });

    it("reverts with NoBalanceToWithdraw when the shop holds no ETH", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomError(
        shop.write.withdraw({ account: admin.account }),
        shop,
        "NoBalanceToWithdraw",
      );
    });

    it("gives the deployer no rights", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.withdraw({ account: deployer.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [DEPLOYER],
      );
    });

    it("reverts with OwnableUnauthorizedAccount for a non-owner", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.withdraw({ account: user1.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("pays the new owner once the transfer is accepted", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);
      await shop.write.transferOwnership([USER2], { account: admin.account });
      await shop.write.acceptOwnership({ account: user2.account });

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.withdraw({ account: admin.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [ADMIN],
      );
      await viem.assertions.balancesHaveChanged(
        shop.write.withdraw({ account: user2.account }),
        [{ address: USER2, amount: parseEther("1.5") }],
      );
    });

    it("reverts with WithdrawFailed when the owner cannot receive ETH", async () => {
      // Hand the shop to a contract with no receive function (the token itself),
      // then act as that contract to call withdraw.
      const { shop, token } = await networkHelpers.loadFixture(deployShopWithSales);
      await shop.write.transferOwnership([token.address], { account: admin.account });
      await networkHelpers.impersonateAccount(token.address);
      await networkHelpers.setBalance(token.address, parseEther("1"));
      await shop.write.acceptOwnership({ account: token.address });

      await viem.assertions.revertWithCustomError(
        shop.write.withdraw({ account: token.address }),
        shop,
        "WithdrawFailed",
      );
      assert.equal(await shopBalance(shop.address), parseEther("1.5"));
    });
  });

  describe("two-step ownership transfer", () => {
    it("starts a transfer without handing over control", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);

      await viem.assertions.emitWithArgs(
        shop.write.transferOwnership([USER2], { account: admin.account }),
        shop,
        "OwnershipTransferStarted",
        [ADMIN, USER2],
      );

      assert.equal(await shop.read.owner(), ADMIN);
      assert.equal(await shop.read.pendingOwner(), USER2);
      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.withdraw({ account: user2.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER2],
      );
      await viem.assertions.balancesHaveChanged(shop.write.withdraw({ account: admin.account }), [
        { address: ADMIN, amount: parseEther("1.5") },
      ]);
    });

    it("lets only the owner start a transfer", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.transferOwnership([USER1], { account: user1.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("lets only the pending owner accept", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);
      await shop.write.transferOwnership([USER2], { account: admin.account });

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.acceptOwnership({ account: user1.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("hands over control on acceptance", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);
      await shop.write.transferOwnership([USER2], { account: admin.account });

      await viem.assertions.emitWithArgs(
        shop.write.acceptOwnership({ account: user2.account }),
        shop,
        "OwnershipTransferred",
        [ADMIN, USER2],
      );

      assert.equal(await shop.read.owner(), USER2);
      assert.equal(await shop.read.pendingOwner(), zeroAddress);
      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.transferOwnership([USER1], { account: admin.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [ADMIN],
      );
    });

    it("cancels a pending transfer with the zero address", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);
      await shop.write.transferOwnership([USER2], { account: admin.account });

      await shop.write.transferOwnership([zeroAddress], { account: admin.account });

      assert.equal(await shop.read.pendingOwner(), zeroAddress);
      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.acceptOwnership({ account: user2.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER2],
      );
    });

    it("replaces a pending transfer with a new one", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);
      await shop.write.transferOwnership([USER2], { account: admin.account });

      await shop.write.transferOwnership([USER1], { account: admin.account });

      assert.equal(await shop.read.pendingOwner(), USER1);
      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.acceptOwnership({ account: user2.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER2],
      );
    });

    it("reverts with RenounceOwnershipDisabled, so the ETH can always be withdrawn", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShopWithSales);

      await viem.assertions.revertWithCustomError(
        shop.read.renounceOwnership({ account: admin.account.address }),
        shop,
        "RenounceOwnershipDisabled",
      );
      assert.equal(await shop.read.owner(), ADMIN);
      await viem.assertions.balancesHaveChanged(shop.write.withdraw({ account: admin.account }), [
        { address: ADMIN, amount: parseEther("1.5") },
      ]);
    });
  });

  describe("pause", () => {
    async function deployPausedShop() {
      const { shop, token } = await deployShopWithSales();
      await shop.write.pause({ account: admin.account });
      return { shop, token };
    }

    it("starts with sales open", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      assert.equal(await shop.read.paused(), false);
    });

    it("lets the owner pause sales and emits Paused with the owner", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.emitWithArgs(shop.write.pause({ account: admin.account }), shop, "Paused", [ADMIN]);
      assert.equal(await shop.read.paused(), true);
    });

    it("reverts with EnforcedPause for a purchase while paused: no LINT minted, no ETH taken", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployPausedShop);
      const supplyBefore = await token.read.totalSupply();

      await viem.assertions.revertWithCustomError(
        shop.write.buy({ account: user1.account, value: parseEther("1") }),
        shop,
        "EnforcedPause",
      );
      assert.equal(await token.read.totalSupply(), supplyBefore);
      assert.equal(await shopBalance(shop.address), parseEther("1.5"));
    });

    it("lets the owner resume sales and emits Unpaused with the owner", async () => {
      const { shop, token } = await networkHelpers.loadFixture(deployPausedShop);

      await viem.assertions.emitWithArgs(shop.write.unpause({ account: admin.account }), shop, "Unpaused", [ADMIN]);
      assert.equal(await shop.read.paused(), false);
      await shop.write.buy({ account: user1.account, value: parseEther("1") });
      assert.equal(await token.read.balanceOf([USER1]), parseEther("2") * RATE);
    });

    it("still lets the owner withdraw while paused", async () => {
      const { shop } = await networkHelpers.loadFixture(deployPausedShop);

      await viem.assertions.balancesHaveChanged(shop.write.withdraw({ account: admin.account }), [
        { address: ADMIN, amount: parseEther("1.5") },
      ]);
    });

    it("reverts with EnforcedPause when pausing a paused shop", async () => {
      const { shop } = await networkHelpers.loadFixture(deployPausedShop);

      await viem.assertions.revertWithCustomError(shop.write.pause({ account: admin.account }), shop, "EnforcedPause");
    });

    it("reverts with ExpectedPause when resuming an open shop", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomError(shop.write.unpause({ account: admin.account }), shop, "ExpectedPause");
    });

    it("reverts with OwnableUnauthorizedAccount when anyone else pauses", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.pause({ account: user1.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("reverts with OwnableUnauthorizedAccount when anyone else resumes", async () => {
      const { shop } = await networkHelpers.loadFixture(deployPausedShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.unpause({ account: user1.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("gives the deployer no rights", async () => {
      const { shop } = await networkHelpers.loadFixture(deployShop);

      await viem.assertions.revertWithCustomErrorWithArgs(
        shop.write.pause({ account: deployer.account }),
        shop,
        "OwnableUnauthorizedAccount",
        [DEPLOYER],
      );
    });
  });
});
