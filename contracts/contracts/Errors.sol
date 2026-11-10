// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

library Errors {

    error MinimalAmountRequired();
    error NoBalanceToWithdraw();
    error WithdrawFailed();
    error NotAuthorizedReviewer();
    error DeadlineTooShort();
    error IssueUrlRequired();
    error MalformedRewardLadder();
    error BountyNotFound();
    
}
