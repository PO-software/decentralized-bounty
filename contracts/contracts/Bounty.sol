// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Bounty {
    BountyState state;
    uint8 reviewersCount;
    uint8 reviewersMaxCount;
    uint8 bestScore;
    address currentWinner;
    uint40 reviewersRegistrationDeadline;
    uint40 openBountyDeadline;
    address owner;
    uint40 reviewDeadline;
    uint256 reviewersFees;
    uint256 reviewersStake;
    uint256 huntersStake;
    uint256[4] rewardLadder;
}

enum BountyState {
    ReviewersRegistration,
    Open,
    ReviewInProgress,
    Closed,
    Cancelled
}
