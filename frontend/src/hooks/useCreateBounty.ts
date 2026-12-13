import { isAddressEqual, parseEventLogs } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import { lockedAmount } from "../lib/bountyRules";
import { UnexpectedReceiptError } from "../lib/errors";
import type { Ladder } from "../lib/ladder";
import { useLintApproval } from "./useLintApproval";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";
export type NewBounty = {
  issueUrl: string;
  tiers: Ladder;
  /** Submission period in seconds, counted from the registration end. */
  openDelay: bigint;
  /** Review period in seconds, counted from the submission deadline. */
  reviewDelay: bigint;
  reviewers: number;
  /** Per reviewer, in LINT base units. */
  fee: bigint;
  /** The rule's creation fee, burned by createBounty, in LINT base units: approved with the locked amount. */
  creationFee: bigint;
};

/**
 * Creating a bounty locks LINT in the bounty manager and burns the creation fee, so it takes up
 * to two transactions: approve both (skipped when the allowance already covers them), then
 * createBounty, whose receipt's BountyCreated event gives the new bounty's id.
 */
export function useCreateBounty(read: ReadChain) {
  const { writeContractAsync } = useWriteContract();
  const approval = useLintApproval(read);
  const creation = useTx<{ id: bigint }>(read);

  async function create(bounty: NewBounty, onCreated: (id: bigint) => void): Promise<void> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return;
    const amount = lockedAmount(bounty.tiers[3], bounty.reviewers, bounty.fee) + bounty.creationFee;

    if (!(await approval.ensure(amount))) return;

    await creation.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerCallAbi,
          functionName: "createBounty",
          args: [bounty.reviewers, bounty.issueUrl, bounty.openDelay, bounty.reviewDelay, bounty.fee, bounty.tiers],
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

  return {
    /** The approval transaction (step 1, when needed). */
    approval: approval.state,
    /** The createBounty transaction (step 2). */
    state: creation.state,
    create,
    reset: () => {
      approval.reset();
      creation.reset();
    },
  };
}
