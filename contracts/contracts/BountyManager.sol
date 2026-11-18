// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/math/SafeCast.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./lib/Events.sol";
import "./lib/Errors.sol";
import "./token/LintToken.sol";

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
    mapping(uint256 => mapping(address => Submission)) private _submissions;
    mapping(uint256 => mapping(bytes20 => bool)) private _submissionExists;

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
        emit Events.MinDelayForReviewersRegistrationChanged(_minDelayForReviewersRegistration);
    }

    function setMinDelayForOpenBounty(uint32 _minDelayForOpenBounty) external onlyOwner {
        minDelayForOpenBounty = _minDelayForOpenBounty;
        emit Events.MinDelayForOpenBountyChanged(_minDelayForOpenBounty);
    }

    function setMinReviewersFees(uint256 _minReviewersFees) external onlyOwner {
        minReviewersFees = _minReviewersFees;
        emit Events.MinReviewersFeesChanged(_minReviewersFees);
    }

    function setReviewersStake(uint256 _reviewersStake) external onlyOwner {
        reviewersStake = _reviewersStake;
        emit Events.ReviewersStakeChanged(_reviewersStake);
    }

    function setHuntersStake(uint256 _huntersStake) external onlyOwner {
        huntersStake = _huntersStake;
        emit Events.HuntersStakeChanged(_huntersStake);
    }

    /* PRIVATE FUNCTIONS */
    function _setMaxReviewersCount(uint8 _maxReviewersCount) private {
        require(_maxReviewersCount >= MIN_REVIEWERS_COUNT, Errors.InvalidReviewersCount());
        require(_maxReviewersCount % 2 == 1, Errors.InvalidReviewersCount());
        maxReviewersCount = _maxReviewersCount;
        emit Events.MaxReviewersCountChanged(_maxReviewersCount);
    }

    /* EXTERNAL FUNCTIONS */

    function addReviewerToWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = true;
        emit Events.ReviewerAdded(reviewer);
    }

    function removeReviewerFromWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = false;
        emit Events.ReviewerRemoved(reviewer);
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
            reviewersMaxCount >= MIN_REVIEWERS_COUNT &&
                reviewersMaxCount <= maxReviewersCount &&
                reviewersMaxCount % 2 == 1,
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

        emit Events.BountyCreated(msg.sender, bountyCount, issueUrl);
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

        emit Events.ReviewerJoinedBounty(msg.sender, bountyId);
    }

    function submit(uint256 bountyId, string calldata prUrl, bytes20 commitSha) external validBountyId(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Open, Errors.SubmissionNotOpened());
        require(msg.sender != bounty.owner, Errors.OwnerCannotSubmit());
        require(_bountyReviewers[bountyId][msg.sender] == false, Errors.ReviewerCannotSubmit());
        require(commitSha != bytes20(0), Errors.CommitShaRequired());
        require(!_submissionExists[bountyId][commitSha], Errors.AlreadySubmitted());
        Submission storage submission = _submissions[bountyId][msg.sender];
        require(submission.commitSha == bytes20(0), Errors.AlreadySubmitted());

        _submissionExists[bountyId][commitSha] = true;
        submission.commitSha = commitSha;

        token.transferFrom(msg.sender, address(this), bounty.huntersStake);

        emit Events.SubmissionCreated(msg.sender, bountyId, prUrl, commitSha);
    }
}
