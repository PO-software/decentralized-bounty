// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Submission {
    SubmissionState state;
    bool claimed;
    uint8 tier;
    uint16 scoreCount;
    address owner;
    bytes32 commitShaAddressHash;
    uint16[5] tierScore;
    mapping(address => bool) reviewersScored;
}

enum SubmissionState {
    PreRegistered,
    OpenForReview,
    ReviewInProgress,
    ReviewDone
}
