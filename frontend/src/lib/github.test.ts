import { describe, expect, it, vi } from "vitest";

import { fetchIssue } from "./github";
import type { IssueRef } from "./issueUrl";

const REF: IssueRef = { owner: "a", repo: "b", number: 7, url: "https://github.com/a/b/issues/7" };

/** A fetch that answers once with `status` and the JSON `body`. */
const answering = (status: number, body: unknown = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("fetchIssue", () => {
  it("asks GitHub's API for that issue", async () => {
    const fetchFn = answering(200, { title: "T", state: "open" });

    await fetchIssue(REF, fetchFn as unknown as typeof fetch);

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.github.com/repos/a/b/issues/7",
      expect.objectContaining({ headers: expect.objectContaining({ Accept: "application/vnd.github+json" }) }),
    );
  });

  it("returns the title of an open issue", async () => {
    const check = await fetchIssue(REF, answering(200, { title: "T", state: "open" }) as unknown as typeof fetch);

    expect(check).toEqual({ status: "open", title: "T" });
  });

  it("returns the title of a closed issue, marked closed", async () => {
    const check = await fetchIssue(REF, answering(200, { title: "T", state: "closed" }) as unknown as typeof fetch);

    expect(check).toEqual({ status: "closed", title: "T" });
  });

  it("treats a pull request as no issue", async () => {
    const body = { title: "A PR", state: "open", pull_request: { url: "https://api.github.com/repos/a/b/pulls/7" } };

    expect(await fetchIssue(REF, answering(200, body) as unknown as typeof fetch)).toEqual({ status: "not-found" });
  });

  it("treats a 404 (missing issue or private repository) as no issue", async () => {
    expect(await fetchIssue(REF, answering(404) as unknown as typeof fetch)).toEqual({ status: "not-found" });
  });

  it.each([403, 429, 500])("treats HTTP %i (rate limit, outage) as unreachable", async (status) => {
    expect(await fetchIssue(REF, answering(status) as unknown as typeof fetch)).toEqual({ status: "unreachable" });
  });

  it("treats a network error as unreachable", async () => {
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(await fetchIssue(REF, offline as unknown as typeof fetch)).toEqual({ status: "unreachable" });
  });
});
