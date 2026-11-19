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
    uint32 public minDelayForBountyReview;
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
        uint32 _minDelayForBountyReview,
        uint256 _minReviewersFees,
        uint256 _reviewersStake,
        uint256 _huntersStake,
        LintToken _token
    ) Ownable(owner) {
        _setMaxReviewersCount(_maxReviewersCount);
        minDelayForReviewersRegistration = _minDelayForReviewersRegistration;
        minDelayForOpenBounty = _minDelayForOpenBounty;
        minDelayForBountyReview = _minDelayForBountyReview;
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

    modifier validCommitSha(bytes20 commitSha) {
        require(commitSha != bytes20(0), Errors.CommitShaRequired());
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

    function setMinDelayForBountyReview(uint32 _minDelayForBountyReview) external onlyOwner {
        minDelayForBountyReview = _minDelayForBountyReview;

        emit Events.MinDelayForBountyReviewChanged(_minDelayForBountyReview);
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

    function _computeMedian(uint8[5] memory tierScore, uint8 scoreCount) private pure returns (uint8) {
        uint8 rank = (scoreCount + 1) / 2;
        uint8 seen;
        for (uint8 tier = 0; tier < 5; tier++) {
            seen += tierScore[tier];
            if (seen >= rank) return tier;
        }

        return 0;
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
        uint8 reviewersMaxCount,
        string calldata issueUrl,
        uint256 openDelay,
        uint256 reviewDelay,
        uint256 reviewersFees,
        uint256[4] memory rewardLadder
    ) external {
        require(bytes(issueUrl).length > 0, Errors.IssueUrlRequired());
        require(
            rewardLadder[0] > 0 &&
                rewardLadder[1] > rewardLadder[0] &&
                rewardLadder[2] > rewardLadder[1] &&
                rewardLadder[3] > rewardLadder[2],
            Errors.MalformedRewardLadder()
        );
        require(openDelay >= minDelayForOpenBounty, Errors.InvalidOpenDelay());
        require(reviewDelay >= minDelayForBountyReview, Errors.InvalidBountyReviewDelay());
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
            openBountyDeadline: SafeCast.toUint40(block.timestamp + minDelayForReviewersRegistration + openDelay),
            reviewDeadline: SafeCast.toUint40(
                block.timestamp + minDelayForReviewersRegistration + openDelay + reviewDelay
            ),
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
        require(block.timestamp <= bounty.reviewersRegistrationDeadline, Errors.ReviewersRegistrationClosed());
        require(!_bountyReviewers[bountyId][msg.sender], Errors.ReviewerAlreadyJoined());
        require(msg.sender != bounty.owner, Errors.OwnerCannotReview());

        _bountyReviewers[bountyId][msg.sender] = true;
        bounty.reviewersCount++;

        if (bounty.reviewersCount == bounty.reviewersMaxCount) {
            bounty.state = BountyState.Open;

            emit Events.BountyStatusUpdate(bountyId, BountyState.Open);
        }

        token.transferFrom(msg.sender, address(this), bounty.reviewersStake);

        emit Events.ReviewerJoinedBounty(msg.sender, bountyId);
    }

    function submit(
        uint256 bountyId,
        string calldata prUrl,
        bytes20 commitSha
    ) external validBountyId(bountyId) validCommitSha(commitSha) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Open, Errors.SubmissionNotOpened());
        require(block.timestamp <= bounty.openBountyDeadline, Errors.SubmissionNotOpened());
        require(msg.sender != bounty.owner, Errors.OwnerCannotSubmit());
        require(_bountyReviewers[bountyId][msg.sender] == false, Errors.ReviewerCannotSubmit());
        require(!_submissionExists[bountyId][commitSha], Errors.AlreadySubmitted());

        Submission storage submission = _submissions[bountyId][msg.sender];
        require(submission.commitSha == bytes20(0), Errors.AlreadySubmitted());

        _submissionExists[bountyId][commitSha] = true;
        submission.commitSha = commitSha;

        token.transferFrom(msg.sender, address(this), bounty.huntersStake);

        emit Events.SubmissionCreated(msg.sender, bountyId, prUrl, commitSha);
    }

    function review(
        uint256 bountyId,
        address hunterAddress,
        bytes20 commitSha,
        uint8 score
    ) external validBountyId(bountyId) validCommitSha(commitSha) {
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotReviewerOfThisBounty());

        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Open || bounty.state == BountyState.ReviewInProgress, Errors.ReviewNotOpened());
        require(block.timestamp <= bounty.reviewDeadline, Errors.ReviewNotOpened());

        Submission storage submission = _submissions[bountyId][hunterAddress];
        require(submission.commitSha == commitSha, Errors.SubmissionNotFound());
        require(!submission.reviewersScored[msg.sender], Errors.AlreadyReviewed());
        require(score < 5, Errors.NotAValidScore());

        submission.scoreCount++;
        submission.tierScore[score]++;
        submission.reviewersScored[msg.sender] = true;

        if (bounty.reviewersMaxCount == submission.scoreCount) {
            submission.tier = _computeMedian(submission.tierScore, submission.scoreCount);
            submission.state = SubmissionState.ReviewDone;

            emit Events.SubmissionStatusUpdate(bountyId, hunterAddress, commitSha, SubmissionState.ReviewDone);
        }

        if (submission.state == SubmissionState.NotReviewed) {
            submission.state = SubmissionState.ReviewInProgress;

            emit Events.SubmissionStatusUpdate(bountyId, hunterAddress, commitSha, SubmissionState.ReviewInProgress);
        }

        emit Events.SubmissionReviewed(msg.sender, bountyId, hunterAddress, commitSha, score);
    }
}
