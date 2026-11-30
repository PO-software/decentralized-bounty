import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type KeeperChain, runKeeper, type WriteOutcome } from "./keeper.ts";

type FakeOptions = {
  reviewable?: bigint[];
  finalizable?: bigint[];
  /** Ids that become finalizable once openReview succeeds on them. */
  overdue?: bigint[];
  openReview?: (id: bigint) => WriteOutcome | Error | undefined;
  finalize?: (id: bigint) => WriteOutcome | Error | undefined;
};

/** A chain whose due bounties are two sets; every write is recorded in `calls`. */
function fakeChain(options: FakeOptions = {}) {
  const reviewable = new Set(options.reviewable ?? []);
  const finalizable = new Set(options.finalizable ?? []);
  const calls: string[] = [];
  const lowest = (ids: Set<bigint>) => [...ids].sort((a, b) => (a < b ? -1 : 1))[0] ?? 0n;

  const chain: KeeperChain = {
    nextReviewable: async () => lowest(reviewable),
    nextFinalizable: async () => lowest(finalizable),
    openReview: async (id) => {
      calls.push(`openReview ${id}`);
      const custom = options.openReview?.(id);
      if (custom instanceof Error) throw custom;
      reviewable.delete(id);
      if (custom === "already-handled") return custom;
      if (options.overdue?.includes(id)) finalizable.add(id);
      return "done";
    },
    finalize: async (id) => {
      calls.push(`finalize ${id}`);
      const custom = options.finalize?.(id);
      if (custom instanceof Error) throw custom;
      if (custom === "already-handled") return custom;
      finalizable.delete(id);
      return "done";
    },
  };
  return { chain, calls };
}

function collectLog() {
  const lines: string[] = [];
  return { lines, log: (line: string) => lines.push(line) };
}

describe("runKeeper", () => {
  it("does nothing when no bounty is due", async () => {
    const { chain, calls } = fakeChain();

    const report = await runKeeper(chain, { maxCalls: 20, ...collectLog() });

    assert.deepEqual(report, { opened: [], finalized: [], skipped: [], capped: false });
    assert.deepEqual(calls, []);
  });

  it("opens every reviewable bounty, then finalizes every finalizable one", async () => {
    const { chain, calls } = fakeChain({ reviewable: [2n, 3n], finalizable: [1n] });

    const report = await runKeeper(chain, { maxCalls: 20, ...collectLog() });

    assert.deepEqual(calls, ["openReview 2", "openReview 3", "finalize 1"]);
    assert.deepEqual(report.opened, [2n, 3n]);
    assert.deepEqual(report.finalized, [1n]);
  });

  it("finalizes in the same run a bounty it just opened whose review end has passed too", async () => {
    const { chain } = fakeChain({ reviewable: [4n], overdue: [4n] });

    const report = await runKeeper(chain, { maxCalls: 20, ...collectLog() });

    assert.deepEqual(report.opened, [4n]);
    assert.deepEqual(report.finalized, [4n]);
  });

  it("skips a bounty another closer handled first and re-reads", async () => {
    const finalizable = new Set([1n]);
    const { chain } = fakeChain({ finalizable: [...finalizable] });
    // Another closer finalized bounty 1 between our read and our write.
    const raced: KeeperChain = {
      ...chain,
      nextFinalizable: async () => (finalizable.has(1n) ? 1n : 0n),
      finalize: async () => {
        finalizable.delete(1n);
        return "already-handled";
      },
    };
    const { lines, log } = collectLog();

    const report = await runKeeper(raced, { maxCalls: 20, log });

    assert.deepEqual(report.skipped, [1n]);
    assert.deepEqual(report.finalized, []);
    assert.ok(lines.some((line) => line.includes("bounty 1: already handled")));
  });

  it("stops after maxCalls write attempts and reports it", async () => {
    let finalizeCalls = 0;
    const chain: KeeperChain = {
      nextReviewable: async () => 0n,
      nextFinalizable: async () => 7n,
      openReview: async () => "done",
      finalize: async () => {
        finalizeCalls++;
        return "already-handled";
      },
    };

    const report = await runKeeper(chain, { maxCalls: 3, ...collectLog() });

    assert.equal(finalizeCalls, 3);
    assert.equal(report.capped, true);
  });

  it("fails on any other error", async () => {
    const { chain } = fakeChain({ finalizable: [1n], finalize: () => new Error("rpc down") });

    await assert.rejects(runKeeper(chain, { maxCalls: 20, ...collectLog() }), /rpc down/);
  });
});
