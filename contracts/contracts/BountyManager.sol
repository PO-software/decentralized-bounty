// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./Errors.sol";

contract BountyManager is Ownable2Step {
    uint24 public minDelayForReviewersRegistration = 4 weeks;
    uint24 public minDelayForOpenBounty = 4 weeks;
    uint256 public bountyCount;
    mapping(address => bool) private _reviewersWhitelist;
    mapping(uint256 => Bounty) private _bounties;
    mapping(uint256 => address[]) private _bountyReviewers;
    mapping(uint256 => Submission[]) private _submissions;

    event ReviewerAdded(address indexed reviewer);
    event ReviewerRemoved(address indexed reviewer);
    event BountyCreated(address indexed owner, uint256 indexed id, string issueUrl);

    constructor(address owner) Ownable(owner) {}

    modifier onlyReviewer() {
        require(_reviewersWhitelist[msg.sender], Errors.NotAuthorizedReviewer());
        _;
    }

    function getBounty(uint256 bountyId) external view returns (Bounty memory) {
        require(bountyId > 0 && bountyId <= bountyCount, Errors.BountyNotFound());
        return _bounties[bountyId];
    }

    function createBounty(string calldata issueUrl, uint256[4] memory rewardLadder, uint256 delay) external {
        require(bytes(issueUrl).length > 0, Errors.IssueUrlRequired());
        require(
            rewardLadder[0] > 0 &&
                rewardLadder[1] > rewardLadder[0] &&
                rewardLadder[2] > rewardLadder[1] &&
                rewardLadder[3] > rewardLadder[2],
            Errors.MalformedRewardLadder()
        );
        require(delay >= minDelayForReviewersRegistration + minDelayForOpenBounty, Errors.DeadlineTooShort());

        bountyCount++;
        _bounties[bountyCount] = Bounty({
            owner: msg.sender,
            state: BountyState.ReviewersRegistration,
            bestScore: 0,
            currentWinner: address(0),
            rewardLadder: rewardLadder,
            deadline: block.timestamp + delay
        });

        emit BountyCreated(msg.sender, bountyCount, issueUrl);
    }

    function addReviewerToWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = true;
        emit ReviewerAdded(reviewer);
    }

    function removeReviewerFromWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = false;
        emit ReviewerRemoved(reviewer);
    }
}
