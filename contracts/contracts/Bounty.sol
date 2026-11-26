// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Bounty {
    BountyState state;
    uint8 bestScore;
    uint16 reviewersCount;
    uint16 reviewersMaxCount;
    address owner;
    uint reviewersRegistrationDeadline;
    uint openBountyDeadline;
    uint reviewDeadline;
    uint reviewersFees;
    uint huntersStake;
    uint submissionCount;
    uint winningSubmissionId;
    uint[4] rewardLadder;
}

enum BountyState {
    ReviewersRegistration,
    Open,
    ReviewInProgress,
    Closed,
    Cancelled
}
