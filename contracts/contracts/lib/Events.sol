// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "../Bounty.sol";
import "../Submission.sol";

/// @title Events
/// @notice The events of the bounty manager. The app rebuilds the reviewer pool, the bounties and their
/// submissions from them.
library Events {
    /// @notice Someone bought LINT.
    /// @param buyer The wallet that paid and received the LINT.
    /// @param amount The LINT minted, in base units.
    event TokenPurchased(address indexed buyer, uint amount);

    /// @notice The admin added a wallet to the reviewer pool.
    /// @param reviewer The wallet added.
    event ReviewerAdded(address indexed reviewer);

    /// @notice The admin removed a wallet from the reviewer pool; it keeps the seats it already took.
    /// @param reviewer The wallet removed.
    event ReviewerRemoved(address indexed reviewer);

    /// @notice A bounty was created and funded.
    /// @param owner The wallet that created it.
    /// @param id The new bounty's id.
    /// @param issueUrl The address of its GitHub issue.
    /// @param bountyFees The creation fee burned, in LINT base units.
    event BountyCreated(address indexed owner, uint indexed id, string issueUrl, uint bountyFees);

    /// @notice A bounty moved to another step.
    /// @param id The bounty's id.
    /// @param state Its new step.
    event BountyStatusUpdate(uint indexed id, BountyState state);

    /// @notice The admin changed the most seats a new bounty can ask for.
    /// @param newCount The new maximum.
    event MaxReviewersCountChanged(uint16 newCount);

    /// @notice The admin changed the submission cap, which applies at once to every bounty.
    /// @param newCount The new cap.
    event MaxSubmissionsCountChanged(uint newCount);

    /// @notice The admin changed the length of the reviewer registration of new bounties.
    /// @param newDelay The new length, in seconds.
    event MinDelayForReviewersRegistrationChanged(uint newDelay);

    /// @notice The admin changed the shortest submission period a new bounty can have.
    /// @param newDelay The new minimum, in seconds.
    event MinDelayForOpenBountyChanged(uint newDelay);

    /// @notice The admin changed the shortest review period a new bounty can have.
    /// @param newDelay The new minimum, in seconds.
    event MinDelayForBountyReviewChanged(uint newDelay);

    /// @notice The admin changed the fee burned when a bounty is created.
    /// @param newAmount The new fee, in LINT base units.
    event BountyFeesChanged(uint newAmount);

    /// @notice The admin changed the lowest fee per seat a new bounty can offer.
    /// @param newAmount The new minimum, in LINT base units.
    event MinReviewersFeesChanged(uint newAmount);

    /// @notice The admin changed the stake hunters lock on new bounties.
    /// @param newAmount The new stake, in LINT base units.
    event HuntersStakeChanged(uint newAmount);

    /// @notice A reviewer from the pool took a seat on a bounty.
    /// @param reviewer The reviewer's wallet.
    /// @param bountyId The bounty's id.
    event ReviewerJoinedBounty(address indexed reviewer, uint indexed bountyId);

    /// @notice A hunter locked a commit on a bounty, with their stake.
    /// @param hunter The hunter's wallet.
    /// @param bountyId The bounty's id.
    /// @param submissionId The new submission's id.
    event SubmissionPreRegistered(address indexed hunter, uint indexed bountyId, uint indexed submissionId);

    /// @notice A hunter sent the pull request of their locked commit: reviewers can now score it.
    /// @param hunter The hunter's wallet.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id.
    /// @param commitSha The commit locked, now revealed.
    /// @param prUrl The address of the pull request.
    event SubmissionOpened(address indexed hunter, uint indexed bountyId, uint indexed submissionId, bytes20 commitSha, string prUrl);

    /// @notice A seated reviewer scored a submission.
    /// @param reviewer The reviewer's wallet.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id.
    /// @param score The score, from 0 to 4.
    event SubmissionReviewed(address indexed reviewer, uint indexed bountyId, uint indexed submissionId, uint8 score);

    /// @notice A submission moved to another step: in review at its first score, reviewed at its last.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id.
    /// @param state Its new step.
    event SubmissionStatusUpdate(uint indexed bountyId, uint indexed submissionId, SubmissionState state);

    /// @notice A hunter claimed their stake back, plus the reward of their tier for the winner.
    /// @param hunter The hunter's wallet.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id.
    /// @param claimedAmount The LINT paid, in base units.
    event SubmissionClaimed(address indexed hunter, uint indexed bountyId, uint indexed submissionId, uint claimedAmount);

    /// @notice A seated reviewer claimed their fee.
    /// @param reviewer The reviewer's wallet.
    /// @param bountyId The bounty's id.
    /// @param claimedAmount The LINT paid, in base units.
    event ReviewerBountyClaimed(address indexed reviewer, uint indexed bountyId, uint claimedAmount);

    /// @notice A bounty's owner claimed back what wasn't paid out.
    /// @param owner The owner's wallet.
    /// @param bountyId The bounty's id.
    /// @param claimedAmount The LINT paid, in base units (possibly 0).
    event OwnerBountyClaimed(address indexed owner, uint indexed bountyId, uint claimedAmount);

    /// @notice A bounty closed with a winner.
    /// @param bountyId The bounty's id.
    /// @param winner The winning hunter's wallet.
    /// @param winnerTier The winner's tier, from 1 to 4.
    event BountyWinner(uint indexed bountyId, address indexed winner, uint8 winnerTier);

    /// @notice A bounty closed without a winner: no submission reached a tier.
    /// @param bountyId The bounty's id.
    event NoBountyWinner(uint indexed bountyId);
}
