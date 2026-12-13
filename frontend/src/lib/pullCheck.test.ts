import type { Address } from "viem";
import { describe, expect, it } from "vitest";

import { parseIssueUrl } from "./issueUrl";
import { checkPull, mentionsWallet, parseCommitSha, referencesIssue } from "./pullCheck";
import { parsePullUrl } from "./pullUrl";

const ISSUE = parseIssueUrl("https://github.com/po-software/Decentralized-Bounty-Testing/issues/1")!;
const USER1: Address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

describe("referencesIssue", () => {
  it.each([
    "Fixes #1",
    "fix gas (#1)",
    "Closes PO-software/decentralized-bounty-testing#1",
    "See https://github.com/PO-software/decentralized-bounty-testing/issues/1 for details",
    "#1",
  ])("finds the issue in %j", (text) => {
    expect(referencesIssue(text, ISSUE)).toBe(true);
  });

  it.each([
    "Fixes #10",
    "Fixes #4",
    "Fixes other/repo#1",
    "https://github.com/PO-software/decentralized-bounty-testing/issues/10",
    "commit abc#1",
    "",
  ])("doesn't take %j for the issue", (text) => {
    expect(referencesIssue(text, ISSUE)).toBe(false);
  });
});

describe("mentionsWallet", () => {
  it("finds the wallet whatever its case", () => {
    expect(mentionsWallet(`Wallet: ${USER1.toLowerCase()}`, USER1)).toBe(true);
    expect(mentionsWallet(`wallet ${USER1}.`, USER1)).toBe(true);
  });

  it("doesn't take a longer hex string or another address for it", () => {
    expect(mentionsWallet(`${USER1}00`, USER1)).toBe(false);
    expect(mentionsWallet("0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", USER1)).toBe(false);
    expect(mentionsWallet("", USER1)).toBe(false);
  });
});

describe("checkPull", () => {
  const pull = { title: "Cut gas in buy", body: `Fixes #1\n\nWallet: ${USER1}`, headSha: "ab".repeat(20) };

  it("passes a pull request on the issue's repository that mentions the issue and the wallet", () => {
    const ref = parsePullUrl("https://github.com/PO-software/decentralized-bounty-testing/pull/2")!;

    expect(checkPull(ref, pull, { issue: ISSUE, wallet: USER1 })).toEqual({ repo: true, issue: true, wallet: true });
  });

  it("accepts the issue mentioned in the title only", () => {
    const ref = parsePullUrl("https://github.com/PO-software/decentralized-bounty-testing/pull/2")!;
    const titled = { ...pull, title: "Cut gas in buy (#1)", body: `Wallet: ${USER1}` };

    expect(checkPull(ref, titled, { issue: ISSUE, wallet: USER1 }).issue).toBe(true);
  });

  it("flags each check that fails", () => {
    const ref = parsePullUrl("https://github.com/someone/decentralized-bounty-testing/pull/2")!;

    expect(checkPull(ref, { ...pull, body: "a fix" }, { issue: ISSUE, wallet: USER1 })).toEqual({
      repo: false,
      issue: false,
      wallet: false,
    });
  });
});

describe("parseCommitSha", () => {
  it("reads a full 40-character commit hash as bytes20, lower case", () => {
    expect(parseCommitSha(` ${"AB".repeat(20)} `)).toBe(`0x${"ab".repeat(20)}`);
    expect(parseCommitSha(`0x${"ab".repeat(20)}`)).toBe(`0x${"ab".repeat(20)}`);
  });

  it.each(["ab12cd3", "zz".repeat(20), "0".repeat(40), ""])("refuses %j (short, not hex, or all zeros)", (input) => {
    expect(parseCommitSha(input)).toBeUndefined();
  });
});
