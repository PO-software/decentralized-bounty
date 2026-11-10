// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Bounty {

    BountyState state;
    uint8 bestScore;
    address currentWinner;
    address owner;
    uint256[4] rewardLadder;
    uint256 deadline;

}

enum BountyState {

    ReviewersRegistration,
    Open,
    Closed,
    Cancelled
    
}
