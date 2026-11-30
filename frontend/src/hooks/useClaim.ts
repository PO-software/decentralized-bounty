import { useQueryClient } from "@tanstack/react-query";
import { type Address, isAddressEqual, parseEventLogs, type TransactionReceipt } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { claimCall, type Share } from "../lib/claims";
import { UnexpectedReceiptError } from "../lib/errors";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/** What the receipt's claim event paid this wallet for this share, or undefined when it holds none. */
function claimedAmount(receipt: TransactionReceipt, account: Address, bountyId: bigint, share: Share): bigint | undefined {
  const { logs } = receipt;
  if (share.role === "hunter") {
    return parseEventLogs({ abi: bountyManagerAbi, logs, eventName: "SubmissionClaimed" }).find(
      ({ args }) =>
        args.bountyId === bountyId && args.submissionId === share.submissionId && isAddressEqual(args.hunter, account),
    )?.args.claimedAmount;
  }
  if (share.role === "reviewer") {
    return parseEventLogs({ abi: bountyManagerAbi, logs, eventName: "ReviewerBountyClaimed" }).find(
      ({ args }) => args.bountyId === bountyId && isAddressEqual(args.reviewer, account),
    )?.args.claimedAmount;
  }
  return parseEventLogs({ abi: bountyManagerAbi, logs, eventName: "OwnerBountyClaimed" }).find(
    ({ args }) => args.bountyId === bountyId && isAddressEqual(args.owner, account),
  )?.args.claimedAmount;
}

/**
 * Claims one share: one transaction, whose receipt must hold this wallet's claim event for this
 * share. Once it is confirmed, every share, the profile's list and the balances are read again,
 * and the answers cached by pages not on screen are dropped.
 */
export function useClaim(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const queryClient = useQueryClient();
  const claiming = useTx<{ amount: bigint }>(read);

  async function claim(bountyId: bigint, share: Share, onClaimed?: () => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    const call = claimCall(bountyId, share);

    await claiming.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: call.functionName,
          args: call.args,
          chainId,
        } as Parameters<typeof writeContractAsync>[0]),
      (receipt) => {
        const amount = claimedAmount(receipt, account, bountyId, share);
        if (amount === undefined) {
          throw new UnexpectedReceiptError("The transaction was replaced or cancelled. Nothing was claimed.");
        }
        return { amount };
      },
      () => {
        // Pages on screen read again; pages not on screen forget their answer, so reopening one
        // never shows the claim it cached before it was made.
        for (const queryKey of [["share"], ["myShares"]]) queryClient.removeQueries({ queryKey, type: "inactive" });
        // The balances and the history are read again by useTx.
        for (const queryKey of [["share"], ["myShares"]]) void queryClient.invalidateQueries({ queryKey });
        onClaimed?.();
      },
    );
  }

  return {
    /** The claim transaction. */
    state: claiming.state,
    claim,
    reset: claiming.reset,
  };
}
