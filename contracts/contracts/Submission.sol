// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct Submission {

    bytes20 commitSha;
    uint8 reviewedScoresCount;
    uint8 finalScore;
    mapping (address => uint8) scores;

}
