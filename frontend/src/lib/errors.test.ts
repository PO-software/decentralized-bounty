import {
  BaseError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";
import { describe, expect, it } from "vitest";

import { describeTxError, UnexpectedReceiptError } from "./errors";

const minimalAmountAbi = [{ type: "error", name: "MinimalAmountRequired", inputs: [] }] as const;

const contractErrorsAbi = [
  { type: "error", name: "OwnableUnauthorizedAccount", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "NoBalanceToWithdraw", inputs: [] },
  { type: "error", name: "WithdrawFailed", inputs: [] },
  { type: "error", name: "SomethingNew", inputs: [] },
  { type: "error", name: "IssueUrlRequired", inputs: [] },
  { type: "error", name: "MalformedRewardLadder", inputs: [] },
  { type: "error", name: "InvalidOpenDelay", inputs: [] },
  { type: "error", name: "InvalidBountyReviewDelay", inputs: [] },
  { type: "error", name: "BountyNotFound", inputs: [] },
  { type: "error", name: "InvalidReviewersCount", inputs: [] },
  { type: "error", name: "ReviewersFeesTooLow", inputs: [] },
  { type: "error", name: "NotAuthorizedReviewer", inputs: [] },
  { type: "error", name: "OwnerCannotReview", inputs: [] },
  { type: "error", name: "ReviewerAlreadyJoined", inputs: [] },
  { type: "error", name: "ReviewersRegistrationClosed", inputs: [] },
  { type: "error", name: "OwnerCannotSubmit", inputs: [] },
  { type: "error", name: "ReviewerCannotSubmit", inputs: [] },
  { type: "error", name: "AlreadySubmitted", inputs: [] },
  { type: "error", name: "CommitShaRequired", inputs: [] },
  { type: "error", name: "SubmissionNotOpened", inputs: [] },
  { type: "error", name: "CommitShaMismatch", inputs: [] },
  { type: "error", name: "NotSubmissionOwner", inputs: [] },
  { type: "error", name: "PrUrlRequired", inputs: [] },
  { type: "error", name: "CommitShaAddressHashRequired", inputs: [] },
  { type: "error", name: "SubmissionNotFound", inputs: [] },
  { type: "error", name: "SubmissionsLimitReached", inputs: [] },
  { type: "error", name: "InvalidMaxSubmissionsCount", inputs: [] },
  { type: "error", name: "SubmissionNotOpenedForReview", inputs: [] },
  { type: "error", name: "BountyNotClosed", inputs: [] },
  { type: "error", name: "SubmissionAlreadyClaimed", inputs: [] },
  { type: "error", name: "SubmissionStakeBurned", inputs: [] },
  { type: "error", name: "BountyAlreadyClaimed", inputs: [] },
  { type: "error", name: "NotBountyOwner", inputs: [] },
  { type: "error", name: "NotBountyReviewer", inputs: [] },
  { type: "error", name: "AlreadyReviewed", inputs: [] },
  { type: "error", name: "ReviewNotOpened", inputs: [] },
  { type: "error", name: "NotAValidScore", inputs: [] },
  { type: "error", name: "BountyNotFinalizable", inputs: [] },
  { type: "error", name: "PrivilegedUserNotAllowed", inputs: [] },
  { type: "error", name: "AdminCannotReview", inputs: [] },
  { type: "error", name: "RenounceOwnershipDisabled", inputs: [] },
  { type: "error", name: "EnforcedPause", inputs: [] },
  { type: "error", name: "ExpectedPause", inputs: [] },
  {
    type: "error",
    name: "ERC20InsufficientBalance",
    inputs: [
      { name: "sender", type: "address" },
      { name: "balance", type: "uint256" },
      { name: "needed", type: "uint256" },
    ],
  },
  {
    type: "error",
    name: "ERC20InsufficientAllowance",
    inputs: [
      { name: "spender", type: "address" },
      { name: "allowance", type: "uint256" },
      { name: "needed", type: "uint256" },
    ],
  },
] as const;

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const ERROR_ARGS: Partial<Record<(typeof contractErrorsAbi)[number]["name"], readonly unknown[]>> = {
  OwnableUnauthorizedAccount: [USER1],
  ERC20InsufficientBalance: [USER1, 100n, 415n],
  ERC20InsufficientAllowance: [USER1, 0n, 415n],
};

/** A wallet/RPC error wrapping a revert with `errorName`, as viem raises it. */
function revertedWith(errorName: (typeof contractErrorsAbi)[number]["name"]) {
  const args = ERROR_ARGS[errorName] ?? [];
  const reverted = new ContractFunctionRevertedError({
    abi: contractErrorsAbi,
    functionName: "withdraw",
    data: encodeErrorResult({ abi: contractErrorsAbi, errorName, args } as Parameters<typeof encodeErrorResult>[0]),
  });
  return new BaseError("Execution reverted", { cause: reverted });
}

describe("describeTxError", () => {
  it("explains a rejection in the wallet", () => {
    expect(describeTxError(new UserRejectedRequestError(new Error("x")))).toBe(
      "You rejected the transaction in your wallet. Nothing was spent.",
    );
  });

  it("explains missing ETH, even when wrapped", () => {
    const wrapped = new BaseError("Transaction failed", { cause: new InsufficientFundsError() });
    expect(describeTxError(wrapped)).toBe("Not enough ETH to pay for this transaction and its gas.");
  });

  it("explains the shop's MinimalAmountRequired revert", () => {
    const reverted = new ContractFunctionRevertedError({
      abi: minimalAmountAbi,
      functionName: "buy",
      data: encodeErrorResult({ abi: minimalAmountAbi, errorName: "MinimalAmountRequired" }),
    });
    expect(describeTxError(new BaseError("Execution reverted", { cause: reverted }))).toBe(
      "Enter an amount above 0.",
    );
  });

  it("explains that only the admin wallet may call an owner-only function", () => {
    expect(describeTxError(revertedWith("OwnableUnauthorizedAccount"))).toBe("Only the admin wallet can do this.");
  });

  it("explains a withdrawal with nothing to withdraw", () => {
    expect(describeTxError(revertedWith("NoBalanceToWithdraw"))).toBe("The shop holds no ETH to withdraw.");
  });

  it("explains a withdrawal the admin wallet couldn't receive", () => {
    expect(describeTxError(revertedWith("WithdrawFailed"))).toBe("The admin wallet couldn't receive the ETH.");
  });

  it("names an unknown contract error, without assuming which contract refused", () => {
    expect(describeTxError(revertedWith("SomethingNew"))).toBe("The contract refused the transaction (SomethingNew).");
  });

  it.each([
    ["IssueUrlRequired", "Enter the GitHub issue's address."],
    ["MalformedRewardLadder", "Each reward tier must be above 0 and above the previous one."],
    ["InvalidOpenDelay", "The deadline is too close: pick a later date."],
    ["InvalidBountyReviewDelay", "The review period is below the minimum: make it longer."],
    ["BountyNotFound", "This bounty doesn't exist."],
    ["InvalidReviewersCount", "Pick one of the reviewer counts offered: the contract's rules may have just changed."],
    ["ReviewersFeesTooLow", "The reviewer fee is below the minimum: raise it."],
    ["NotAuthorizedReviewer", "Only wallets in the reviewer pool can join a bounty."],
    ["OwnerCannotReview", "You created this bounty: you can't review it."],
    ["ReviewerAlreadyJoined", "You already joined this bounty."],
    ["ReviewersRegistrationClosed", "Every seat is taken, or registration is over: this bounty no longer takes reviewers."],
    ["OwnerCannotSubmit", "You created this bounty: you can't submit a fix to it."],
    ["ReviewerCannotSubmit", "You review this bounty: you can't submit a fix to it."],
    ["AlreadySubmitted", "You already have a submission on this bounty, or its pull request was already sent."],
    ["CommitShaRequired", "The commit to judge is missing: check your pull request again."],
    [
      "SubmissionNotOpened",
      "This bounty doesn't take submissions now: it's still waiting for reviewers, its deadline has passed, or it's closed.",
    ],
    ["CommitShaMismatch", "This isn't the commit you locked: send the pull request whose latest commit is the locked one."],
    ["NotSubmissionOwner", "This submission belongs to another wallet."],
    ["PrUrlRequired", "Enter your pull request's address."],
    ["CommitShaAddressHashRequired", "The commit to lock is missing: paste its hash again."],
    ["SubmissionNotFound", "This submission doesn't exist."],
    ["SubmissionsLimitReached", "This bounty is full: it already has the most submissions allowed."],
    ["InvalidMaxSubmissionsCount", "The submission cap must be at least 1."],
    [
      "SubmissionNotOpenedForReview",
      "This submission can't be scored: its pull request wasn't sent, or every seat already scored it.",
    ],
    ["BountyNotClosed", "This bounty isn't closed yet: shares can be claimed once it is."],
    ["SubmissionAlreadyClaimed", "You already claimed this submission's share."],
    ["SubmissionStakeBurned", "This stake was burned at closing: there is nothing to claim."],
    ["BountyAlreadyClaimed", "You already claimed your share of this bounty."],
    ["NotBountyOwner", "Only the bounty's owner can claim this."],
    ["NotBountyReviewer", "Only a reviewer seated on this bounty can do this."],
    ["AlreadyReviewed", "You already scored this submission: a score can't be changed."],
    [
      "ReviewNotOpened",
      "This bounty doesn't take scores now: it's still waiting for reviewers, or its review period is over.",
    ],
    ["NotAValidScore", "Pick a score from 0 to 4."],
    ["BountyNotFinalizable", "This bounty isn't due for that step, or someone already did it: reload the page."],
    ["PrivilegedUserNotAllowed", "The admin and the reviewer pool's wallets can't create bounties or submit fixes."],
    ["AdminCannotReview", "The admin wallet can't be a reviewer."],
  ] as const)("explains the bounty manager's %s revert", (name, sentence) => {
    expect(describeTxError(revertedWith(name))).toBe(sentence);
  });

  it.each([
    ["EnforcedPause", "Sales are paused: LINT can't be bought right now."],
    ["ExpectedPause", "Sales are already open."],
    ["RenounceOwnershipDisabled", "The admin role can't be given up, only handed over to another wallet."],
  ] as const)("explains the shop's %s revert", (name, sentence) => {
    expect(describeTxError(revertedWith(name))).toBe(sentence);
  });

  it.each([
    ["ERC20InsufficientBalance", "You don't have enough LINT for this. Buy more in the shop."],
    [
      "ERC20InsufficientAllowance",
      "The bounty manager isn't allowed to take this much LINT yet: try again to approve it first.",
    ],
  ] as const)("explains the token's %s revert inside createBounty", (name, sentence) => {
    expect(describeTxError(revertedWith(name))).toBe(sentence);
  });

  it("keeps the sentence of a receipt that didn't show the expected effect", () => {
    expect(describeTxError(new UnexpectedReceiptError("The transaction was replaced or cancelled."))).toBe(
      "The transaction was replaced or cancelled.",
    );
  });

  it("falls back to viem's short message", () => {
    expect(describeTxError(new BaseError("The RPC is unreachable."))).toBe("The RPC is unreachable.");
  });

  it("has a generic message for anything else", () => {
    expect(describeTxError("boom")).toBe("Something went wrong. Please try again.");
  });
});
