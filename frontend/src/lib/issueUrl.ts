/** A GitHub issue, from its URL. */
export type IssueRef = {
  owner: string;
  repo: string;
  number: number;
  /** Normalized: `https://github.com/{owner}/{repo}/issues/{number}`. */
  url: string;
};

// Optional scheme and www, then owner / repo / issues / number (≥ 1), then an
// optional trailing slash, query or fragment, which are dropped.
const ISSUE_URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/issues\/([1-9]\d*)\/?(?:[?#].*)?$/;

/** The issue a GitHub issue URL points to, or undefined for anything else (pull requests, repos, other hosts). */
export function parseIssueUrl(input: string): IssueRef | undefined {
  const match = ISSUE_URL.exec(input.trim());
  if (!match) return undefined;
  const [, owner, repo, number] = match;
  return { owner, repo, number: Number(number), url: `https://github.com/${owner}/${repo}/issues/${number}` };
}

/** Whether two references point to the same issue: GitHub ignores the case of owner and repository names. */
export function sameIssue(a: IssueRef, b: IssueRef): boolean {
  return (
    a.number === b.number && a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase()
  );
}

/** "owner/repo#12" */
export function issueLabel(ref: IssueRef): string {
  return `${ref.owner}/${ref.repo}#${ref.number}`;
}
