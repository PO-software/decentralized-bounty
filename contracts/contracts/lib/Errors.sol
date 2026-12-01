// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @title Errors
/// @notice The custom errors of the shop and the bounty manager.
library Errors {
    /// @notice `buy` was called without ETH.
    error MinimalAmountRequired();
    /// @notice `withdraw` was called while the shop holds no ETH.
    error NoBalanceToWithdraw();
    /// @notice The admin wallet refused the ETH sent by `withdraw`.
    error WithdrawFailed();
    /// @notice Only a reviewer in the pool can take a seat.
    error NotAuthorizedReviewer();
    /// @notice A bounty needs the address of its GitHub issue.
    error IssueUrlRequired();
    /// @notice The 4 rewards must be above 0 and strictly increasing.
    error MalformedRewardLadder();
    /// @notice No bounty has this id.
    error BountyNotFound();
    /// @notice A maximum seat count must be odd and at least 3; a bounty's must also stay within the maximum.
    error InvalidReviewersCount();
    /// @notice The submission cap must be at least 1.
    error InvalidMaxSubmissionsCount();
    /// @notice The submission period is shorter than the admin's minimum.
    error InvalidOpenDelay();
    /// @notice The review period is shorter than the admin's minimum.
    error InvalidBountyReviewDelay();
    /// @notice The fee per seat is below the admin's minimum.
    error ReviewersFeesTooLow();
    /// @notice The bounty no longer takes reviewers: every seat is taken, or its registration is over.
    error ReviewersRegistrationClosed();
    /// @notice This reviewer already sits on the bounty.
    error ReviewerAlreadyJoined();
    /// @notice A bounty's owner can't review it.
    error OwnerCannotReview();
    /// @notice A bounty's owner can't submit to it.
    error OwnerCannotSubmit();
    /// @notice A reviewer seated on a bounty can't submit to it, even once removed from the pool.
    error ReviewerCannotSubmit();
    /// @notice This hunter already locked a commit on the bounty, or already sent its pull request.
    error AlreadySubmitted();
    /// @notice The bounty already has the most submissions allowed.
    error SubmissionsLimitReached();
    /// @notice The lock needs the hash of a commit and the hunter's wallet.
    error CommitShaAddressHashRequired();
    /// @notice Sending a pull request needs the commit it holds.
    error CommitShaRequired();
    /// @notice This commit and wallet don't match the hash locked for the submission.
    error CommitShaMismatch();
    /// @notice The bounty doesn't take submissions: it isn't open, or its deadline has passed.
    error SubmissionNotOpened();
    /// @notice The bounty doesn't take scores: it isn't open or in review, or its review end has passed.
    error ReviewNotOpened();
    /// @notice No submission has this id on the bounty.
    error SubmissionNotFound();
    /// @notice Sending a submission needs the address of its pull request.
    error PrUrlRequired();
    /// @notice The submission belongs to another wallet.
    error NotSubmissionOwner();
    /// @notice This reviewer already scored the submission; a score is final.
    error AlreadyReviewed();
    /// @notice A score goes from 0 to 4.
    error NotAValidScore();
    /// @notice The submission can't be scored: its pull request isn't sent, or every seat has scored it.
    error SubmissionNotOpenedForReview();
    /// @notice The bounty isn't due for this step yet, or already went through it.
    error BountyNotFinalizable();
    /// @notice The bounty isn't closed (or cancelled, for its owner) yet.
    error BountyNotClosed();
    /// @notice The hunter already claimed this submission's share.
    error SubmissionAlreadyClaimed();
    /// @notice The submission's stake was burned: its pull request was never sent, or more than half of
    /// the seats scored it 0.
    error SubmissionStakeBurned();
    /// @notice This wallet already claimed its share of the bounty.
    error BountyAlreadyClaimed();
    /// @notice Only the bounty's owner can claim this.
    error NotBountyOwner();
    /// @notice Only a reviewer seated on the bounty can do this.
    error NotBountyReviewer();
    /// @notice The admin and the pool's reviewers can't create bounties or lock commits.
    error PrivilegedUserNotAllowed();
    /// @notice The admin can't be added to the reviewer pool.
    error AdminCannotReview();
    /// @notice The admin role can't be given up, only handed over (`transferOwnership`, then `acceptOwnership`).
    error RenounceOwnershipDisabled();
}
