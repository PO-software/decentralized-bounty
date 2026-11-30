/** What a write did: sent and mined, or not needed because another closer got there first. */
export type WriteOutcome = "done" | "already-handled";

/** The BountyManager calls the keeper needs. Both writes are permissionless. */
export interface KeeperChain {
  nextReviewable(): Promise<bigint>;
  nextFinalizable(): Promise<bigint>;
  openReview(id: bigint): Promise<WriteOutcome>;
  finalize(id: bigint): Promise<WriteOutcome>;
}

export type KeeperReport = { opened: bigint[]; finalized: bigint[]; skipped: bigint[]; capped: boolean };

/**
 * Opens the review of every open bounty past its deadline, then finalizes every bounty past
 * its review end (or unfilled past its registration end). Opening first lets a bounty that is
 * overdue for both be finalized in the same run. `maxCalls` caps the writes of one run.
 */
export async function runKeeper(
  chain: KeeperChain,
  opts: { maxCalls: number; log: (line: string) => void },
): Promise<KeeperReport> {
  const report: KeeperReport = { opened: [], finalized: [], skipped: [], capped: false };
  let calls = 0;

  const phases = [
    { name: "openReview", next: () => chain.nextReviewable(), write: (id: bigint) => chain.openReview(id), done: report.opened },
    { name: "finalize", next: () => chain.nextFinalizable(), write: (id: bigint) => chain.finalize(id), done: report.finalized },
  ];

  for (const phase of phases) {
    for (let id = await phase.next(); id !== 0n; id = await phase.next()) {
      if (calls === opts.maxCalls) {
        report.capped = true;
        return report;
      }
      calls++;
      if ((await phase.write(id)) === "already-handled") {
        report.skipped.push(id);
        opts.log(`bounty ${id}: already handled, re-reading`);
      } else {
        phase.done.push(id);
        opts.log(`${phase.name}(${id}): done`);
      }
    }
  }
  return report;
}
