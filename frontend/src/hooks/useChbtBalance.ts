import type { Address } from "viem";
import { useReadContract } from "wagmi";

import { chbTokenAbi } from "../contracts";
import type { ReadChain } from "./useReadChain";

/** CHBT balance of any address on the read chain; undefined while unknown. */
export function useChbtBalance(read: ReadChain, owner?: Address): bigint | undefined {
  const { data } = useReadContract({
    address: read.deployment?.chbToken,
    abi: chbTokenAbi,
    functionName: "balanceOf",
    args: owner ? [owner] : undefined,
    chainId: read.chainId,
    query: { enabled: read.deployment !== undefined && owner !== undefined },
  });
  return data;
}
