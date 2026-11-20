// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Bounty {
    BountyState state;
    uint8 reviewersCount;
    uint8 reviewersMaxCount;
    uint8 bestScore;
    address owner;
    uint reviewersRegistrationDeadline;
    uint openBountyDeadline;
    uint reviewDeadline;
    uint reviewersFees;
    uint reviewersStake;
    uint huntersStake;
    uint submissionCount;
    uint winningSubmisionId;
    uint[4] rewardLadder;
}

enum BountyState {
    ReviewersRegistration,
    Open,
    ReviewInProgress,
    Closed,
    Cancelled
}
