// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice A bounty on a GitHub issue: who funded it, its dates, its reviewers and its result.
/// @dev Stored by `BountyManager` under ids 1 to `bountyCount`, and returned by `getBounty`.
struct Bounty {
    /// Where the bounty is in its life, see `BountyState`.
    BountyState state;
    /// The tier of the leading submission (1 to 4), or 0 while no submission reaches one.
    uint8 bestScore;
    /// Reviewer seats taken so far.
    uint16 reviewersCount;
    /// Reviewer seats the owner asked for: an odd number, at least 3.
    uint16 reviewersMaxCount;
    /// The wallet that created and funded the bounty.
    address owner;
    /// Last moment (unix seconds) a reviewer can take a seat.
    uint reviewersRegistrationDeadline;
    /// Last moment (unix seconds) a hunter can lock a commit or send a pull request.
    uint openBountyDeadline;
    /// Last moment (unix seconds) a seated reviewer can score.
    uint reviewDeadline;
    /// The fee each seat earns, in LINT base units.
    uint reviewersFees;
    /// The stake each hunter locks on this bounty, in LINT base units (the rule when it was created).
    uint huntersStake;
    /// Submissions so far; their ids go from 1 to this number.
    uint submissionCount;
    /// The leading submission's id, or 0 while there is none; the winner once the bounty is closed.
    uint winningSubmissionId;
    /// The rewards of tiers 1 to 4 in LINT base units, strictly increasing; the last one is the max reward.
    uint[4] rewardLadder;
}

/// @notice The steps of a bounty, in order; it ends either closed or cancelled.
enum BountyState {
    /// Reviewers take the seats; the last seat taken opens the bounty.
    ReviewersRegistration,
    /// Every seat is taken: hunters lock commits and send pull requests until the deadline.
    Open,
    /// The deadline has passed: the seated reviewers finish scoring until the review end.
    ReviewInProgress,
    /// The review is over: the result is final and everyone claims their share.
    Closed,
    /// The registration ended with free seats, or the deadline passed with no commit locked: the owner
    /// takes everything back, the reviewers' fees included.
    Cancelled
}
