import { isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/**
 * A seated reviewer's score of one submission, 0 to 4: one transaction, review, whose receipt
 * must show this account's score of this submission. The contract takes one score per seat and
 * submission, final.
 */
export function useScore(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const scoring = useTx<{ submissionId: bigint; score: number }>(read);

  async function send(bountyId: bigint, submissionId: bigint, score: number, onScored?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;

    await scoring.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "review",
          args: [bountyId, submissionId, score],
          chainId,
        }),
      (receipt) => {
        const scored = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "SubmissionReviewed" }).some(
          ({ args }) =>
            args.bountyId === bountyId && args.submissionId === submissionId && isAddressEqual(args.reviewer, account),
        );
        if (!scored) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. Your score wasn't recorded.");
        return { submissionId, score };
      },
      onScored,
    );
  }

  return {
    /** The review transaction. */
    state: scoring.state,
    send,
    reset: scoring.reset,
  };
}
