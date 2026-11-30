import { type Address, BaseError, ContractFunctionRevertedError, type Hex, type PublicClient } from "viem";

import { bountyManagerCallAbi } from "../contracts";
import { describeTxError } from "./errors";

/** Whether the contract would take this pull request for this submission, asked before the wallet opens. */
export type CommitCheck = { status: "ok" } | { status: "mismatch" } | { status: "refused"; message: string };

/**
 * Simulates `submit` from the hunter's wallet. The contract holds only a hash of the locked
 * commit (no getter), so it is the one that can tell whether this commit is the locked one.
 * Only the contract's refusal is an answer: when the node can't be asked, this throws, so the
 * question can be asked again.
 */
export async function checkCommit(
  client: Pick<PublicClient, "simulateContract">,
  p: { bountyManager: Address; account: Address; bountyId: bigint; submissionId: bigint; commitSha: Hex; prUrl: string },
): Promise<CommitCheck> {
  try {
    await client.simulateContract({
      address: p.bountyManager,
      abi: bountyManagerCallAbi,
      functionName: "submit",
      args: [p.bountyId, p.submissionId, p.commitSha, p.prUrl],
      account: p.account,
    });
    return { status: "ok" };
  } catch (error) {
    const reverted = error instanceof BaseError ? error.walk((e) => e instanceof ContractFunctionRevertedError) : undefined;
    if (!(reverted instanceof ContractFunctionRevertedError)) throw error;
    if (reverted.data?.errorName === "CommitShaMismatch") return { status: "mismatch" };
    return { status: "refused", message: describeTxError(error) };
  }
}
