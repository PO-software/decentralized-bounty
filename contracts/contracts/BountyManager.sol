// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./lib/Events.sol";
import "./lib/Errors.sol";
import "./token/LintToken.sol";

contract BountyManager is Ownable2Step {
    /* STORAGE */

    uint8 public constant MIN_REVIEWERS_COUNT = 3;
    uint8 public maxReviewersCount;
    uint16 public maxSubmissionsCount;
    uint public minDelayForReviewersRegistration;
    uint public minDelayForOpenBounty;
    uint public minDelayForBountyReview;
    uint public bountyCount;
    uint public minReviewersFees;
    uint public huntersStake;
    LintToken public immutable token;

    mapping(address => bool) private _reviewersWhitelist;
    mapping(uint => Bounty) private _bounties;
    mapping(uint => mapping(address => bool)) private _bountyReviewers;
    mapping(uint => mapping(uint => Submission)) private _submissions;
    mapping(uint => mapping(address => bool)) private _bountyHunters;

    /* CONSTRUCTOR */

    constructor(
        address owner,
        uint8 _maxReviewersCount,
        uint16 _maxSubmissionsCount,
        uint _minDelayForReviewersRegistration,
        uint _minDelayForOpenBounty,
        uint _minDelayForBountyReview,
        uint _minReviewersFees,
        uint _huntersStake,
        LintToken _token
    ) Ownable(owner) {
        _setMaxReviewersCount(_maxReviewersCount);
        maxSubmissionsCount = _maxSubmissionsCount;
        minDelayForReviewersRegistration = _minDelayForReviewersRegistration;
        minDelayForOpenBounty = _minDelayForOpenBounty;
        minDelayForBountyReview = _minDelayForBountyReview;
        minReviewersFees = _minReviewersFees;
        huntersStake = _huntersStake;
        token = _token;
    }

    /* MODIFIERS */

    modifier onlyReviewer() {
        require(_reviewersWhitelist[msg.sender], Errors.NotAuthorizedReviewer());
        _;
    }

    modifier validBountyId(uint bountyId) {
        require(bountyId > 0 && bountyId <= bountyCount, Errors.BountyNotFound());
        _;
    }

    modifier submissionsOpened(Bounty storage bounty) {
        require(bounty.state == BountyState.Open, Errors.SubmissionNotOpened());
        require(block.timestamp <= bounty.openBountyDeadline, Errors.SubmissionNotOpened());
        _;
    }

    modifier validSubmissionId(uint bountyId, uint submissionId) {
        require(submissionId > 0 && submissionId <= _bounties[bountyId].submissionCount, Errors.SubmissionNotFound());
        _;
    }

    /* GETTERS */

    function getBounty(uint bountyId) external view validBountyId(bountyId) returns (Bounty memory) {
        return _bounties[bountyId];
    }

    function nextReviewable() external view returns (uint) {
        for (uint id = 1; id <= bountyCount; id++) {
            if (_isReviewable(_bounties[id])) {
                return id;
            }
        }

        return 0;
    }

    function nextFinalizable() external view returns (uint) {
        for (uint id = 1; id <= bountyCount; id++) {
            if (_isFinalizable(_bounties[id])) {
                return id;
            }
        }

        return 0;
    }

    /* SETTERS */

    function setMaxReviewersCount(uint8 _maxReviewersCount) external onlyOwner {
        _setMaxReviewersCount(_maxReviewersCount);
    }

    function setMaxSubmissionsCount(uint16 _maxSubmissionsCount) external onlyOwner {
        require(_maxSubmissionsCount > 0 && _maxSubmissionsCount <= 4000, Errors.InvalidMaxSubmissionsCount());
        maxSubmissionsCount = _maxSubmissionsCount;

        emit Events.MaxSubmissionsCountChanged(_maxSubmissionsCount);
    }

    function setMinDelayForReviewersRegistration(uint _minDelayForReviewersRegistration) external onlyOwner {
        minDelayForReviewersRegistration = _minDelayForReviewersRegistration;

        emit Events.MinDelayForReviewersRegistrationChanged(_minDelayForReviewersRegistration);
    }

    function setMinDelayForOpenBounty(uint _minDelayForOpenBounty) external onlyOwner {
        minDelayForOpenBounty = _minDelayForOpenBounty;

        emit Events.MinDelayForOpenBountyChanged(_minDelayForOpenBounty);
    }

    function setMinDelayForBountyReview(uint _minDelayForBountyReview) external onlyOwner {
        minDelayForBountyReview = _minDelayForBountyReview;

        emit Events.MinDelayForBountyReviewChanged(_minDelayForBountyReview);
    }

    function setMinReviewersFees(uint _minReviewersFees) external onlyOwner {
        minReviewersFees = _minReviewersFees;

        emit Events.MinReviewersFeesChanged(_minReviewersFees);
    }

    function setHuntersStake(uint _huntersStake) external onlyOwner {
        huntersStake = _huntersStake;

        emit Events.HuntersStakeChanged(_huntersStake);
    }

    /* PRIVATE FUNCTIONS */

    function _setMaxReviewersCount(uint8 _maxReviewersCount) private {
        require(
            _maxReviewersCount >= MIN_REVIEWERS_COUNT && _maxReviewersCount % 2 == 1,
            Errors.InvalidReviewersCount()
        );

        maxReviewersCount = _maxReviewersCount;

        emit Events.MaxReviewersCountChanged(_maxReviewersCount);
    }

    function _computeMedian(uint8[5] memory tierScore, uint8 scoreCount) private pure returns (uint8) {
        uint8 rank = (scoreCount + 1) / 2;
        uint8 seen;
        for (uint8 tier = 0; tier < 5; tier++) {
            seen += tierScore[tier];

            if (seen >= rank) {
                return tier;
            }
        }

        return 0;
    }

    function _isFinalizable(Bounty storage bounty) private view returns (bool) {
        if (bounty.state == BountyState.ReviewersRegistration) {
            return block.timestamp > bounty.reviewersRegistrationDeadline;
        }

        if (bounty.state == BountyState.ReviewInProgress) {
            return block.timestamp > bounty.reviewDeadline;
        }

        return false;
    }

    function _isReviewable(Bounty storage bounty) private view returns (bool) {
        if (bounty.state == BountyState.Open) {
            return block.timestamp > bounty.openBountyDeadline;
        }

        return false;
    }

    function _openReview(uint bountyId) private {
        Bounty storage bounty = _bounties[bountyId];
        require(_isReviewable(bounty), Errors.BountyNotFinalizable());

        bounty.state = BountyState.ReviewInProgress;

        emit Events.BountyStatusUpdate(bountyId, BountyState.ReviewInProgress);
    }

    function _finalize(uint bountyId) private {
        Bounty storage bounty = _bounties[bountyId];
        require(_isFinalizable(bounty), Errors.BountyNotFinalizable());

        if (bounty.state == BountyState.ReviewersRegistration) {
            bounty.state = BountyState.Cancelled;

            emit Events.BountyStatusUpdate(bountyId, BountyState.Cancelled);
        }

        if (bounty.state == BountyState.ReviewInProgress) {
            address winner;
            (winner, bounty.winningSubmissionId, bounty.bestScore) = _computeWinner(bountyId, bounty);

            bounty.state = BountyState.Closed;

            emit Events.BountyStatusUpdate(bountyId, BountyState.Closed);
        }
    }

    function _computeWinner(uint bountyId, Bounty storage bounty) private view returns (address, uint, uint8) {
        address winner;
        uint winningSubmissionId;
        uint8 winnerTier;

        for (uint id = 1; id <= bounty.submissionCount; id++) {
            Submission storage submission = _submissions[bountyId][id];
            if (submission.tier > winnerTier) {
                winner = submission.owner;
                winningSubmissionId = id;
                winnerTier = submission.tier;

                if (submission.tier == 4) {
                    break;
                }
            }
        }

        return (winner, winningSubmissionId, winnerTier);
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
        uint openDelay,
        uint reviewDelay,
        uint reviewersFees,
        uint[4] memory rewardLadder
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
            reviewersRegistrationDeadline: block.timestamp + minDelayForReviewersRegistration,
            openBountyDeadline: block.timestamp + minDelayForReviewersRegistration + openDelay,
            reviewDeadline: block.timestamp + minDelayForReviewersRegistration + openDelay + reviewDelay,
            rewardLadder: rewardLadder,
            reviewersCount: 0,
            reviewersMaxCount: reviewersMaxCount,
            reviewersFees: reviewersFees,
            huntersStake: huntersStake,
            submissionCount: 0,
            winningSubmissionId: 0
        });

        token.transferFrom(msg.sender, address(this), reviewersFees * reviewersMaxCount + rewardLadder[3]);

        emit Events.BountyCreated(msg.sender, bountyCount, issueUrl);
    }

    function reviewerJoinBounty(uint bountyId) external onlyReviewer validBountyId(bountyId) {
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

        emit Events.ReviewerJoinedBounty(msg.sender, bountyId);
    }

    function preRegisterSubmission(
        uint bountyId,
        bytes32 commitShaAddressHash
    ) external validBountyId(bountyId) submissionsOpened(_bounties[bountyId]) returns (uint) {
        require(commitShaAddressHash != bytes32(0), Errors.CommitShaAddressHashRequired());

        Bounty storage bounty = _bounties[bountyId];
        require(msg.sender != bounty.owner, Errors.OwnerCannotSubmit());
        require(_bountyReviewers[bountyId][msg.sender] == false, Errors.ReviewerCannotSubmit());
        require(!_bountyHunters[bountyId][msg.sender], Errors.AlreadySubmitted());
        require(bounty.submissionCount < maxSubmissionsCount, Errors.SubmissionsLimitReached());

        _bountyHunters[bountyId][msg.sender] = true;

        bounty.submissionCount++;
        Submission storage submission = _submissions[bountyId][bounty.submissionCount];
        submission.commitShaAddressHash = commitShaAddressHash;
        submission.owner = msg.sender;

        token.transferFrom(msg.sender, address(this), bounty.huntersStake);

        emit Events.SubmissionPreRegistered(msg.sender, bountyId, bounty.submissionCount);

        return bounty.submissionCount;
    }

    function submit(
        uint bountyId,
        uint submissionId,
        bytes20 commitSha,
        string calldata prUrl
    )
        external
        validBountyId(bountyId)
        submissionsOpened(_bounties[bountyId])
        validSubmissionId(bountyId, submissionId)
    {
        require(commitSha != bytes20(0), Errors.CommitShaRequired());
        require(bytes(prUrl).length > 0, Errors.PrUrlRequired());

        Submission storage submission = _submissions[bountyId][submissionId];
        require(submission.owner == msg.sender, Errors.NotSubmissionOwner());
        require(
            keccak256(abi.encodePacked(commitSha, msg.sender)) == submission.commitShaAddressHash,
            Errors.CommitShaMismatch()
        );
        require(submission.state == SubmissionState.PreRegistered, Errors.AlreadySubmitted());

        submission.state = SubmissionState.OpenForReview;

        emit Events.SubmissionOpened(msg.sender, bountyId, submissionId, commitSha, prUrl);
    }

    function review(
        uint bountyId,
        uint submissionId,
        uint8 score
    ) external validBountyId(bountyId) validSubmissionId(bountyId, submissionId) {
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotReviewerOfThisBounty());

        Bounty storage bounty = _bounties[bountyId];
        require(
            bounty.state == BountyState.Open || bounty.state == BountyState.ReviewInProgress,
            Errors.ReviewNotOpened()
        );
        require(block.timestamp <= bounty.reviewDeadline, Errors.ReviewNotOpened());

        Submission storage submission = _submissions[bountyId][submissionId];
        require(
            submission.state == SubmissionState.OpenForReview || submission.state == SubmissionState.ReviewInProgress,
            Errors.SubmissionNotOpenedForReview()
        );
        require(!submission.reviewersScored[msg.sender], Errors.AlreadyReviewed());
        require(score < 5, Errors.NotAValidScore());

        submission.scoreCount++;
        submission.tierScore[score]++;
        submission.reviewersScored[msg.sender] = true;

        submission.tier = _computeMedian(submission.tierScore, submission.scoreCount);

        if (bounty.reviewersMaxCount == submission.scoreCount) {
            submission.state = SubmissionState.ReviewDone;

            emit Events.SubmissionStatusUpdate(bountyId, submissionId, SubmissionState.ReviewDone);
        } else if (submission.state == SubmissionState.OpenForReview) {
            submission.state = SubmissionState.ReviewInProgress;

            emit Events.SubmissionStatusUpdate(bountyId, submissionId, SubmissionState.ReviewInProgress);
        }

        emit Events.SubmissionReviewed(msg.sender, bountyId, submissionId, score);
    }

    function openReview(uint bountyId) external validBountyId(bountyId) {
        _openReview(bountyId);
    }

    function finalize(uint bountyId) external validBountyId(bountyId) {
        _finalize(bountyId);
    }
}
