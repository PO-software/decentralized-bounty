import type { Address } from "viem";
import { useWriteContract } from "wagmi";

import { bountyManagerAbi, shopAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/** Admin writes: the reviewer whitelist (bounty manager) and the shop's ETH. */
export function useAdminActions(read: ReadChain, on: { onReviewersChanged: () => void; onWithdrawn: () => void }) {
  const { writeContractAsync } = useWriteContract();
  const reviewer = useTx<{ reviewer: Address; added: boolean }>(read);
  const withdrawal = useTx<{ amount: bigint }>(read);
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

  return {
    reviewerTx: reviewer.state,
    addReviewer: (address: Address) => setReviewer(address, true),
    removeReviewer: (address: Address) => setReviewer(address, false),
    resetReviewerTx: reviewer.reset,
    withdrawTx: withdrawal.state,
    withdraw,
    resetWithdrawTx: withdrawal.reset,
  };
}
