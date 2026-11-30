import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, parseEther, zeroAddress } from "viem";

describe("LintToken", async () => {
  const { viem, networkHelpers } = await network.create();
  const [deployer, user1, user2] = await viem.getWalletClients();
  const DEPLOYER = getAddress(deployer.account.address);
  const USER1 = getAddress(user1.account.address);
  const USER2 = getAddress(user2.account.address);

  // Deployed directly here, so the test wallet is the owner (the only minter).
  // In production the shop deploys the token and becomes its owner.
  async function deployToken() {
    const token = await viem.deployContract("LintToken");
    return { token };
  }

  async function deployTokenWithBalance() {
    const { token } = await deployToken();
    await token.write.mint([USER1, parseEther("100")]);
    return { token };
  }

  describe("deployment", () => {
    it("has the Lint Token name, LINT symbol and 18 decimals", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      assert.equal(await token.read.name(), "Lint Token");
      assert.equal(await token.read.symbol(), "LINT");
      assert.equal(await token.read.decimals(), 18);
    });

    it("starts with no supply", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      assert.equal(await token.read.totalSupply(), 0n);
    });

    it("makes the deployer the owner", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      assert.equal(await token.read.owner(), DEPLOYER);
    });
  });

  describe("mint", () => {
    it("lets the owner mint to any address", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      await token.write.mint([USER1, parseEther("100")]);

      assert.equal(await token.read.balanceOf([USER1]), parseEther("100"));
      assert.equal(await token.read.totalSupply(), parseEther("100"));
    });

    it("emits a Transfer from the zero address", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      await viem.assertions.emitWithArgs(
        token.write.mint([USER1, parseEther("1")]),
        token,
        "Transfer",
        [zeroAddress, USER1, parseEther("1")],
      );
    });

    it("adds up successive mints", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      await token.write.mint([USER1, parseEther("10")]);
      await token.write.mint([USER1, parseEther("5")]);
      await token.write.mint([USER2, parseEther("1")]);

      assert.equal(await token.read.balanceOf([USER1]), parseEther("15"));
      assert.equal(await token.read.balanceOf([USER2]), parseEther("1"));
      assert.equal(await token.read.totalSupply(), parseEther("16"));
    });

    it("reverts with OwnableUnauthorizedAccount for any other caller", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.mint([USER1, parseEther("1")], { account: user1.account }),
        token,
        "OwnableUnauthorizedAccount",
        [USER1],
      );
    });

    it("reverts with ERC20InvalidReceiver when minting to the zero address", async () => {
      const { token } = await networkHelpers.loadFixture(deployToken);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.mint([zeroAddress, parseEther("1")]),
        token,
        "ERC20InvalidReceiver",
        [zeroAddress],
      );
    });
  });

  // ERC20Burnable: the bounty manager will burn slashed stakes it holds.
  describe("burn", () => {
    it("lets a holder burn their own tokens", async () => {
      const { token } = await networkHelpers.loadFixture(deployTokenWithBalance);

      await viem.assertions.emitWithArgs(
        token.write.burn([parseEther("40")], { account: user1.account }),
        token,
        "Transfer",
        [USER1, zeroAddress, parseEther("40")],
      );
      assert.equal(await token.read.balanceOf([USER1]), parseEther("60"));
      assert.equal(await token.read.totalSupply(), parseEther("60"));
    });

    it("reverts with ERC20InsufficientBalance when burning more than the balance", async () => {
      const { token } = await networkHelpers.loadFixture(deployTokenWithBalance);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.burn([parseEther("101")], { account: user1.account }),
        token,
        "ERC20InsufficientBalance",
        [USER1, parseEther("100"), parseEther("101")],
      );
    });

    it("lets an approved spender burn, using up the allowance", async () => {
      const { token } = await networkHelpers.loadFixture(deployTokenWithBalance);
      await token.write.approve([USER2, parseEther("30")], { account: user1.account });

      await token.write.burnFrom([USER1, parseEther("30")], { account: user2.account });

      assert.equal(await token.read.balanceOf([USER1]), parseEther("70"));
      assert.equal(await token.read.allowance([USER1, USER2]), 0n);
      assert.equal(await token.read.totalSupply(), parseEther("70"));
    });

    it("never lets the owner burn someone else's tokens without an allowance", async () => {
      // The owner (the shop, in production) can mint, but not take tokens away.
      const { token } = await networkHelpers.loadFixture(deployTokenWithBalance);

      await viem.assertions.revertWithCustomErrorWithArgs(
        token.write.burnFrom([USER1, parseEther("1")]),
        token,
        "ERC20InsufficientAllowance",
        [DEPLOYER, 0n, parseEther("1")],
      );
      assert.equal(await token.read.balanceOf([USER1]), parseEther("100"));
    });
  });
});
