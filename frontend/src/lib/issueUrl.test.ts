import { describe, expect, it } from "vitest";

import { issueLabel, parseIssueUrl, sameIssue } from "./issueUrl";

describe("parseIssueUrl", () => {
  it("reads the owner, repository and number of a GitHub issue URL, keeping their case", () => {
    expect(parseIssueUrl("https://github.com/PO-software/decentralized-bounty/issues/12")).toEqual({
      owner: "PO-software",
      repo: "decentralized-bounty",
      number: 12,
      url: "https://github.com/PO-software/decentralized-bounty/issues/12",
    });
  });

  it.each([
    "  https://www.github.com/a/b/issues/7/  ",
    "http://github.com/a/b/issues/7",
    "https://github.com/a/b/issues/7?x=1",
    "https://github.com/a/b/issues/7#issuecomment-1",
  ])("normalizes %j to the plain issue URL", (input) => {
    expect(parseIssueUrl(input)?.url).toBe("https://github.com/a/b/issues/7");
  });

  it.each([
    "https://github.com/a/b/pull/7",
    "https://github.com/a/b",
    "https://gitlab.com/a/b/issues/7",
    "https://github.com/a/b/issues/0",
    "https://github.com/a/b/issues/x",
    "",
  ])("refuses %j", (input) => {
    expect(parseIssueUrl(input)).toBeUndefined();
  });
});

describe("issueLabel", () => {
  it("is owner/repo#number", () => {
    expect(issueLabel(parseIssueUrl("https://github.com/a/b/issues/7")!)).toBe("a/b#7");
  });
});

describe("sameIssue", () => {
  const ref = (url: string) => parseIssueUrl(url)!;

  it("matches the same issue whatever the case of the owner and repository", () => {
    expect(sameIssue(ref("https://github.com/Microsoft/TypeScript/issues/202"), ref("github.com/microsoft/typescript/issues/202"))).toBe(true);
  });

  it("tells apart another number, repository or owner", () => {
    const issue = ref("https://github.com/acme/vault/issues/12");
    expect(sameIssue(issue, ref("https://github.com/acme/vault/issues/13"))).toBe(false);
    expect(sameIssue(issue, ref("https://github.com/acme/vaults/issues/12"))).toBe(false);
    expect(sameIssue(issue, ref("https://github.com/acme2/vault/issues/12"))).toBe(false);
  });
});
