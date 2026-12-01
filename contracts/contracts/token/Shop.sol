// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "./LintToken.sol";
import "../lib/Errors.sol";

contract Shop is Ownable2Step, Pausable {
    uint16 public constant RATE = 1000;
    LintToken public immutable token;

    event TokenPurchased(address indexed buyer, uint256 amount);

    constructor(address owner_) Ownable(owner_) {
        token = new LintToken();
    }

    function buy() external payable whenNotPaused {
        require(msg.value > 0, Errors.MinimalAmountRequired());

        uint256 tokenAmount = msg.value * RATE;

        emit TokenPurchased(msg.sender, tokenAmount);

        token.mint(msg.sender, tokenAmount);
    }

    function withdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, Errors.NoBalanceToWithdraw());

        (bool success, ) = owner().call{value: balance}("");
        require(success, Errors.WithdrawFailed());
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function renounceOwnership() public pure override {
        revert Errors.RenounceOwnershipDisabled();
    }
}
