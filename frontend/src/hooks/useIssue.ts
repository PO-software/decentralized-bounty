import { useQuery } from "@tanstack/react-query";

import { fetchIssue, type IssueCheck } from "../lib/github";
import { type IssueRef, parseIssueUrl } from "../lib/issueUrl";

export type IssueResult = {
  /** Undefined when `url` isn't a GitHub issue URL. */
  ref?: IssueRef;
  /** What GitHub said; undefined until it answers. */
  check?: IssueCheck;
  isChecking: boolean;
};

/**
 * A GitHub issue, checked once per session (no token: 60 requests per hour per IP,
 * so never re-fetched and never retried).
 */
export function useIssue(url?: string): IssueResult {
  const ref = url === undefined ? undefined : parseIssueUrl(url);
  const query = useQuery({
    queryKey: ["github-issue", ref?.url],
    queryFn: () => fetchIssue(ref!),
    enabled: ref !== undefined,
    staleTime: Infinity,
    retry: false,
  });
  return { ref, check: query.data, isChecking: query.isLoading };
}
