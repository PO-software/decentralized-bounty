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
    uint16 public maxReviewersCount;
    uint public maxSubmissionsCount;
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
    mapping(uint => uint) private _burnedStakesCount;
    mapping(uint => mapping(address => bool)) private _claimed;

    /* CONSTRUCTOR */

    constructor(
        address owner_,
        uint16 maxReviewersCount_,
        uint maxSubmissionsCount_,
        uint minDelayForReviewersRegistration_,
        uint minDelayForOpenBounty_,
        uint minDelayForBountyReview_,
        uint minReviewersFees_,
        uint huntersStake_,
        LintToken token_
    ) Ownable(owner_) {
        _setMaxReviewersCount(maxReviewersCount_);
        _setMaxSubmissionsCount(maxSubmissionsCount_);
        minDelayForReviewersRegistration = minDelayForReviewersRegistration_;
        minDelayForOpenBounty = minDelayForOpenBounty_;
        minDelayForBountyReview = minDelayForBountyReview_;
        minReviewersFees = minReviewersFees_;
        huntersStake = huntersStake_;
        token = token_;
    }

    /* MODIFIERS */

    modifier notPrivilegedUser() {
        require(msg.sender != owner() && !_reviewersWhitelist[msg.sender], Errors.PrivilegedUserNotAllowed());
        _;
    }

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

    modifier notClaimed(uint bountyId) {
        require(!_claimed[bountyId][msg.sender], Errors.BountyAlreadyClaimed());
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

    function setMaxReviewersCount(uint16 maxReviewersCount_) external onlyOwner {
        _setMaxReviewersCount(maxReviewersCount_);

        emit Events.MaxReviewersCountChanged(maxReviewersCount_);
    }

    function setMaxSubmissionsCount(uint maxSubmissionsCount_) external onlyOwner {
        _setMaxSubmissionsCount(maxSubmissionsCount_);

        emit Events.MaxSubmissionsCountChanged(maxSubmissionsCount_);
    }

    function setMinDelayForReviewersRegistration(uint minDelayForReviewersRegistration_) external onlyOwner {
        minDelayForReviewersRegistration = minDelayForReviewersRegistration_;

        emit Events.MinDelayForReviewersRegistrationChanged(minDelayForReviewersRegistration_);
    }

    function setMinDelayForOpenBounty(uint minDelayForOpenBounty_) external onlyOwner {
        minDelayForOpenBounty = minDelayForOpenBounty_;

        emit Events.MinDelayForOpenBountyChanged(minDelayForOpenBounty_);
    }

    function setMinDelayForBountyReview(uint minDelayForBountyReview_) external onlyOwner {
        minDelayForBountyReview = minDelayForBountyReview_;

        emit Events.MinDelayForBountyReviewChanged(minDelayForBountyReview_);
    }

    function setMinReviewersFees(uint minReviewersFees_) external onlyOwner {
        minReviewersFees = minReviewersFees_;

        emit Events.MinReviewersFeesChanged(minReviewersFees_);
    }

    function setHuntersStake(uint huntersStake_) external onlyOwner {
        huntersStake = huntersStake_;

        emit Events.HuntersStakeChanged(huntersStake_);
    }

    /* PRIVATE FUNCTIONS */

    function _setMaxReviewersCount(uint16 maxReviewersCount_) private {
        require(
            maxReviewersCount_ >= MIN_REVIEWERS_COUNT && maxReviewersCount_ % 2 == 1,
            Errors.InvalidReviewersCount()
        );

        maxReviewersCount = maxReviewersCount_;
    }

    function _setMaxSubmissionsCount(uint maxSubmissionsCount_) private {
        require(maxSubmissionsCount_ > 0, Errors.InvalidMaxSubmissionsCount());

        maxSubmissionsCount = maxSubmissionsCount_;
    }

    function _computeTier(uint16[5] memory tierScore, uint16 reviewersMaxCount) private pure returns (uint8) {
        uint16 atLeast = 0;
        for (uint8 tier = 4; tier > 0; tier--) {
            atLeast += tierScore[tier];
            if (atLeast > reviewersMaxCount / 2) {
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
            uint winningId = bounty.winningSubmissionId;
            if (winningId > 0) {
                emit Events.BountyWinner(bountyId, _submissions[bountyId][winningId].owner, bounty.bestScore);
            } else {
                emit Events.NoBountyWinner(bountyId);
            }

            bounty.state = BountyState.Closed;

            emit Events.BountyStatusUpdate(bountyId, BountyState.Closed);

            uint burnableStakesCount = _burnedStakesCount[bountyId];
            if (burnableStakesCount > 0) {
                delete _burnedStakesCount[bountyId];
                token.burn(burnableStakesCount * bounty.huntersStake);
            }
        }
    }

    function _isStakeBurned(Bounty storage bounty, Submission storage submission) private view returns (bool) {
        return
            submission.state == SubmissionState.PreRegistered || submission.tierScore[0] > bounty.reviewersMaxCount / 2;
    }

    /* PUBLIC FUNCTIONS */

    function renounceOwnership() public pure override {
        revert Errors.RenounceOwnershipDisabled();
    }

    /* EXTERNAL FUNCTIONS */

    function addReviewerToWhitelist(address reviewer) external onlyOwner {
        require(reviewer != owner(), Errors.AdminCannotReview());

        _reviewersWhitelist[reviewer] = true;

        emit Events.ReviewerAdded(reviewer);
    }

    function removeReviewerFromWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = false;
        emit Events.ReviewerRemoved(reviewer);
    }

    function createBounty(
        uint16 reviewersMaxCount,
        string calldata issueUrl,
        uint openDelay,
        uint reviewDelay,
        uint reviewersFees,
        uint[4] memory rewardLadder
    ) external notPrivilegedUser {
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
        Bounty storage bounty = _bounties[bountyCount];
        bounty.owner = msg.sender;
        bounty.reviewersRegistrationDeadline = block.timestamp + minDelayForReviewersRegistration;
        bounty.openBountyDeadline = block.timestamp + minDelayForReviewersRegistration + openDelay;
        bounty.reviewDeadline = block.timestamp + minDelayForReviewersRegistration + openDelay + reviewDelay;
        bounty.rewardLadder = rewardLadder;
        bounty.reviewersMaxCount = reviewersMaxCount;
        bounty.reviewersFees = reviewersFees;
        bounty.huntersStake = huntersStake;

        emit Events.BountyCreated(msg.sender, bountyCount, issueUrl);

        token.transferFrom(msg.sender, address(this), reviewersFees * reviewersMaxCount + rewardLadder[3]);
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
    ) external notPrivilegedUser validBountyId(bountyId) submissionsOpened(_bounties[bountyId]) returns (uint) {
        require(commitShaAddressHash != bytes32(0), Errors.CommitShaAddressHashRequired());

        Bounty storage bounty = _bounties[bountyId];
        require(msg.sender != bounty.owner, Errors.OwnerCannotSubmit());
        require(!_bountyReviewers[bountyId][msg.sender], Errors.ReviewerCannotSubmit());
        require(!_bountyHunters[bountyId][msg.sender], Errors.AlreadySubmitted());
        require(bounty.submissionCount < maxSubmissionsCount, Errors.SubmissionsLimitReached());

        _bountyHunters[bountyId][msg.sender] = true;

        bounty.submissionCount++;
        Submission storage submission = _submissions[bountyId][bounty.submissionCount];
        submission.commitShaAddressHash = commitShaAddressHash;
        submission.owner = msg.sender;

        _burnedStakesCount[bountyId]++;

        emit Events.SubmissionPreRegistered(msg.sender, bountyId, bounty.submissionCount);

        token.transferFrom(msg.sender, address(this), bounty.huntersStake);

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

        _burnedStakesCount[bountyId]--;

        submission.state = SubmissionState.OpenForReview;

        emit Events.SubmissionOpened(msg.sender, bountyId, submissionId, commitSha, prUrl);
    }

    function review(
        uint bountyId,
        uint submissionId,
        uint8 score
    ) external validBountyId(bountyId) validSubmissionId(bountyId, submissionId) {
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotBountyReviewer());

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

        submission.tier = _computeTier(submission.tierScore, bounty.reviewersMaxCount);

        if (score == 0 && submission.tierScore[0] == bounty.reviewersMaxCount / 2 + 1) {
            _burnedStakesCount[bountyId]++;
        }

        if (
            submission.tier > bounty.bestScore ||
            (submission.tier == bounty.bestScore && submissionId < bounty.winningSubmissionId)
        ) {
            bounty.bestScore = submission.tier;
            bounty.winningSubmissionId = submissionId;
        }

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

    function submissionClaim(
        uint bountyId,
        uint submissionId
    ) external validBountyId(bountyId) validSubmissionId(bountyId, submissionId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed, Errors.BountyNotClosed());

        Submission storage submission = _submissions[bountyId][submissionId];
        require(!submission.claimed, Errors.SubmissionAlreadyClaimed());
        require(submission.owner == msg.sender, Errors.NotSubmissionOwner());
        require(!_isStakeBurned(bounty, submission), Errors.SubmissionStakeBurned());

        submission.claimed = true;

        uint claimedAmount = bounty.huntersStake;
        if (bounty.winningSubmissionId == submissionId) {
            claimedAmount += bounty.rewardLadder[submission.tier - 1];
        }

        emit Events.SubmissionClaimed(msg.sender, bountyId, submissionId, claimedAmount);

        token.transfer(msg.sender, claimedAmount);
    }

    function reviewerBountyClaim(uint bountyId) external validBountyId(bountyId) notClaimed(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed, Errors.BountyNotClosed());
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotBountyReviewer());

        _claimed[bountyId][msg.sender] = true;

        uint claimedAmount = bounty.reviewersFees;

        emit Events.ReviewerBountyClaimed(msg.sender, bountyId, claimedAmount);

        token.transfer(msg.sender, claimedAmount);
    }

    function ownerBountyClaim(uint bountyId) external validBountyId(bountyId) notClaimed(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed || bounty.state == BountyState.Cancelled, Errors.BountyNotClosed());
        require(bounty.owner == msg.sender, Errors.NotBountyOwner());

        _claimed[bountyId][msg.sender] = true;

        uint claimedAmount = bounty.rewardLadder[3];
        if (bounty.bestScore > 0) {
            claimedAmount -= bounty.rewardLadder[bounty.bestScore - 1];
        }

        if (bounty.state == BountyState.Cancelled) {
            claimedAmount += bounty.reviewersFees * bounty.reviewersMaxCount;
        }

        emit Events.OwnerBountyClaimed(msg.sender, bountyId, claimedAmount);

        if (claimedAmount > 0) {
            token.transfer(msg.sender, claimedAmount);
        }
    }
}
