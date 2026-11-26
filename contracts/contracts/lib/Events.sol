// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "../Bounty.sol";
import "../Submission.sol";

library Events {
    event ReviewerAdded(address indexed reviewer);
    event ReviewerRemoved(address indexed reviewer);
    event BountyCreated(address indexed owner, uint indexed id, string issueUrl);
    event BountyStatusUpdate(uint indexed id, BountyState state);
    event MaxReviewersCountChanged(uint16 newCount);
    event MaxSubmissionsCountChanged(uint newCount);
    event MinDelayForReviewersRegistrationChanged(uint newDelay);
    event MinDelayForOpenBountyChanged(uint newDelay);
    event MinDelayForBountyReviewChanged(uint newDelay);
    event MinReviewersFeesChanged(uint newAmount);
    event HuntersStakeChanged(uint newAmount);
    event ReviewerJoinedBounty(address indexed reviewer, uint indexed bountyId);
    event SubmissionPreRegistered(address indexed hunter, uint indexed bountyId, uint indexed submissionId);
    event SubmissionOpened(address indexed hunter, uint indexed bountyId, uint indexed submissionId, bytes20 commitSha, string prUrl);
    event SubmissionReviewed(address indexed reviewer, uint indexed bountyId, uint indexed submissionId, uint8 score);
    event SubmissionStatusUpdate(uint indexed bountyId, uint indexed submissionId, SubmissionState state);
    event SubmissionClaimed(address indexed hunter, uint indexed bountyId, uint indexed submissionId, uint claimedAmount);
    event ReviewerBountyClaimed(address indexed reviewer, uint indexed bountyId, uint claimedAmount);
    event OwnerBountyClaimed(address indexed owner, uint indexed bountyId, uint claimedAmount);
    event BountyWinner(uint indexed bountyId, address indexed winner, uint8 winnerTier);
    event NoBountyWinner(uint indexed bountyId);
}
