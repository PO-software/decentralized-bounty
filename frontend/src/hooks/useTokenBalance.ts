import type { Address } from "viem";
import { useReadContract } from "wagmi";

import { lintTokenAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

/** Token (LINT) balance of any address on the read chain; undefined while unknown. */
export function useTokenBalance(read: ReadChain, owner?: Address): bigint | undefined {
  const { data } = useReadContract({
    address: read.deployment?.lintToken,
    abi: lintTokenAbi,
    functionName: "balanceOf",
    args: owner ? [owner] : undefined,
    chainId: read.chainId,
    query: { enabled: read.deployment !== undefined && owner !== undefined },
  });
  return data;
}
