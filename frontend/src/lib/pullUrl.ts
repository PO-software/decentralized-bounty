import type { IssueRef } from "./issueUrl";

/** A GitHub pull request, from its URL. Its owner/repo is the base repository: the one it asks to merge into. */
export type PullRef = {
  owner: string;
  repo: string;
  number: number;
  /** Normalized: `https://github.com/{owner}/{repo}/pull/{number}`. */
  url: string;
};

// Optional scheme and www, then owner / repo / pull / number (≥ 1), then an optional tab of the
// pull request page (files, commits…), trailing slash, query or fragment, which are dropped.
const PULL_URL =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/pull\/([1-9]\d*)(?:\/[a-z]*)?\/?(?:[?#].*)?$/;

/** The pull request a GitHub pull request URL points to, or undefined for anything else. */
export function parsePullUrl(input: string): PullRef | undefined {
  const match = PULL_URL.exec(input.trim());
  if (!match) return undefined;
  const [, owner, repo, number] = match;
  return { owner, repo, number: Number(number), url: `https://github.com/${owner}/${repo}/pull/${number}` };
}

/** Whether the pull request asks to merge into the issue's repository (GitHub ignores the case of the names). */
export function sameRepo(pull: PullRef, issue: IssueRef): boolean {
  return pull.owner.toLowerCase() === issue.owner.toLowerCase() && pull.repo.toLowerCase() === issue.repo.toLowerCase();
}

/** "owner/repo#57" */
export function pullLabel(ref: PullRef): string {
  return `${ref.owner}/${ref.repo}#${ref.number}`;
}
