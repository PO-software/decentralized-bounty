// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/math/SafeCast.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./Errors.sol";
import "./LintToken.sol";

contract BountyManager is Ownable2Step {
    /* STORAGE */

    uint8 public constant MIN_REVIEWERS_COUNT = 3;
    uint8 public maxReviewersCount;
    uint32 public minDelayForReviewersRegistration;
    uint32 public minDelayForOpenBounty;
    uint256 public bountyCount;
    uint256 public minReviewersFees;
    uint256 public reviewersStake;
    uint256 public huntersStake;
    LintToken public immutable token;
    mapping(address => bool) private _reviewersWhitelist;
    mapping(uint256 => Bounty) private _bounties;
    mapping(uint256 => mapping(address => bool)) private _bountyReviewers;
    mapping(uint256 => Submission[]) private _submissions;

    /* EVENTS */

    event ReviewerAdded(address indexed reviewer);
    event ReviewerRemoved(address indexed reviewer);
    event BountyCreated(address indexed owner, uint256 indexed id, string issueUrl);
    event MaxReviewersCountChanged(uint8 newCount);
    event MinDelayForReviewersRegistrationChanged(uint32 newDelay);
    event MinDelayForOpenBountyChanged(uint32 newDelay);
    event MinReviewersFeesChanged(uint256 newAmount);
    event ReviewersStakeChanged(uint256 newAmount);
    event HuntersStakeChanged(uint256 newAmount);
    event ReviewerJoinedBounty(address indexed reviewer, uint256 indexed bountyId);

    /* CONSTRUCTOR */

    constructor(
        address owner,
        uint8 _maxReviewersCount,
        uint32 _minDelayForReviewersRegistration,
        uint32 _minDelayForOpenBounty,
        uint256 _minReviewersFees,
        uint256 _reviewersStake,
        uint256 _huntersStake,
        LintToken _token
    ) Ownable(owner) {
        _setMaxReviewersCount(_maxReviewersCount);
        minDelayForReviewersRegistration = _minDelayForReviewersRegistration;
        minDelayForOpenBounty = _minDelayForOpenBounty;
        minReviewersFees = _minReviewersFees;
        reviewersStake = _reviewersStake;
        huntersStake = _huntersStake;
        token = _token;
    }

    /* MODIFIERS */

    modifier onlyReviewer() {
        require(_reviewersWhitelist[msg.sender], Errors.NotAuthorizedReviewer());
        _;
    }

    modifier validBountyId(uint256 bountyId) {
        require(bountyId > 0 && bountyId <= bountyCount, Errors.BountyNotFound());
        _;
    }

    /* GETTERS */

    function getBounty(uint256 bountyId) external view validBountyId(bountyId) returns (Bounty memory) {
        return _bounties[bountyId];
    }

    /* SETTERS */

    function setMaxReviewersCount(uint8 _maxReviewersCount) external onlyOwner {
        _setMaxReviewersCount(_maxReviewersCount);
    }

    function setMinDelayForReviewersRegistration(uint32 _minDelayForReviewersRegistration) external onlyOwner {
        minDelayForReviewersRegistration = _minDelayForReviewersRegistration;
        emit MinDelayForReviewersRegistrationChanged(_minDelayForReviewersRegistration);
    }

    function setMinDelayForOpenBounty(uint32 _minDelayForOpenBounty) external onlyOwner {
        minDelayForOpenBounty = _minDelayForOpenBounty;
        emit MinDelayForOpenBountyChanged(_minDelayForOpenBounty);
    }

    function setMinReviewersFees(uint256 _minReviewersFees) external onlyOwner {
        minReviewersFees = _minReviewersFees;
        emit MinReviewersFeesChanged(_minReviewersFees);
    }

    function setReviewersStake(uint256 _reviewersStake) external onlyOwner {
        reviewersStake = _reviewersStake;
        emit ReviewersStakeChanged(_reviewersStake);
    }

    function setHuntersStake(uint256 _huntersStake) external onlyOwner {
        huntersStake = _huntersStake;
        emit HuntersStakeChanged(_huntersStake);
    }

    /* PRIVATE FUNCTIONS */
    function _setMaxReviewersCount(uint8 _maxReviewersCount) private {
        require(_maxReviewersCount >= MIN_REVIEWERS_COUNT, Errors.InvalidReviewersCount());
        require(_maxReviewersCount % 2 == 1, Errors.InvalidReviewersCount());
        maxReviewersCount = _maxReviewersCount;
        emit MaxReviewersCountChanged(_maxReviewersCount);
    }

    /* EXTERNAL FUNCTIONS */

    function addReviewerToWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = true;
        emit ReviewerAdded(reviewer);
    }

    function removeReviewerFromWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = false;
        emit ReviewerRemoved(reviewer);
    }

    function createBounty(
        string calldata issueUrl,
        uint256[4] memory rewardLadder,
        uint256 delay,
        uint8 reviewersMaxCount,
        uint256 reviewersFees
    ) external {
        require(bytes(issueUrl).length > 0, Errors.IssueUrlRequired());
        require(
            rewardLadder[0] > 0 &&
                rewardLadder[1] > rewardLadder[0] &&
                rewardLadder[2] > rewardLadder[1] &&
                rewardLadder[3] > rewardLadder[2],
            Errors.MalformedRewardLadder()
        );
        require(delay >= minDelayForReviewersRegistration + minDelayForOpenBounty, Errors.DeadlineTooShort());
        require(
            reviewersMaxCount >= MIN_REVIEWERS_COUNT && reviewersMaxCount <= maxReviewersCount && reviewersMaxCount % 2 == 1,
            Errors.InvalidReviewersCount()
        );
        require(reviewersFees >= minReviewersFees, Errors.ReviewersFeesTooLow());

        bountyCount++;
        _bounties[bountyCount] = Bounty({
            owner: msg.sender,
            state: BountyState.ReviewersRegistration,
            bestScore: 0,
            currentWinner: address(0),
            reviewersRegistrationDeadline: SafeCast.toUint40(block.timestamp + minDelayForReviewersRegistration),
            deadline: SafeCast.toUint40(block.timestamp + delay),
            rewardLadder: rewardLadder,
            reviewersCount: 0,
            reviewersMaxCount: reviewersMaxCount,
            reviewersFees: reviewersFees,
            reviewersStake: reviewersStake,
            huntersStake: huntersStake
        });

        token.transferFrom(msg.sender, address(this), reviewersFees * reviewersMaxCount + rewardLadder[3]);

        emit BountyCreated(msg.sender, bountyCount, issueUrl);
    }

    function reviewerJoinBounty(uint256 bountyId) external onlyReviewer validBountyId(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.ReviewersRegistration, Errors.ReviewersRegistrationClosed());
        require(!_bountyReviewers[bountyId][msg.sender], Errors.ReviewerAlreadyJoined());
        require(msg.sender != bounty.owner, Errors.OwnerCannotReview());
    
        _bountyReviewers[bountyId][msg.sender] = true;
        bounty.reviewersCount++;

        if (bounty.reviewersCount == bounty.reviewersMaxCount) {
            bounty.state = BountyState.Open;
        }

        token.transferFrom(msg.sender, address(this), bounty.reviewersStake);

        emit ReviewerJoinedBounty(msg.sender, bountyId);
    }
}
