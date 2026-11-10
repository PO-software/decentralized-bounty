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
  { type: "error", name: "DeadlineTooShort", inputs: [] },
  { type: "error", name: "BountyNotFound", inputs: [] },
] as const;

/** A wallet/RPC error wrapping a revert with `errorName`, as viem raises it. */
function revertedWith(errorName: (typeof contractErrorsAbi)[number]["name"]) {
  const args = errorName === "OwnableUnauthorizedAccount" ? ["0x70997970C51812dc3A010C7d01b50e0d17dc79C8"] : [];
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
    ["DeadlineTooShort", "The deadline is too close: pick a later date."],
    ["BountyNotFound", "This bounty doesn't exist."],
  ] as const)("explains the bounty manager's %s revert", (name, sentence) => {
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
