// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Submission {
    SubmissionState state;
    bytes20 commitSha;
    uint8 tier;
    uint8 scoreCount;
    uint8[5] tierScore;
    mapping(address => bool) reviewersScored;
}

enum SubmissionState {
    NotReviewed,
    ReviewInProgress,
    ReviewDone
}
