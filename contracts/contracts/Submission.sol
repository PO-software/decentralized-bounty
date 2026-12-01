// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice A hunter's submission to a bounty: the locked commit, then its scores.
/// @dev Stored by `BountyManager` per bounty under ids 1 to the bounty's `submissionCount`.
/// It holds a mapping, so it never leaves storage whole.
struct Submission {
    /// Where the submission is, see `SubmissionState`.
    SubmissionState state;
    /// Whether the hunter has claimed their stake (and reward).
    bool claimed;
    /// The highest tier (1 to 4) that more than half of the seats scored at or above, or 0; it never goes down.
    uint8 tier;
    /// Scores received so far.
    uint16 scoreCount;
    /// The hunter's wallet.
    address owner;
    /// keccak256 of the commit SHA and the hunter's wallet (`abi.encodePacked`): the commit stays hidden,
    /// and a copied lock is useless to anyone else.
    bytes32 commitShaAddressHash;
    /// How many seats gave each score, from 0 to 4.
    uint16[5] tierScore;
    /// The seated reviewers who already scored it.
    mapping(address => bool) reviewersScored;
}

/// @notice The steps of a submission, in order.
enum SubmissionState {
    /// The commit is locked; the pull request isn't sent yet.
    PreRegistered,
    /// The pull request is sent; no seat has scored it yet.
    OpenForReview,
    /// At least one seat has scored it.
    ReviewInProgress,
    /// Every seat has scored it.
    ReviewDone
}
