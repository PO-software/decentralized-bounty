import { useEffect, useState } from "react";
import { useBlock } from "wagmi";

import type { ReadChain } from "./useReadChain";

const REFRESH_MS = 60_000;

const browserSeconds = () => BigInt(Math.floor(Date.now() / 1000));

/**
 * "Now" for bounty phases and deadlines, in unix seconds, refreshed every minute:
 * the later of the browser's clock (an idle local chain's last block can be hours
 * old) and the latest block's timestamp (a local chain fast-forwarded for a demo).
 */
export function useChainNow(read: ReadChain): bigint {
  const [browserNow, setBrowserNow] = useState(browserSeconds);
  useEffect(() => {
    const timer = setInterval(() => setBrowserNow(browserSeconds()), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const { data: block } = useBlock({ chainId: read.chainId, query: { refetchInterval: REFRESH_MS } });
  const blockNow = block?.timestamp ?? 0n;
  return blockNow > browserNow ? blockNow : browserNow;
}
