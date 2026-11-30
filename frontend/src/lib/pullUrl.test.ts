import { describe, expect, it } from "vitest";

import { parseIssueUrl } from "./issueUrl";
import { parsePullUrl, pullLabel, sameRepo } from "./pullUrl";

describe("parsePullUrl", () => {
  it("reads owner, repo and number, and normalizes the address", () => {
    expect(parsePullUrl("https://github.com/acme/vault/pull/57")).toEqual({
      owner: "acme",
      repo: "vault",
      number: 57,
      url: "https://github.com/acme/vault/pull/57",
    });
  });

  it.each([
    "github.com/acme/vault/pull/57",
    "https://www.github.com/acme/vault/pull/57/",
    "https://github.com/acme/vault/pull/57/files",
    "https://github.com/acme/vault/pull/57/commits?w=1",
    "  https://github.com/acme/vault/pull/57#discussion  ",
  ])("accepts %j", (input) => {
    expect(parsePullUrl(input)?.url).toBe("https://github.com/acme/vault/pull/57");
  });

  it.each([
    "https://github.com/acme/vault/issues/57",
    "https://github.com/acme/vault/pull/0",
    "https://github.com/acme/vault",
    "https://gitlab.com/acme/vault/pull/57",
    "https://evil.example/github.com/acme/vault/pull/57",
    "",
  ])("refuses %j", (input) => {
    expect(parsePullUrl(input)).toBeUndefined();
  });
});

describe("sameRepo", () => {
  it("compares owner and repository without case, as GitHub does", () => {
    const issue = parseIssueUrl("https://github.com/Acme/Vault/issues/3")!;

    expect(sameRepo(parsePullUrl("https://github.com/acme/vault/pull/57")!, issue)).toBe(true);
    expect(sameRepo(parsePullUrl("https://github.com/acme/other/pull/57")!, issue)).toBe(false);
    expect(sameRepo(parsePullUrl("https://github.com/fork/vault/pull/57")!, issue)).toBe(false);
  });
});

describe("pullLabel", () => {
  it("is owner/repo#number", () => {
    expect(pullLabel(parsePullUrl("https://github.com/acme/vault/pull/57")!)).toBe("acme/vault#57");
  });
});
