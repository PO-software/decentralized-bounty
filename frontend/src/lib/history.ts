import { type Address, type Hash, isAddressEqual, type PublicClient } from "viem";

import type { BountyView } from "./bounties";
import { checkShare } from "./claims";
import type { EventScan } from "./events";
import { purchasesOf } from "./purchases";

/** What a claim paid, in the words the profile shows. */
export type ClaimedWhat = "reward + stake" | "stake back" | "reviewer fee" | "owner refund";

/**
 * One line of a wallet's LINT history. `delta` is what the wallet's LINT balance gained
 * (positive) or lost (negative) in that transaction.
 */
export type HistoryRow = { txHash: Hash; blockNumber: bigint; logIndex: number; timestamp: bigint; delta: bigint } & (
  | { kind: "bought"; eth: bigint }
  | { kind: "created"; bountyId: bigint; creationFee: bigint }
  | { kind: "stake"; bountyId: bigint; submissionId: bigint; burned: boolean }
  | { kind: "claimed"; bountyId: bigint; what: ClaimedWhat }
);

// BountyState in the contract.
const CLOSED = 3;

/**
 * Every purchase, every LINT the wallet spent in the app (bounties it created, stakes it
 * locked) and every claim it made, newest first, from the scan's events that name the wallet.
 * Amounts spent come from the stored bounties, so a row whose bounty isn't in `bounties` yet is
 * left out; a creation also cost the fee burned, which only its BountyCreated event records. A stake is marked burned only when the contract's dry run of its claim says so: the
 * burn rule lives in the contract alone.
 */
export async function fetchHistory(
  client: Pick<PublicClient, "simulateContract">,
  p: { scan: EventScan; bountyManager: Address; account: Address; rate: bigint; bounties: readonly BountyView[] },
): Promise<HistoryRow[]> {
  const is = (address: Address) => isAddressEqual(address, p.account);
  const byId = new Map(p.bounties.map((bounty) => [bounty.id, bounty]));
  const rows: HistoryRow[] = [];
  const claimedStakes = new Set<string>();
  const stakes: { row: HistoryRow & { kind: "stake" }; bounty: BountyView }[] = [];

  for (const event of p.scan.bountyManager) {
    const at = {
      txHash: event.transactionHash,
      blockNumber: event.blockNumber,
      logIndex: event.logIndex,
      timestamp: event.timestamp,
    };
    if (event.eventName === "BountyCreated" && is(event.args.owner)) {
      const bounty = byId.get(event.args.id);
      if (!bounty) continue;
      const locked = bounty.rewardLadder[3] + bounty.reviewerFee * BigInt(bounty.reviewerSeats);
      const creationFee = event.args.bountyFees;
      rows.push({ ...at, kind: "created", bountyId: bounty.id, creationFee, delta: -(locked + creationFee) });
    } else if (event.eventName === "SubmissionPreRegistered" && is(event.args.hunter)) {
      const bounty = byId.get(event.args.bountyId);
      if (!bounty) continue;
      const row = {
        ...at,
        kind: "stake" as const,
        bountyId: bounty.id,
        submissionId: event.args.submissionId,
        delta: -bounty.hunterStake,
        burned: false,
      };
      rows.push(row);
      stakes.push({ row, bounty });
    } else if (event.eventName === "SubmissionClaimed" && is(event.args.hunter)) {
      const bounty = byId.get(event.args.bountyId);
      if (!bounty) continue;
      claimedStakes.add(`${bounty.id}:${event.args.submissionId}`);
      const what = event.args.submissionId === bounty.winningSubmissionId ? "reward + stake" : "stake back";
      rows.push({ ...at, kind: "claimed", bountyId: bounty.id, what, delta: event.args.claimedAmount });
    } else if (event.eventName === "ReviewerBountyClaimed" && is(event.args.reviewer)) {
      if (!byId.has(event.args.bountyId)) continue;
      rows.push({ ...at, kind: "claimed", bountyId: event.args.bountyId, what: "reviewer fee", delta: event.args.claimedAmount });
    } else if (event.eventName === "OwnerBountyClaimed" && is(event.args.owner)) {
      if (!byId.has(event.args.bountyId)) continue;
      rows.push({ ...at, kind: "claimed", bountyId: event.args.bountyId, what: "owner refund", delta: event.args.claimedAmount });
    }
  }

  // Only a stake on a closed bounty that was never claimed can have been burned: ask the contract.
  await Promise.all(
    stakes
      .filter(({ row, bounty }) => bounty.state === CLOSED && !claimedStakes.has(`${row.bountyId}:${row.submissionId}`))
      .map(async ({ row }) => {
        try {
          const share = { role: "hunter" as const, submissionId: row.submissionId };
          const status = await checkShare(client, { bountyManager: p.bountyManager, account: p.account, bountyId: row.bountyId, share });
          row.burned = status.status === "burned";
        } catch {
          // The node couldn't be asked: the row stays, without the note.
        }
      }),
  );

  const history: HistoryRow[] = [
    ...rows,
    ...purchasesOf(p.scan, p.account, p.rate).map(
      (purchase): HistoryRow => ({
        kind: "bought",
        txHash: purchase.txHash,
        blockNumber: purchase.blockNumber,
        logIndex: 0,
        timestamp: purchase.timestamp,
        eth: purchase.eth,
        delta: purchase.tokens,
      }),
    ),
  ];
  return history.sort((a, b) =>
    a.blockNumber !== b.blockNumber ? (a.blockNumber > b.blockNumber ? -1 : 1) : b.logIndex - a.logIndex,
  );
}
