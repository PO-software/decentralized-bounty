import { useQuery } from "@tanstack/react-query";

import { fetchPull, type PullCheck } from "../lib/github";
import { parsePullUrl, type PullRef } from "../lib/pullUrl";

export type PullResult = {
  /** Undefined when `url` isn't a GitHub pull request URL. */
  ref?: PullRef;
  /** What GitHub said; undefined until it answers. */
  check?: PullCheck;
  isChecking: boolean;
  /** Asks GitHub again, e.g. after the hunter pushed a new commit or fixed the description. */
  recheck: () => void;
};

/**
 * A GitHub pull request, checked once per session unless asked again (no token: 60 requests
 * per hour per IP, so never retried).
 */
export function usePull(url?: string): PullResult {
  const ref = url === undefined ? undefined : parsePullUrl(url);
  const query = useQuery({
    queryKey: ["github-pull", ref?.url],
    queryFn: () => fetchPull(ref!),
    enabled: ref !== undefined,
    staleTime: Infinity,
    retry: false,
  });
  return { ref, check: query.data, isChecking: query.isFetching, recheck: () => void query.refetch() };
}
