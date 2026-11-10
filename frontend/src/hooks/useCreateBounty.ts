import { isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi } from "../contracts";
import { UnexpectedReceiptError } from "../lib/errors";
import type { Ladder } from "../lib/ladder";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

export type NewBounty = { issueUrl: string; tiers: Ladder; delay: bigint };

/** createBounty, then the new bounty's id read from the receipt's BountyCreated event. */
export function useCreateBounty(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const tx = useTx<{ id: bigint }>(read);

  async function create(bounty: NewBounty, onCreated: (id: bigint) => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    await tx.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerAbi,
          functionName: "createBounty",
          args: [bounty.issueUrl, bounty.tiers, bounty.delay],
          chainId,
        }),
      (receipt) => {
        const event = parseEventLogs({ abi: bountyManagerAbi, logs: receipt.logs, eventName: "BountyCreated" }).find(
          (log) => isAddressEqual(log.args.owner, account),
        );
        if (!event) throw new UnexpectedReceiptError("The transaction was replaced or cancelled. No bounty was created.");
        return { id: event.args.id };
      },
      ({ id }) => onCreated(id),
    );
  }

  return { state: tx.state, create, reset: tx.reset };
}
