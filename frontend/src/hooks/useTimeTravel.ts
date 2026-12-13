import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BaseError, createTestClient, http } from "viem";
import { hardhat } from "wagmi/chains";

import { LOCAL_RPC_URL } from "../chains";

export type TimeTravelState = { status: "idle" } | { status: "pending" } | { status: "error"; message: string };

/**
 * Demo helper for the local Hardhat chain: mines a block at the given time, so every bounty date
 * before it is past, then re-reads the latest block, which is the app's clock (useChainNow).
 * No wallet is involved: the node takes these test calls from anyone.
 */
export function useTimeTravel() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<TimeTravelState>({ status: "idle" });

  async function jumpTo(timestamp: bigint): Promise<void> {
    setState({ status: "pending" });
    try {
      const node = createTestClient({ chain: hardhat, mode: "hardhat", transport: http(LOCAL_RPC_URL) });
      await node.setNextBlockTimestamp({ timestamp });
      await node.mine({ blocks: 1 });
      await queryClient.invalidateQueries({ queryKey: ["block"] });
      setState({ status: "idle" });
    } catch (error) {
      const reason = error instanceof BaseError ? error.shortMessage : String(error);
      setState({ status: "error", message: `Couldn't move the clock. Is the local node running? (${reason})` });
    }
  }

  return { state, jumpTo };
}
