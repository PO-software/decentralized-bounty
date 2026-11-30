import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ContractFunctionExecutionError, ContractFunctionRevertedError, encodeErrorResult } from "viem";

import { bountyManagerAbi, classifyWriteError } from "./chain.ts";

describe("classifyWriteError", () => {
  it("treats a BountyNotFinalizable revert as already handled", () => {
    const reverted = new ContractFunctionRevertedError({
      abi: bountyManagerAbi,
      data: encodeErrorResult({ abi: bountyManagerAbi, errorName: "BountyNotFinalizable" }),
      functionName: "finalize",
    });
    const error = new ContractFunctionExecutionError(reverted, {
      abi: bountyManagerAbi,
      functionName: "finalize",
      args: [1n],
    });

    assert.equal(classifyWriteError(error), "already-handled");
  });

  it("treats any other error as other", () => {
    assert.equal(classifyWriteError(new Error("nonce too low")), "other");
  });
});
