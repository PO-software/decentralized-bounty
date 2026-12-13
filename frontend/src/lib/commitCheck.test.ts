import { type Address, BaseError, ContractFunctionRevertedError, encodeErrorResult, type Hex } from "viem";
import { describe, expect, it, vi } from "vitest";

import { bountyManagerAbi } from "../contracts";
import { checkCommit } from "./commitCheck";

const BOUNTY_MANAGER: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const USER2: Address = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const SHA1: Hex = `0x${"a1".repeat(20)}`;
const PR = "https://github.com/PO-software/decentralized-bounty-testing/pull/2";
const P = { bountyManager: BOUNTY_MANAGER, account: USER2, bountyId: 7n, submissionId: 2n, commitSha: SHA1, prUrl: PR };

/** What a node raises when the simulated call reverts with `errorName`, as viem wraps it. */
function revertedWith(errorName: "CommitShaMismatch" | "SubmissionNotOpened") {
  const reverted = new ContractFunctionRevertedError({
    abi: bountyManagerAbi,
    functionName: "submit",
    data: encodeErrorResult({ abi: bountyManagerAbi, errorName }),
  });
  return new BaseError("Execution reverted", { cause: reverted });
}

describe("checkCommit", () => {
  it("is ok when the contract would accept the pull request, simulated from the hunter's wallet", async () => {
    const client = { simulateContract: vi.fn(async () => ({ result: undefined })) };

    expect(await checkCommit(client as never, P)).toEqual({ status: "ok" });
    expect(client.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: BOUNTY_MANAGER,
        functionName: "submit",
        args: [7n, 2n, SHA1, PR],
        account: USER2,
      }),
    );
  });

  it("says the commit doesn't match when the contract refuses it with CommitShaMismatch", async () => {
    const client = {
      simulateContract: vi.fn(async () => {
        throw revertedWith("CommitShaMismatch");
      }),
    };

    expect(await checkCommit(client as never, P)).toEqual({ status: "mismatch" });
  });

  it("throws when the node can't be asked, so the question can be asked again", async () => {
    const client = {
      simulateContract: vi.fn(async () => {
        throw new Error("HTTP request failed.");
      }),
    };

    await expect(checkCommit(client as never, P)).rejects.toThrow("HTTP request failed.");
  });

  it("passes on any other refusal in plain words", async () => {
    const client = {
      simulateContract: vi.fn(async () => {
        throw revertedWith("SubmissionNotOpened");
      }),
    };

    expect(await checkCommit(client as never, P)).toEqual({
      status: "refused",
      message: "This bounty doesn't take submissions now: it's still waiting for reviewers, its deadline has passed, or it's closed.",
    });
  });
});
