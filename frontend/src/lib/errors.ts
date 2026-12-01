import {
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";

const GENERIC = "Something went wrong. Please try again.";

/** Plain sentences for the contracts' custom errors the user can run into. */
const contractErrors: Partial<Record<string, string>> = {
  MinimalAmountRequired: "Enter an amount above 0.",
  OwnableUnauthorizedAccount: "Only the admin wallet can do this.",
  NoBalanceToWithdraw: "The shop holds no ETH to withdraw.",
  WithdrawFailed: "The admin wallet couldn't receive the ETH.",
  IssueUrlRequired: "Enter the GitHub issue's address.",
  MalformedRewardLadder: "Each reward tier must be above 0 and above the previous one.",
  InvalidOpenDelay: "The deadline is too close: pick a later date.",
  InvalidBountyReviewDelay: "The review period is below the minimum: make it longer.",
  BountyNotFound: "This bounty doesn't exist.",
  InvalidReviewersCount: "Pick one of the reviewer counts offered: the contract's rules may have just changed.",
  ReviewersFeesTooLow: "The reviewer fee is below the minimum: raise it.",
  NotAuthorizedReviewer: "Only wallets in the reviewer pool can join a bounty.",
  OwnerCannotReview: "You created this bounty: you can't review it.",
  ReviewerAlreadyJoined: "You already joined this bounty.",
  ReviewersRegistrationClosed: "Every seat is taken, or registration is over: this bounty no longer takes reviewers.",
  OwnerCannotSubmit: "You created this bounty: you can't submit a fix to it.",
  ReviewerCannotSubmit: "You review this bounty: you can't submit a fix to it.",
  AlreadySubmitted: "You already have a submission on this bounty, or its pull request was already sent.",
  CommitShaRequired: "The commit to judge is missing: check your pull request again.",
  SubmissionNotOpened:
    "This bounty doesn't take submissions now: it's still waiting for reviewers, its deadline has passed, or it's closed.",
  CommitShaAddressHashRequired: "The commit to lock is missing: paste its hash again.",
  CommitShaMismatch: "This isn't the commit you locked: send the pull request whose latest commit is the locked one.",
  NotSubmissionOwner: "This submission belongs to another wallet.",
  PrUrlRequired: "Enter your pull request's address.",
  SubmissionNotFound: "This submission doesn't exist.",
  SubmissionsLimitReached: "This bounty is full: it already has the most submissions allowed.",
  InvalidMaxSubmissionsCount: "The submission cap must be at least 1.",
  SubmissionNotOpenedForReview: "This submission can't be scored: its pull request wasn't sent, or every seat already scored it.",
  BountyNotClosed: "This bounty isn't closed yet: shares can be claimed once it is.",
  SubmissionAlreadyClaimed: "You already claimed this submission's share.",
  SubmissionStakeBurned: "This stake was burned at closing: there is nothing to claim.",
  BountyAlreadyClaimed: "You already claimed your share of this bounty.",
  NotBountyOwner: "Only the bounty's owner can claim this.",
  NotBountyReviewer: "Only a reviewer seated on this bounty can do this.",
  AlreadyReviewed: "You already scored this submission: a score can't be changed.",
  ReviewNotOpened: "This bounty doesn't take scores now: it's still waiting for reviewers, or its review period is over.",
  NotAValidScore: "Pick a score from 0 to 4.",
  BountyNotFinalizable: "This bounty isn't due for that step, or someone already did it: reload the page.",
  PrivilegedUserNotAllowed: "The admin and the reviewer pool's wallets can't create bounties or submit fixes.",
  AdminCannotReview: "The admin wallet can't be a reviewer.",
  // Raised by the shop (OpenZeppelin Pausable), and by renounceOwnership on both contracts.
  EnforcedPause: "Sales are paused: LINT can't be bought right now.",
  ExpectedPause: "Sales are already open.",
  RenounceOwnershipDisabled: "The admin role can't be given up, only handed over to another wallet.",
  // Raised by the token, inside createBounty, reviewerJoinBounty and preRegisterSubmission.
  ERC20InsufficientBalance: "You don't have enough LINT for this. Buy more in the shop.",
  ERC20InsufficientAllowance: "The bounty manager isn't allowed to take this much LINT yet: try again to approve it first.",
};

/** A mined transaction whose receipt lacks the expected effect (replaced or cancelled); its message is shown as is. */
export class UnexpectedReceiptError extends Error {}

/** Turns a wallet / RPC / contract error into one plain sentence for the user. */
export function describeTxError(error: unknown): string {
  if (error instanceof UnexpectedReceiptError) return error.message;
  if (!(error instanceof BaseError)) return GENERIC;

  const known = error.walk(
    (e) =>
      e instanceof UserRejectedRequestError ||
      e instanceof InsufficientFundsError ||
      e instanceof ContractFunctionRevertedError,
  );

  if (known instanceof UserRejectedRequestError) {
    return "You rejected the transaction in your wallet. Nothing was spent.";
  }
  if (known instanceof InsufficientFundsError) {
    return "Not enough ETH to pay for this transaction and its gas.";
  }
  if (known instanceof ContractFunctionRevertedError) {
    const name = known.data?.errorName;
    const plain = name === undefined ? undefined : contractErrors[name];
    return plain ?? `The contract refused the transaction (${name ?? known.reason ?? "unknown reason"}).`;
  }
  return error.shortMessage || GENERIC;
}
