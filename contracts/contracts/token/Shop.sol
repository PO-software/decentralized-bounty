// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./LintToken.sol";
import "../lib/Errors.sol";

contract Shop is Ownable2Step {
    
    uint16 public constant RATE = 1000;
    LintToken public immutable token;

    event TokenPurchased(address indexed buyer, uint256 amount);

    constructor(address owner) Ownable(owner) {
        token = new LintToken();
    }

    function buy() external payable {
        require(msg.value > 0, Errors.MinimalAmountRequired());

        uint256 tokenAmount = msg.value * RATE;
        token.mint(msg.sender, tokenAmount);

        emit TokenPurchased(msg.sender, tokenAmount);
    }

    function withdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        require(balance > 0, Errors.NoBalanceToWithdraw());

        (bool success, ) = owner().call{value: balance}("");
        require(success, Errors.WithdrawFailed());
    }
}
