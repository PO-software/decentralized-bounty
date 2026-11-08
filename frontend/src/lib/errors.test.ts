import {
  BaseError,
  ContractFunctionRevertedError,
  encodeErrorResult,
  InsufficientFundsError,
  UserRejectedRequestError,
} from "viem";
import { describe, expect, it } from "vitest";

import { describeTxError } from "./errors";

const minimalAmountAbi = [{ type: "error", name: "MinimalAmountRequired", inputs: [] }] as const;

describe("describeTxError", () => {
  it("explains a rejection in the wallet", () => {
    expect(describeTxError(new UserRejectedRequestError(new Error("x")))).toBe(
      "You rejected the transaction in your wallet. Nothing was spent.",
    );
  });

  it("explains missing ETH, even when wrapped", () => {
    const wrapped = new BaseError("Transaction failed", { cause: new InsufficientFundsError() });
    expect(describeTxError(wrapped)).toBe("Not enough ETH to pay for this purchase and its gas.");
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

  it("falls back to viem's short message", () => {
    expect(describeTxError(new BaseError("The RPC is unreachable."))).toBe("The RPC is unreachable.");
  });

  it("has a generic message for anything else", () => {
    expect(describeTxError("boom")).toBe("Something went wrong. Please try again.");
  });
});
