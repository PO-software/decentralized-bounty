import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  type Hex,
  http,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

import type { KeeperChain, WriteOutcome } from "./keeper.ts";

/** The part of BountyManager's ABI the keeper uses. */
export const bountyManagerAbi = parseAbi([
  "function nextReviewable() view returns (uint256)",
  "function nextFinalizable() view returns (uint256)",
  "function openReview(uint256 bountyId)",
  "function finalize(uint256 bountyId)",
  "error BountyNotFinalizable()",
]);

/**
 * BountyNotFinalizable is what openReview and finalize revert with when the bounty is no
 * longer due, i.e. another closer (KeeperHub, the app's button) handled it first.
 */
export function classifyWriteError(error: unknown): "already-handled" | "other" {
  if (!(error instanceof BaseError)) return "other";
  const reverted = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  return reverted instanceof ContractFunctionRevertedError && reverted.data?.errorName === "BountyNotFinalizable"
    ? "already-handled"
    : "other";
}

export function createKeeperChain(p: { rpcUrl: string; privateKey: Hex; bountyManager: Address }): KeeperChain {
  const transport = http(p.rpcUrl);
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const walletClient = createWalletClient({ chain: sepolia, transport, account: privateKeyToAccount(p.privateKey) });
  const contract = { address: p.bountyManager, abi: bountyManagerAbi } as const;

  async function write(functionName: "openReview" | "finalize", id: bigint): Promise<WriteOutcome> {
    try {
      // Simulating first turns a lost race into a revert before any gas is spent.
      const { request } = await publicClient.simulateContract({
        ...contract,
        functionName,
        args: [id],
        account: walletClient.account,
      });
      const hash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`${functionName}(${id}) reverted in transaction ${hash}`);
      return "done";
    } catch (error) {
      if (classifyWriteError(error) === "already-handled") return "already-handled";
      throw error;
    }
  }

  return {
    nextReviewable: () => publicClient.readContract({ ...contract, functionName: "nextReviewable" }),
    nextFinalizable: () => publicClient.readContract({ ...contract, functionName: "nextFinalizable" }),
    openReview: (id) => write("openReview", id),
    finalize: (id) => write("finalize", id),
  };
}
