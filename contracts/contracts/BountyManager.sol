// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./Bounty.sol";
import "./Submission.sol";
import "./lib/Events.sol";
import "./lib/Errors.sol";
import "./token/LintToken.sol";

/// @title BountyManager
/// @notice Bounties on GitHub issues, paid in LINT. An owner funds a bounty with 4 reward tiers; reviewers
/// from the admin's pool take its seats; hunters lock a commit, then send its pull request; the seated
/// reviewers score each pull request from 0 to 4; after the review end, the best tier wins and everyone
/// claims their share.
/// @dev Payouts are pulled, never pushed: `finalize` records the result and burns the stakes lost, then
/// each participant claims. Creating a bounty also burns a flat fee, `bountyFees`, never refunded. The
/// only token is LINT, an OpenZeppelin ERC20 without callbacks.
contract BountyManager is Ownable2Step {
    /* STORAGE */

    /// @notice The fewest seats a bounty can ask for.
    uint8 public constant MIN_REVIEWERS_COUNT = 3;
    /// @notice The most seats a new bounty can ask for: odd, at least 3.
    uint16 public maxReviewersCount;
    /// @notice The most submissions a bounty takes. It applies at once to every bounty, open ones included.
    uint public maxSubmissionsCount;
    /// @notice How long reviewers can join a new bounty, in seconds: every bounty gets exactly this.
    uint public minDelayForReviewersRegistration;
    /// @notice The shortest submission period a new bounty can have, in seconds.
    uint public minDelayForOpenBounty;
    /// @notice The shortest review period a new bounty can have, in seconds.
    uint public minDelayForBountyReview;
    /// @notice How many bounties were created; their ids go from 1 to this number.
    uint public bountyCount;
    /// @notice The flat fee burned when a bounty is created, in LINT base units: never refunded, even when the
    /// bounty is cancelled. It prices spam, which would otherwise slow the keeper's scans (`nextFinalizable`).
    uint public bountyFees;
    /// @notice The lowest fee per seat a new bounty can offer, in LINT base units.
    uint public minReviewersFees;
    /// @notice The stake hunters lock on new bounties, in LINT base units; each bounty keeps its own.
    uint public huntersStake;
    /// @notice The LINT token every bounty is paid in.
    LintToken public immutable token;

    /// @dev The reviewer pool: wallets allowed to take a seat.
    mapping(address => bool) private _reviewersWhitelist;
    /// @dev Bounties by id.
    mapping(uint => Bounty) private _bounties;
    /// @dev The seated reviewers of each bounty. A seat stays taken when its reviewer leaves the pool.
    mapping(uint => mapping(address => bool)) private _bountyReviewers;
    /// @dev The submissions of each bounty, by id.
    mapping(uint => mapping(uint => Submission)) private _submissions;
    /// @dev The wallets that locked a commit on each bounty: one submission each.
    mapping(uint => mapping(address => bool)) private _bountyHunters;
    /// @dev Per bounty, the stakes to burn at closing: commits locked but not sent, and submissions more
    /// than half of the seats scored 0. Reset by `_finalize` when it burns them.
    mapping(uint => uint) private _burnedStakesCount;
    /// @dev Per bounty, the reviewers and the owner who already claimed (the owner can't hold a seat).
    mapping(uint => mapping(address => bool)) private _claimed;

    /* CONSTRUCTOR */

    /// @notice Deploys the bounty manager with its admin and its first bounty rules.
    /// @param owner_ The admin: manages the reviewer pool and the rules. Not the deployer, which only pays the gas.
    /// @param maxReviewersCount_ The most seats a bounty can ask for: odd, at least 3.
    /// @param maxSubmissionsCount_ The most submissions a bounty takes: at least 1.
    /// @param minDelayForReviewersRegistration_ How long reviewers can join a new bounty, in seconds.
    /// @param minDelayForOpenBounty_ The shortest submission period, in seconds.
    /// @param minDelayForBountyReview_ The shortest review period, in seconds.
    /// @param bountyFees_ The fee burned when a bounty is created, in LINT base units; 0 for none.
    /// @param minReviewersFees_ The lowest fee per seat, in LINT base units.
    /// @param huntersStake_ The stake hunters lock, in LINT base units.
    /// @param token_ The LINT token, created by the shop.
    constructor(
        address owner_,
        uint16 maxReviewersCount_,
        uint maxSubmissionsCount_,
        uint minDelayForReviewersRegistration_,
        uint minDelayForOpenBounty_,
        uint minDelayForBountyReview_,
        uint bountyFees_,
        uint minReviewersFees_,
        uint huntersStake_,
        LintToken token_
    ) Ownable(owner_) {
        _setMaxReviewersCount(maxReviewersCount_);
        _setMaxSubmissionsCount(maxSubmissionsCount_);
        minDelayForReviewersRegistration = minDelayForReviewersRegistration_;
        minDelayForOpenBounty = minDelayForOpenBounty_;
        minDelayForBountyReview = minDelayForBountyReview_;
        bountyFees = bountyFees_;
        minReviewersFees = minReviewersFees_;
        huntersStake = huntersStake_;
        token = token_;
    }

    /* MODIFIERS */

    /// @dev Refuses the admin and the pool's reviewers (`PrivilegedUserNotAllowed`), checked when they act:
    /// someone added to the pool later still sends their pull request and claims.
    modifier notPrivilegedUser() {
        require(msg.sender != owner() && !_reviewersWhitelist[msg.sender], Errors.PrivilegedUserNotAllowed());
        _;
    }

    /// @dev Only a reviewer in the pool (`NotAuthorizedReviewer`).
    modifier onlyReviewer() {
        require(_reviewersWhitelist[msg.sender], Errors.NotAuthorizedReviewer());
        _;
    }

    /// @dev The bounty must exist (`BountyNotFound`).
    modifier validBountyId(uint bountyId) {
        require(bountyId > 0 && bountyId <= bountyCount, Errors.BountyNotFound());
        _;
    }

    /// @dev The bounty must be open and before its deadline (`SubmissionNotOpened`).
    modifier submissionsOpened(Bounty storage bounty) {
        require(bounty.state == BountyState.Open, Errors.SubmissionNotOpened());
        require(block.timestamp <= bounty.openBountyDeadline, Errors.SubmissionNotOpened());
        _;
    }

    /// @dev The submission must exist on the bounty (`SubmissionNotFound`).
    modifier validSubmissionId(uint bountyId, uint submissionId) {
        require(submissionId > 0 && submissionId <= _bounties[bountyId].submissionCount, Errors.SubmissionNotFound());
        _;
    }

    /// @dev The sender must not have claimed on this bounty yet (`BountyAlreadyClaimed`).
    modifier notClaimed(uint bountyId) {
        require(!_claimed[bountyId][msg.sender], Errors.BountyAlreadyClaimed());
        _;
    }

    /* GETTERS */

    /// @notice A bounty's full record.
    /// @param bountyId The bounty's id, from 1 to `bountyCount`.
    /// @return The bounty.
    function getBounty(uint bountyId) external view validBountyId(bountyId) returns (Bounty memory) {
        return _bounties[bountyId];
    }

    /// @notice The lowest id of a bounty due for `openReview`: open, with its deadline passed.
    /// @dev For the keeper. Walks every bounty, so call it off-chain only.
    /// @return The bounty's id, or 0 when none is due.
    function nextReviewable() external view returns (uint) {
        uint count = bountyCount;
        for (uint id = 1; id <= count; id++) {
            if (_isReviewable(_bounties[id])) {
                return id;
            }
        }

        return 0;
    }

    /// @notice The lowest id of a bounty due for `finalize`: its registration over with seats still free,
    /// or its review end passed.
    /// @dev For the keeper. Walks every bounty, so call it off-chain only.
    /// @return The bounty's id, or 0 when none is due.
    function nextFinalizable() external view returns (uint) {
        uint count = bountyCount;
        for (uint id = 1; id <= count; id++) {
            if (_isFinalizable(_bounties[id])) {
                return id;
            }
        }

        return 0;
    }

    /* SETTERS */

    /// @notice Changes the most seats a new bounty can ask for. Admin only.
    /// @param maxReviewersCount_ The new maximum: odd, at least 3.
    function setMaxReviewersCount(uint16 maxReviewersCount_) external onlyOwner {
        _setMaxReviewersCount(maxReviewersCount_);

        emit Events.MaxReviewersCountChanged(maxReviewersCount_);
    }

    /// @notice Changes the submission cap, at once for every bounty, open ones included. Admin only.
    /// @param maxSubmissionsCount_ The new cap: at least 1.
    function setMaxSubmissionsCount(uint maxSubmissionsCount_) external onlyOwner {
        _setMaxSubmissionsCount(maxSubmissionsCount_);

        emit Events.MaxSubmissionsCountChanged(maxSubmissionsCount_);
    }

    /// @notice Changes how long reviewers can join a new bounty. Admin only; existing bounties keep their dates.
    /// @param minDelayForReviewersRegistration_ The new length, in seconds.
    function setMinDelayForReviewersRegistration(uint minDelayForReviewersRegistration_) external onlyOwner {
        minDelayForReviewersRegistration = minDelayForReviewersRegistration_;

        emit Events.MinDelayForReviewersRegistrationChanged(minDelayForReviewersRegistration_);
    }

    /// @notice Changes the shortest submission period of new bounties. Admin only.
    /// @param minDelayForOpenBounty_ The new minimum, in seconds.
    function setMinDelayForOpenBounty(uint minDelayForOpenBounty_) external onlyOwner {
        minDelayForOpenBounty = minDelayForOpenBounty_;

        emit Events.MinDelayForOpenBountyChanged(minDelayForOpenBounty_);
    }

    /// @notice Changes the shortest review period of new bounties. Admin only.
    /// @param minDelayForBountyReview_ The new minimum, in seconds.
    function setMinDelayForBountyReview(uint minDelayForBountyReview_) external onlyOwner {
        minDelayForBountyReview = minDelayForBountyReview_;

        emit Events.MinDelayForBountyReviewChanged(minDelayForBountyReview_);
    }

    /// @notice Changes the fee burned when a bounty is created. Admin only; existing bounties are not affected.
    /// @param bountyFees_ The new fee, in LINT base units; 0 for none.
    function setBountyFees(uint bountyFees_) external onlyOwner {
        bountyFees = bountyFees_;

        emit Events.BountyFeesChanged(bountyFees_);
    }

    /// @notice Changes the lowest fee per seat new bounties can offer. Admin only.
    /// @param minReviewersFees_ The new minimum, in LINT base units.
    function setMinReviewersFees(uint minReviewersFees_) external onlyOwner {
        minReviewersFees = minReviewersFees_;

        emit Events.MinReviewersFeesChanged(minReviewersFees_);
    }

    /// @notice Changes the stake hunters lock on new bounties. Admin only; existing bounties keep theirs.
    /// @param huntersStake_ The new stake, in LINT base units.
    function setHuntersStake(uint huntersStake_) external onlyOwner {
        huntersStake = huntersStake_;

        emit Events.HuntersStakeChanged(huntersStake_);
    }

    /* PRIVATE FUNCTIONS */

    /// @dev Reverts with `InvalidReviewersCount` unless the maximum is odd and at least 3.
    function _setMaxReviewersCount(uint16 maxReviewersCount_) private {
        require(
            maxReviewersCount_ >= MIN_REVIEWERS_COUNT && maxReviewersCount_ % 2 == 1,
            Errors.InvalidReviewersCount()
        );

        maxReviewersCount = maxReviewersCount_;
    }

    /// @dev Reverts with `InvalidMaxSubmissionsCount` for 0.
    function _setMaxSubmissionsCount(uint maxSubmissionsCount_) private {
        require(maxSubmissionsCount_ > 0, Errors.InvalidMaxSubmissionsCount());

        maxSubmissionsCount = maxSubmissionsCount_;
    }

    /// @dev A submission's tier: the highest tier that more than half of the seats (not of the scores cast)
    /// scored at or above, walking down from 4. Scores only add up, so the tier never goes down.
    /// @param tierScore How many seats gave each score, from 0 to 4.
    /// @param reviewersMaxCount The bounty's seats.
    /// @return The tier, from 1 to 4, or 0 when no tier has a majority yet.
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

    /// @dev Due for `finalize`: its registration over with seats still free (it will be cancelled), or in
    /// review with its review end passed (it will close).
    function _isFinalizable(Bounty storage bounty) private view returns (bool) {
        if (bounty.state == BountyState.ReviewersRegistration) {
            return block.timestamp > bounty.reviewersRegistrationDeadline;
        }

        if (bounty.state == BountyState.ReviewInProgress) {
            return block.timestamp > bounty.reviewDeadline;
        }

        return false;
    }

    /// @dev Due for `openReview`: open, with its deadline passed.
    function _isReviewable(Bounty storage bounty) private view returns (bool) {
        if (bounty.state == BountyState.Open) {
            return block.timestamp > bounty.openBountyDeadline;
        }

        return false;
    }

    /// @dev Moves an open bounty past its deadline to review. Shares `_isReviewable` with `nextReviewable`,
    /// so the keeper never sends a call that reverts.
    function _openReview(uint bountyId) private {
        Bounty storage bounty = _bounties[bountyId];
        require(_isReviewable(bounty), Errors.BountyNotFinalizable());

        bounty.state = bounty.submissionCount > 0 ? BountyState.ReviewInProgress : BountyState.Cancelled;

        emit Events.BountyStatusUpdate(bountyId, bounty.state);
    }

    /// @dev Cancels a bounty whose registration ended with free seats, or closes a bounty past its review end:
    /// emits the winner (or no winner), then burns the stakes lost after clearing their count. Shares
    /// `_isFinalizable` with `nextFinalizable`.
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

    /// @dev A stake is lost when the pull request was never sent, or when more than half of the seats scored 0.
    function _isStakeBurned(Bounty storage bounty, Submission storage submission) private view returns (bool) {
        return
            submission.state == SubmissionState.PreRegistered || submission.tierScore[0] > bounty.reviewersMaxCount / 2;
    }

    /* PUBLIC FUNCTIONS */

    /// @notice Disabled: the reviewer pool and the rules always keep an admin.
    /// @dev Always reverts with `RenounceOwnershipDisabled`. Hand the role over with `transferOwnership`, then
    /// `acceptOwnership`.
    function renounceOwnership() public pure override {
        revert Errors.RenounceOwnershipDisabled();
    }

    /* EXTERNAL FUNCTIONS */

    /// @notice Adds a wallet to the reviewer pool, so it can take seats. Admin only.
    /// @dev Reverts with `AdminCannotReview` for the admin's own wallet. The check runs here only: handing
    /// the admin role to a pool member gives it both roles until it's removed.
    /// @param reviewer The wallet to add.
    function addReviewerToWhitelist(address reviewer) external onlyOwner {
        require(reviewer != owner(), Errors.AdminCannotReview());

        _reviewersWhitelist[reviewer] = true;

        emit Events.ReviewerAdded(reviewer);
    }

    /// @notice Removes a wallet from the reviewer pool. Admin only. It can't take new seats, but keeps the seats
    /// it already holds: it still scores and claims its fee there.
    /// @param reviewer The wallet to remove.
    function removeReviewerFromWhitelist(address reviewer) external onlyOwner {
        _reviewersWhitelist[reviewer] = false;
        emit Events.ReviewerRemoved(reviewer);
    }

    /// @notice Creates a bounty on a GitHub issue and locks its funds: the max reward plus one fee per seat. It
    /// also burns the creation fee, `bountyFees`, which is never refunded.
    /// @dev Not for the admin or the pool's reviewers. Needs a LINT approval of
    /// `reviewersFees × reviewersMaxCount + rewardLadder[3] + bountyFees`. Registration lasts
    /// `minDelayForReviewersRegistration`, then submissions `openDelay`, then the review `reviewDelay`; the
    /// bounty keeps the hunter stake of the moment.
    /// @param reviewersMaxCount The seats: odd, from 3 to `maxReviewersCount`.
    /// @param issueUrl The address of the GitHub issue.
    /// @param openDelay The submission period, in seconds: at least `minDelayForOpenBounty`.
    /// @param reviewDelay The review period, in seconds: at least `minDelayForBountyReview`.
    /// @param reviewersFees The fee each seat earns, in LINT base units: at least `minReviewersFees`.
    /// @param rewardLadder The rewards of tiers 1 to 4, in LINT base units: above 0 and strictly increasing.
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

        uint id = ++bountyCount;
        uint fee = bountyFees;

        Bounty storage bounty = _bounties[id];
        bounty.owner = msg.sender;
        {
            uint registrationEnd = block.timestamp + minDelayForReviewersRegistration;
            bounty.reviewersRegistrationDeadline = registrationEnd;
            bounty.openBountyDeadline = registrationEnd + openDelay;
            bounty.reviewDeadline = registrationEnd + openDelay + reviewDelay;
        }
        bounty.rewardLadder = rewardLadder;
        bounty.reviewersMaxCount = reviewersMaxCount;
        bounty.reviewersFees = reviewersFees;
        bounty.huntersStake = huntersStake;

        emit Events.BountyCreated(msg.sender, id, issueUrl, fee);

        token.transferFrom(msg.sender, address(this), reviewersFees * reviewersMaxCount + rewardLadder[3] + fee);

        if (fee > 0) {
            token.burn(fee);
        }
    }

    /// @notice Takes a seat on a bounty, for a reviewer of the pool, before its registration end. It locks no LINT.
    /// @dev Not for the bounty's owner, and once per bounty. The last seat taken opens the bounty.
    /// @param bountyId The bounty's id.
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

    /// @notice Step 1 of a submission: locks a commit, hidden in a hash, with the hunter's stake. Only the
    /// hunter can send its pull request later, and the earliest lock of a commit is the original.
    /// @dev Open bounty, before its deadline; one submission per wallet; not for the bounty's owner, its
    /// seated reviewers, the admin or the pool's reviewers. Needs a LINT approval of the bounty's
    /// `huntersStake`. The stake counts as lost until `submit`.
    /// @param bountyId The bounty's id.
    /// @param commitShaAddressHash `keccak256(abi.encodePacked(commitSha, hunter))`.
    /// @return The new submission's id.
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

    /// @notice Step 2 of a submission: reveals the locked commit and sends its pull request, before the deadline.
    /// Reviewers can then score it, and the stake comes back at closing unless most seats score it 0.
    /// @dev The commit and the sender must match the locked hash (`CommitShaMismatch`). Still open to a
    /// hunter added to the pool after locking.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id, from `preRegisterSubmission`.
    /// @param commitSha The commit locked: the pull request's latest commit.
    /// @param prUrl The address of the pull request.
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

    /// @notice Scores a sent pull request, for a seated reviewer, until the bounty's review end. A score is final.
    /// @dev Keeps the submission's tier, the bounty's leader (the highest tier, a tie to the earliest
    /// submission) and the stakes to burn up to date, so `finalize` needs no loop.
    /// @param bountyId The bounty's id.
    /// @param submissionId The submission's id.
    /// @param score From 0 (no fix, a copy, or no hunter wallet in the pull request) to 4.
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

    /// @notice Ends the submissions of an open bounty past its deadline: it moves to review. Anyone can call it.
    /// @dev Reverts with `BountyNotFinalizable` when the bounty isn't due.
    /// @param bountyId The bounty's id.
    function openReview(uint bountyId) external validBountyId(bountyId) {
        _openReview(bountyId);
    }

    /// @notice Closes a bounty past its review end, or cancels one whose registration ended with free seats.
    /// Anyone can call it; the keeper does it automatically.
    /// @dev Reverts with `BountyNotFinalizable` when the bounty isn't due.
    /// @param bountyId The bounty's id.
    function finalize(uint bountyId) external validBountyId(bountyId) {
        _finalize(bountyId);
    }

    /// @notice Pays a hunter back their stake, plus the reward of their tier for the winner, once the bounty is
    /// closed.
    /// @dev Once per submission. Reverts with `SubmissionStakeBurned` when the stake was lost.
    /// @param bountyId The bounty's id.
    /// @param submissionId The hunter's submission.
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

    /// @notice Pays a seated reviewer the full fee once the bounty is closed, whether or not they scored.
    /// @dev Once per bounty. A cancelled bounty pays no fee: its owner takes the fees back.
    /// @param bountyId The bounty's id.
    function reviewerBountyClaim(uint bountyId) external validBountyId(bountyId) notClaimed(bountyId) {
        Bounty storage bounty = _bounties[bountyId];
        require(bounty.state == BountyState.Closed, Errors.BountyNotClosed());
        require(_bountyReviewers[bountyId][msg.sender], Errors.NotBountyReviewer());

        _claimed[bountyId][msg.sender] = true;

        uint claimedAmount = bounty.reviewersFees;

        emit Events.ReviewerBountyClaimed(msg.sender, bountyId, claimedAmount);

        token.transfer(msg.sender, claimedAmount);
    }

    /// @notice Pays a bounty's owner what wasn't paid out: the max reward minus the winner's reward once
    /// closed, or the max reward plus every fee once cancelled.
    /// @dev Once per bounty. The amount can be 0 (the winner reached tier 4); the claim is still recorded.
    /// @param bountyId The bounty's id.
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
