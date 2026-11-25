import { parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerCallAbi } from "../contracts";
import type { ClosingStep } from "../lib/closing";
import { UnexpectedReceiptError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/**
 * Moves a due bounty to its next step, as anyone may: `openReview` after its deadline, `finalize`
 * after its review end (or its registration end, which cancels it). The receipt must hold the
 * bounty's BountyStatusUpdate; its new state is the result.
 */
export function useCloseBounty(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const closing = useTx<{ state: number }>(read);

  async function close(bountyId: bigint, step: ClosingStep): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;

    await closing.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: step,
          args: [bountyId],
          chainId,
        }),
      (receipt) => {
        const update = parseEventLogs({ abi: bountyManagerCallAbi, logs: receipt.logs, eventName: "BountyStatusUpdate" }).find(
          (log) => log.args.id === bountyId,
        );
        if (!update) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. The bounty didn't move.");
        return { state: update.args.state };
      },
    );
  }

  return {
    /** The openReview or finalize transaction. */
    state: closing.state,
    close,
    reset: closing.reset,
  };
}
