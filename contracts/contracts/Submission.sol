// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Submission {
    SubmissionState state;
    bool claimed;
    uint8 tier;
    uint8 scoreCount;
    address owner;
    bytes32 commitShaAddressHash;
    uint8[5] tierScore;
    mapping(address => bool) reviewersScored;
}

enum SubmissionState {
    PreRegistered,
    OpenForReview,
    ReviewInProgress,
    ReviewDone
}
