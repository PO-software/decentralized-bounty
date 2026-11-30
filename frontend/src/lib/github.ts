import type { IssueRef } from "./issueUrl";
import type { PullRef } from "./pullUrl";

/** What GitHub says about an issue. */
export type IssueCheck =
  | { status: "open" | "closed"; title: string }
  /** No such issue, a pull request, or a private repository (404 without a token). */
  | { status: "not-found" }
  /** Rate limit (60 unauthenticated requests per hour per IP), outage or no network. */
  | { status: "unreachable" };

/** Looks the issue up with GitHub's public REST API, without a token. */
export async function fetchIssue(ref: IssueRef, fetchFn: typeof fetch = fetch): Promise<IssueCheck> {
  let response: Response;
  try {
    response = await fetchFn(`https://api.github.com/repos/${ref.owner}/${ref.repo}/issues/${ref.number}`, {
      headers: { Accept: "application/vnd.github+json" },
    });
  } catch {
    return { status: "unreachable" };
  }

  if (response.status === 404) return { status: "not-found" };
  if (!response.ok) return { status: "unreachable" };

  const issue = (await response.json()) as { title: string; state: string; pull_request?: unknown };
  // The issues endpoint also serves pull requests.
  if (issue.pull_request !== undefined) return { status: "not-found" };
  return { status: issue.state === "closed" ? "closed" : "open", title: issue.title };
}

/** What GitHub says about a pull request: what the hunter wrote, and the commit to judge. */
export type PullCheck =
  | { status: "found"; title: string; body: string; headSha: string }
  /** No such pull request, or a private repository (404 without a token). */
  | { status: "not-found" }
  /** Rate limit (60 unauthenticated requests per hour per IP), outage or no network. */
  | { status: "unreachable" };

/** Looks the pull request up with GitHub's public REST API, without a token. */
export async function fetchPull(ref: PullRef, fetchFn: typeof fetch = fetch): Promise<PullCheck> {
  let response: Response;
  try {
    response = await fetchFn(`https://api.github.com/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`, {
      headers: { Accept: "application/vnd.github+json" },
    });
  } catch {
    return { status: "unreachable" };
  }

  if (response.status === 404) return { status: "not-found" };
  if (!response.ok) return { status: "unreachable" };

  const pull = (await response.json()) as { title: string; body: string | null; head: { sha: string } };
  return { status: "found", title: pull.title, body: pull.body ?? "", headSha: pull.head.sha.toLowerCase() };
}
