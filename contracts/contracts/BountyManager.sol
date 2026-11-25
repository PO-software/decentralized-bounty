// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./lib/Events.sol";
import "./lib/Errors.sol";
import "./token/LintToken.sol";

contract BountyManager is Ownable2Step {
    using SafeERC20 for LintToken;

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
    mapping(uint => mapping(address => bool)) private _claimed;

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

    function setMaxReviewersCount(uint8 maxReviewersCount_) external onlyOwner {
        _setMaxReviewersCount(maxReviewersCount_);
    }

    function setMaxSubmissionsCount(uint16 maxSubmissionsCount_) external onlyOwner {
        require(maxSubmissionsCount_ > 0 && maxSubmissionsCount_ <= 4000, Errors.InvalidMaxSubmissionsCount());
        maxSubmissionsCount = maxSubmissionsCount_;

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

    function _setMaxReviewersCount(uint8 maxReviewersCount_) private {
        require(
            maxReviewersCount_ >= MIN_REVIEWERS_COUNT && maxReviewersCount_ % 2 == 1,
            Errors.InvalidReviewersCount()
        );

        maxReviewersCount = maxReviewersCount_;

        emit Events.MaxReviewersCountChanged(maxReviewersCount_);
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
            uint burnAmount;
            address winner;
            (winner, bounty.winningSubmissionId, bounty.bestScore, burnAmount) = _computeResult(bountyId, bounty);

            if (winner != address(0)) {
                emit Events.BountyWinner(bountyId, winner, bounty.bestScore);
            } else {
                emit Events.NoBountyWinner(bountyId);
            }

            bounty.state = BountyState.Closed;

            emit Events.BountyStatusUpdate(bountyId, BountyState.Closed);

            if (burnAmount > 0) {
                token.burn(burnAmount);
            }
        }
    }

    function _computeResult(uint bountyId, Bounty storage bounty) private view returns (address, uint, uint8, uint) {
        uint8 winnerTier;
        uint8 majority = bounty.reviewersMaxCount / 2;
        address winner;
        uint winningSubmissionId;
        uint burnAmount;
        uint hunterStakeAmount = bounty.huntersStake;

        for (uint id = 1; id <= bounty.submissionCount; id++) {
            Submission storage submission = _submissions[bountyId][id];
            if (submission.scoreCount > majority && submission.tier > winnerTier) {
                winner = submission.owner;
                winningSubmissionId = id;
                winnerTier = submission.tier;
            }

            if (
                submission.state == SubmissionState.PreRegistered ||
                (submission.tier == 0 && submission.scoreCount > majority)
            ) {
                burnAmount += hunterStakeAmount;
            }
        }

        return (winner, winningSubmissionId, winnerTier, burnAmount);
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
        Bounty storage bounty = _bounties[bountyCount];
        bounty.owner = msg.sender;
        bounty.reviewersRegistrationDeadline = block.timestamp + minDelayForReviewersRegistration;
        bounty.openBountyDeadline = block.timestamp + minDelayForReviewersRegistration + openDelay;
        bounty.reviewDeadline = block.timestamp + minDelayForReviewersRegistration + openDelay + reviewDelay;
        bounty.rewardLadder = rewardLadder;
        bounty.reviewersMaxCount = reviewersMaxCount;
        bounty.reviewersFees = reviewersFees;
        bounty.huntersStake = huntersStake;

        token.safeTransferFrom(msg.sender, address(this), reviewersFees * reviewersMaxCount + rewardLadder[3]);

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

        token.safeTransferFrom(msg.sender, address(this), bounty.huntersStake);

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

    function submissionClaim(
        uint bountyId,
        uint submissionId
    ) external validBountyId(bountyId) validSubmissionId(bountyId, submissionId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed, Errors.BountyNotClosed());

        Submission storage submission = _submissions[bountyId][submissionId];
        require(!submission.claimed, Errors.SubmissionAlreadyClaimed());
        require(submission.owner == msg.sender, Errors.NotSubmissionOwner());
        require(submission.state != SubmissionState.PreRegistered, Errors.SubmissionStakeBurned());
        require(
            submission.tier > 0 || submission.scoreCount <= bounty.reviewersMaxCount / 2,
            Errors.SubmissionStakeBurned()
        );

        submission.claimed = true;

        uint claimedAmount = bounty.huntersStake;
        if (bounty.winningSubmissionId == submissionId) {
            claimedAmount += bounty.rewardLadder[submission.tier - 1];
        }

        token.safeTransfer(msg.sender, claimedAmount);

        emit Events.SubmissionClaimed(msg.sender, bountyId, submissionId, claimedAmount);
    }

    function reviewerBountyClaim(uint bountyId) external validBountyId(bountyId) notClaimed(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed, Errors.BountyNotClosed());
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotBountyReviewer());

        _claimed[bountyId][msg.sender] = true;

        uint claimedAmount = bounty.reviewersFees;
        token.safeTransfer(msg.sender, claimedAmount);

        emit Events.ReviewerBountyClaimed(msg.sender, bountyId, claimedAmount);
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

        if (claimedAmount > 0) {
            token.safeTransfer(msg.sender, claimedAmount);
        }

        emit Events.OwnerBountyClaimed(msg.sender, bountyId, claimedAmount);
    }
}
