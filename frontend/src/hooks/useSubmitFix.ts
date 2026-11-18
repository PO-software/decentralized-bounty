import { type Hex, isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import { useLintApproval } from "./useLintApproval";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/** What a hunter sends: their pull request and the commit reviewers will judge. */
export type Fix = { prUrl: string; commitSha: Hex };

/**
 * Submitting a fix locks the bounty's hunter stake in the bounty manager, so it takes up to
 * two transactions: approve the stake (skipped when the allowance already covers it), then
 * submit, whose receipt must show this account's submission to this bounty.
 */
export function useSubmitFix(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const approval = useLintApproval(read);
  const submission = useTx<{ bountyId: bigint }>(read);

  async function submit(bounty: { id: bigint; hunterStake: bigint }, fix: Fix, onSubmitted?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    if (!(await approval.ensure(bounty.hunterStake))) return;

    await submission.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "submit",
          args: [bounty.id, fix.prUrl, fix.commitSha],
          chainId,
        }),
      (receipt) => {
        const submitted = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "SubmissionCreated" }).some(
          (log) => log.args.bountyId === bounty.id && isAddressEqual(log.args.hunter, account),
        );
        if (!submitted) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. Nothing was submitted.");
        return { bountyId: bounty.id };
      },
      onSubmitted,
    );
  }

  return {
    /** The approval transaction (step 1, when needed). */
    approval: approval.state,
    /** The submit transaction (step 2). */
    state: submission.state,
    submit,
    reset: () => {
      approval.reset();
      submission.reset();
    },
  };
}
