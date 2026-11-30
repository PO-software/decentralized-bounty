import { isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/**
 * Taking a reviewer seat locks no LINT (reviewers are vetted by the admin), so it is one
 * transaction: reviewerJoinBounty, whose receipt must show this account joining this bounty.
 */
export function useJoinBounty(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const joining = useTx<{ bountyId: bigint }>(read);

  async function join(bounty: { id: bigint }, onJoined?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;

    await joining.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "reviewerJoinBounty",
          args: [bounty.id],
          chainId,
        }),
      (receipt) => {
        const joined = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "ReviewerJoinedBounty" }).some(
          (log) => log.args.bountyId === bounty.id && isAddressEqual(log.args.reviewer, account),
        );
        if (!joined) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. You didn't join the bounty.");
        return { bountyId: bounty.id };
      },
      onJoined,
    );
  }

  return {
    /** The reviewerJoinBounty transaction. */
    state: joining.state,
    join,
    reset: joining.reset,
  };
}
