// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "../Bounty.sol";
import "../Submission.sol";

library Events {
    event ReviewerAdded(address indexed reviewer);
    event ReviewerRemoved(address indexed reviewer);
    event BountyCreated(address indexed owner, uint256 indexed id, string issueUrl);
    event BountyStatusUpdate(uint256 indexed id, BountyState state);
    event MaxReviewersCountChanged(uint8 newCount);
    event MinDelayForReviewersRegistrationChanged(uint32 newDelay);
    event MinDelayForOpenBountyChanged(uint32 newDelay);
    event MinDelayForBountyReviewChanged(uint32 newDelay);
    event MinReviewersFeesChanged(uint256 newAmount);
    event ReviewersStakeChanged(uint256 newAmount);
    event HuntersStakeChanged(uint256 newAmount);
    event ReviewerJoinedBounty(address indexed reviewer, uint256 indexed bountyId);
    event SubmissionCreated(address indexed hunter, uint256 indexed bountyId, string prUrl, bytes20 commitSha);
    event SubmissionReviewed(address indexed reviewer, uint256 indexed bountyId, address indexed hunter, bytes20 commitSha, uint8 score);
    event SubmissionStatusUpdate(uint256 indexed bountyId, address indexed hunter, bytes20 commitSha, SubmissionState state);
}
