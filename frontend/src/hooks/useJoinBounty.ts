import { isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import { useLintApproval } from "./useLintApproval";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/**
 * Taking a reviewer seat locks the bounty's stake in the bounty manager, so it takes up to
 * two transactions: approve the stake (skipped when the allowance already covers it), then
 * reviewerJoinBounty, whose receipt must show this account joining this bounty.
 */
export function useJoinBounty(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const approval = useLintApproval(read);
  const joining = useTx<{ bountyId: bigint }>(read);

  async function join(bounty: { id: bigint; reviewerStake: bigint }, onJoined?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    if (!(await approval.ensure(bounty.reviewerStake))) return;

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
    /** The approval transaction (step 1, when needed). */
    approval: approval.state,
    /** The reviewerJoinBounty transaction (step 2). */
    state: joining.state,
    join,
    reset: () => {
      approval.reset();
      joining.reset();
    },
  };
}
