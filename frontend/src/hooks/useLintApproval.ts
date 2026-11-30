import { useConfig, useWriteContract } from "wagmi";
import { getPublicClient } from "wagmi/actions";

import { lintTokenAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";
import { useTx } from "./useTx";

/**
 * Lets the bounty manager take LINT from the account: the first step of creating or
 * joining a bounty. Reads the allowance and approves exactly the amount only when it falls
 * short, so a wallet that already approved enough signs one transaction, not two.
 */
export function useLintApproval(read: ReadChain) {
  const config = useConfig();
  const { writeContractAsync } = useWriteContract();
  const tx = useTx<{ amount: bigint }>(read);

  /** Resolves to true once the allowance covers `amount`; false when the approval didn't go through. */
  async function ensure(amount: bigint): Promise<boolean> {
    const { deployment, account, chainId } = read;
    if (!deployment || !account) return false;
    if ((await allowance()) >= amount) return true;

    const approved = await tx.run(
      () =>
        writeContractAsync({
          address: deployment.lintToken,
          abi: lintTokenAbi,
          functionName: "approve",
          args: [deployment.bountyManager, amount],
          chainId,
        }),
      () => ({ amount }),
    );
    return approved !== undefined;

    /** What the bounty manager may already take from the account; 0 when it can't be read (then approve). */
    async function allowance(): Promise<bigint> {
      try {
        const client = getPublicClient(config, { chainId });
        if (!client) return 0n;
        return await client.readContract({
          address: deployment!.lintToken,
          abi: lintTokenAbi,
          functionName: "allowance",
          args: [account!, deployment!.bountyManager],
        });
      } catch {
        return 0n;
      }
    }
  }

  return { state: tx.state, ensure, reset: tx.reset };
}
