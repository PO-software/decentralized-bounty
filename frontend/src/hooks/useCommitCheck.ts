import { useQuery } from "@tanstack/react-query";
import type { Hex } from "viem";
import { usePublicClient } from "wagmi";

import { checkCommit, type CommitCheck } from "../lib/commitCheck";
import type { ReadChain } from "./useReadChain";

/** The contract's answer, or why there is none yet. */
export type CommitCheckState = CommitCheck | { status: "checking" } | { status: "unreachable"; retry: () => void };

/**
 * Asks the contract, by a simulated `submit` from the connected wallet, whether it would take
 * this pull request with this commit. Undefined until there is something to check. A node that
 * can't be reached gives "unreachable", with a way to ask again (an answer is kept for good).
 */
export function useCommitCheck(
  read: ReadChain,
  p?: { bountyId: bigint; submissionId: bigint; commitSha: Hex; prUrl: string },
): CommitCheckState | undefined {
  const { chainId, deployment, account } = read;
  const client = usePublicClient({ chainId });

  const query = useQuery({
    queryKey: [
      "commit-check",
      chainId,
      deployment?.bountyManager,
      account,
      p?.bountyId.toString(),
      p?.submissionId.toString(),
      p?.commitSha,
      p?.prUrl,
    ],
    queryFn: () => checkCommit(client!, { bountyManager: deployment!.bountyManager, account: account!, ...p! }),
    enabled: p !== undefined && client !== undefined && deployment !== undefined && account !== undefined,
    retry: false,
    staleTime: Infinity,
  });

  if (p === undefined) return undefined;
  if (query.isError) return { status: "unreachable", retry: () => void query.refetch() };
  return query.data ?? { status: "checking" };
}
