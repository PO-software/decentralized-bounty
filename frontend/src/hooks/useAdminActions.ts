import type { Address } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/** The bounty rules the admin can change, named like their BountyRules field. */
export type RuleKey =
  | "maxReviewers"
  | "maxSubmissions"
  | "registrationDelay"
  | "openDelay"
  | "reviewDelay"
  | "minFee"
  | "hunterStake"
  | "creationFee";

/** Admin writes: the reviewer whitelist and bounty rules (bounty manager), and the shop's ETH and sales. */
export function useAdminActions(
  read: ReadChain,
  on: { onReviewersChanged: () => void; onWithdrawn: () => void; onRuleChanged: (rule: RuleKey) => void },
) {
  const { writeContractAsync } = useWriteContract();
  const reviewer = useTx<{ reviewer: Address; added: boolean }>(read);
  const withdrawal = useTx<{ amount: bigint }>(read);
  const rule = useTx<{ rule: RuleKey; value: bigint }>(read);
  const pause = useTx<{ paused: boolean }>(read);
  const { chainId, deployment } = read;

  async function setReviewer(address: Address, added: boolean): Promise<void> {
    if (!deployment) return;
    await reviewer.run(
      () =>
        writeContractAsync({
          address: deployment.bountyManager,
          abi: bountyManagerAbi,
          functionName: added ? "addReviewerToWhitelist" : "removeReviewerFromWhitelist",
          args: [address],
          chainId,
        }),
      () => ({ reviewer: address, added }),
      on.onReviewersChanged,
    );
  }

  async function withdraw(amount: bigint): Promise<void> {
    if (!deployment) return;
    await withdrawal.run(
      () => writeContractAsync({ address: deployment.shop, abi: shopAbi, functionName: "withdraw", chainId }),
      () => ({ amount }),
      on.onWithdrawn,
    );
  }

  /** Pauses or resumes the shop's sales; the confirmed transaction re-reads paused() with every contract read. */
  async function setSalesPaused(paused: boolean): Promise<void> {
    if (!deployment) return;
    await pause.run(
      () =>
        writeContractAsync({ address: deployment.shop, abi: shopAbi, functionName: paused ? "pause" : "unpause", chainId }),
      () => ({ paused }),
    );
  }

  /** Sends the rule's setter; seats are uint16 (a number for viem), the submission cap, delays and amounts uint256 (bigint). */
  async function setRule(key: RuleKey, value: bigint): Promise<void> {
    if (!deployment) return;
    const call = { address: deployment.bountyManager, abi: bountyManagerAbi, chainId } as const;
    const send = () => {
      switch (key) {
        case "maxReviewers":
          return writeContractAsync({ ...call, functionName: "setMaxReviewersCount", args: [Number(value)] });
        case "maxSubmissions":
          return writeContractAsync({ ...call, functionName: "setMaxSubmissionsCount", args: [value] });
        case "registrationDelay":
          return writeContractAsync({ ...call, functionName: "setMinDelayForReviewersRegistration", args: [value] });
        case "openDelay":
          return writeContractAsync({ ...call, functionName: "setMinDelayForOpenBounty", args: [value] });
        case "reviewDelay":
          return writeContractAsync({ ...call, functionName: "setMinDelayForBountyReview", args: [value] });
        case "minFee":
          return writeContractAsync({ ...call, functionName: "setMinReviewersFees", args: [value] });
        case "hunterStake":
          return writeContractAsync({ ...call, functionName: "setHuntersStake", args: [value] });
        case "creationFee":
          return writeContractAsync({ ...call, functionName: "setBountyFees", args: [value] });
      }
    };
    await rule.run(send, () => ({ rule: key, value }), () => on.onRuleChanged(key));
  }

  return {
    reviewerTx: reviewer.state,
    addReviewer: (address: Address) => setReviewer(address, true),
    removeReviewer: (address: Address) => setReviewer(address, false),
    resetReviewerTx: reviewer.reset,
    withdrawTx: withdrawal.state,
    withdraw,
    resetWithdrawTx: withdrawal.reset,
    ruleTx: rule.state,
    setRule,
    resetRuleTx: rule.reset,
    pauseTx: pause.state,
    setSalesPaused,
    resetPauseTx: pause.reset,
  };
}
