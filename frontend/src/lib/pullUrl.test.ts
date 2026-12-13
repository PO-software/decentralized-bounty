import { describe, expect, it } from "vitest";

import { parseIssueUrl } from "./issueUrl";
import { parsePullUrl, pullLabel, sameRepo } from "./pullUrl";

describe("parsePullUrl", () => {
  it("reads owner, repo and number, and normalizes the address", () => {
    expect(parsePullUrl("https://github.com/PO-software/decentralized-bounty-testing/pull/2")).toEqual({
      owner: "PO-software",
      repo: "decentralized-bounty-testing",
      number: 2,
      url: "https://github.com/PO-software/decentralized-bounty-testing/pull/2",
    });
  });

  it.each([
    "github.com/PO-software/decentralized-bounty-testing/pull/2",
    "https://www.github.com/PO-software/decentralized-bounty-testing/pull/2/",
    "https://github.com/PO-software/decentralized-bounty-testing/pull/2/files",
    "https://github.com/PO-software/decentralized-bounty-testing/pull/2/commits?w=1",
    "  https://github.com/PO-software/decentralized-bounty-testing/pull/2#discussion  ",
  ])("accepts %j", (input) => {
    expect(parsePullUrl(input)?.url).toBe("https://github.com/PO-software/decentralized-bounty-testing/pull/2");
  });

  it.each([
    "https://github.com/PO-software/decentralized-bounty-testing/issues/2",
    "https://github.com/PO-software/decentralized-bounty-testing/pull/0",
    "https://github.com/PO-software/decentralized-bounty-testing",
    "https://gitlab.com/PO-software/decentralized-bounty-testing/pull/2",
    "https://evil.example/github.com/PO-software/decentralized-bounty-testing/pull/2",
    "",
  ])("refuses %j", (input) => {
    expect(parsePullUrl(input)).toBeUndefined();
  });
});

describe("sameRepo", () => {
  it("compares owner and repository without case, as GitHub does", () => {
    const issue = parseIssueUrl("https://github.com/po-software/Decentralized-Bounty-Testing/issues/1")!;

    expect(sameRepo(parsePullUrl("https://github.com/PO-software/decentralized-bounty-testing/pull/2")!, issue)).toBe(true);
    expect(sameRepo(parsePullUrl("https://github.com/PO-software/decentralized-bounty/pull/2")!, issue)).toBe(false);
    expect(sameRepo(parsePullUrl("https://github.com/fork/decentralized-bounty-testing/pull/2")!, issue)).toBe(false);
  });
});

describe("pullLabel", () => {
  it("is owner/repo#number", () => {
    expect(pullLabel(parsePullUrl("https://github.com/PO-software/decentralized-bounty-testing/pull/2")!)).toBe("PO-software/decentralized-bounty-testing#2");
  });
});
