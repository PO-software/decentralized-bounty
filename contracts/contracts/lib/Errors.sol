// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

library Errors {
    error MinimalAmountRequired();
    error NoBalanceToWithdraw();
    error WithdrawFailed();
    error NotAuthorizedReviewer();
    error IssueUrlRequired();
    error MalformedRewardLadder();
    error BountyNotFound();
    error InvalidReviewersCount();
    error InvalidMaxSubmissionsCount();
    error InvalidOpenDelay();
    error InvalidBountyReviewDelay();
    error ReviewersFeesTooLow();
    error ReviewersRegistrationClosed();
    error ReviewerAlreadyJoined();
    error OwnerCannotReview();
    error OwnerCannotSubmit();
    error ReviewerCannotSubmit();
    error AlreadySubmitted();
    error SubmissionsLimitReached();
    error CommitShaAddressHashRequired();
    error CommitShaRequired();
    error CommitShaMismatch();
    error SubmissionNotOpened();
    error ReviewNotOpened();
    error SubmissionNotFound();
    error PrUrlRequired();
    error NotSubmissionOwner();
    error AlreadyReviewed();
    error NotAValidScore();
    error SubmissionNotOpenedForReview();
    error BountyNotFinalizable();
    error BountyNotClosed();
    error SubmissionAlreadyClaimed();
    error SubmissionStakeBurned();
    error BountyAlreadyClaimed();
    error NotBountyOwner();
    error NotBountyReviewer();
    error PrivilegedUserNotAllowed();
    error AdminCannotReview();
    error RenounceOwnershipDisabled();
}
