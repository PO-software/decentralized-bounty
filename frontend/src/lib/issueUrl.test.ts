import { describe, expect, it } from "vitest";

import { issueLabel, parseIssueUrl } from "./issueUrl";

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
