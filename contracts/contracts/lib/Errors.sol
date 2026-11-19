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
    error InvalidReviewersCount();
    error InvalidOpenDelay();
    error InvalidBountyReviewDelay();
    error ReviewersFeesTooLow();
    error ReviewersRegistrationClosed();
    error ReviewerAlreadyJoined();
    error OwnerCannotReview();
    error OwnerCannotSubmit();
    error ReviewerCannotSubmit();
    error AlreadySubmitted();
    error CommitShaRequired();
    error SubmissionNotOpened();
    error ReviewNotOpened();
    error NotReviewerOfThisBounty();
    error SubmissionNotFound();
    error AlreadyReviewed();
    error NotAValidScore();

}
