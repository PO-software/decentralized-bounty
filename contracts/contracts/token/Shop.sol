// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./LintToken.sol";
import "../lib/Errors.sol";

/// @title Shop
/// @notice Sells LINT for ETH at a fixed rate: 1 ETH = 1,000 LINT. The admin withdraws the ETH and can
/// pause sales.
/// @dev Deploys the LINT token in its constructor and stays its only owner, so `buy` is the only way to
/// mint. Pausing stops `buy` only: `withdraw` and LINT itself keep working.
contract Shop is Ownable2Step, Pausable {
    /// @notice LINT minted per ETH paid (both have 18 decimals).
    uint16 public constant RATE = 1000;
    /// @notice The LINT token, created by this shop.
    LintToken public immutable token;

    /// @notice Someone bought LINT.
    /// @param buyer The wallet that paid and received the LINT.
    /// @param amount The LINT minted, in base units.
    event TokenPurchased(address indexed buyer, uint256 amount);

    /// @notice Deploys the shop and its LINT token.
    /// @param owner_ The admin: withdraws the ETH and pauses sales. Not the deployer, which only pays the gas.
    constructor(address owner_) Ownable(owner_) {
        token = new LintToken();
    }

    /// @notice Buys LINT with the ETH sent: `msg.value × RATE` LINT go to the sender.
    /// @dev Reverts with `MinimalAmountRequired` without ETH, and with `EnforcedPause` while sales are paused.
    function buy() external payable whenNotPaused {
        require(msg.value > 0, Errors.MinimalAmountRequired());

        uint256 tokenAmount = msg.value * RATE;

        emit TokenPurchased(msg.sender, tokenAmount);

        token.mint(msg.sender, tokenAmount);
    }

    /// @notice Sends all the ETH the shop holds to the admin. Works while sales are paused too.
    /// @dev Reverts with `NoBalanceToWithdraw` when there is none, and with `WithdrawFailed` if the admin's
    /// wallet refuses ETH.
    function withdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, Errors.NoBalanceToWithdraw());

        (bool success, ) = owner().call{value: balance}("");
        require(success, Errors.WithdrawFailed());
    }

    /// @notice Pauses sales: `buy` reverts until `unpause`. Admin only.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Resumes sales. Admin only.
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Disabled: the shop always keeps an admin, or its ETH would be locked for good.
    /// @dev Always reverts with `RenounceOwnershipDisabled`. Hand the role over with `transferOwnership`, then
    /// `acceptOwnership`.
    function renounceOwnership() public pure override {
        revert Errors.RenounceOwnershipDisabled();
    }
}
