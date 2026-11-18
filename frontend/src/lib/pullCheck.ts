import type { Address, Hex } from "viem";

import type { IssueRef } from "./issueUrl";
import { type PullRef, sameRepo } from "./pullUrl";

/** The checks on a hunter's pull request (ARCHITECTURE §6.3.4); the contract can't make them. */
export type PullChecks = {
  /** It asks to merge into the bounty's repository. */
  repo: boolean;
  /** Its title or description references the bounty's issue. */
  issue: boolean;
  /** Its description holds the hunter's wallet: the link from the pull request to the wallet. */
  wallet: boolean;
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "#42" (not "#420", not "abc#42"), "owner/repo#42" or the issue's URL, without case. */
export function referencesIssue(text: string, issue: IssueRef): boolean {
  const owner = escape(issue.owner);
  const repo = escape(issue.repo);
  const n = issue.number;
  const patterns = [
    new RegExp(`(?:^|[^\\w/])#${n}(?!\\d)`),
    new RegExp(`(?:^|[^\\w/.-])${owner}/${repo}#${n}(?!\\d)`, "i"),
    new RegExp(`github\\.com/${owner}/${repo}/issues/${n}(?!\\d)`, "i"),
  ];
  return patterns.some((pattern) => pattern.test(text));
}

/** Whether `text` holds `wallet` as a whole address, whatever its case. */
export function mentionsWallet(text: string, wallet: Address): boolean {
  const addresses = text.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) ?? [];
  return addresses.some((address) => address.toLowerCase() === wallet.toLowerCase());
}

export function checkPull(
  ref: PullRef,
  pull: { title: string; body: string },
  p: { issue: IssueRef; wallet: Address },
): PullChecks {
  return {
    repo: sameRepo(ref, p.issue),
    issue: referencesIssue(pull.title, p.issue) || referencesIssue(pull.body, p.issue),
    wallet: mentionsWallet(pull.body, p.wallet),
  };
}

/** A full git commit hash (40 hex characters, optional 0x) as the contract's bytes20; all zeros is no commit. */
export function parseCommitSha(input: string): Hex | undefined {
  const hex = input.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(hex) || /^0+$/.test(hex)) return undefined;
  return `0x${hex}`;
}
