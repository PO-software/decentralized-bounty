import { type Hex, isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import { rememberLockedCommit } from "../lib/lockedCommit";
import { commitment } from "../lib/submissions";
import { useLintApproval } from "./useLintApproval";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/** What a hunter sends in step 2: their pull request and the commit reviewers will judge. */
export type Fix = { prUrl: string; commitSha: Hex };

type Submitted = { bountyId: bigint; submissionId: bigint };

/**
 * A fix goes on-chain in two steps, so nobody can take it:
 * 1. `lock`: approve the hunter stake (skipped when the allowance covers it), then pre-register
 *    a hash of the commit and the wallet, before any code is public. The receipt names the id.
 * 2. `send`: once the pull request is open, reveal the commit and the pull request (one
 *    transaction, no stake). The contract checks the commit against the locked hash.
 */
export function useSubmitFix(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const approval = useLintApproval(read);
  const locking = useTx<Submitted>(read);
  const sending = useTx<Submitted>(read);

  async function lock(bounty: { id: bigint; hunterStake: bigint }, commitSha: Hex, onLocked?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    if (!(await approval.ensure(bounty.hunterStake))) return;

    await locking.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "preRegisterSubmission",
          args: [bounty.id, commitment(commitSha, account)],
          chainId,
        }),
      (receipt) => {
        const mine = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "SubmissionPreRegistered" }).find(
          (log) => log.args.bountyId === bounty.id && isAddressEqual(log.args.hunter, account),
        );
        if (!mine) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. Nothing was locked.");
        rememberLockedCommit({ chainId, bountyManager: deployment.bountyManager, bountyId: bounty.id, account }, commitSha);
        return { bountyId: bounty.id, submissionId: mine.args.submissionId };
      },
      onLocked,
    );
  }

  async function send(bounty: { id: bigint }, submissionId: bigint, fix: Fix, onSent?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;

    await sending.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "submit",
          args: [bounty.id, submissionId, fix.commitSha, fix.prUrl],
          chainId,
        }),
      (receipt) => {
        const opened = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "SubmissionOpened" }).some(
          (log) =>
            log.args.bountyId === bounty.id && log.args.submissionId === submissionId && isAddressEqual(log.args.hunter, account),
        );
        if (!opened) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. Nothing was sent.");
        return { bountyId: bounty.id, submissionId };
      },
      onSent,
    );
  }

  return {
    /** The approval transaction (step 1, when needed). */
    approval: approval.state,
    /** The pre-registration (step 1). */
    lockState: locking.state,
    /** The pull request (step 2). */
    sendState: sending.state,
    lock,
    send,
    reset: () => {
      approval.reset();
      locking.reset();
      sending.reset();
    },
  };
}
