import { type Address, getAbiItem, type Hash, type PublicClient } from "viem";

import { bountyManagerAbi } from "../contracts";
import type { BountyView } from "./bounties";
import { checkShare } from "./claims";
import { blockRanges, fetchPurchases, LOG_CHUNK_SIZE } from "./purchases";

/** What a claim paid, in the words the profile shows. */
export type ClaimedWhat = "reward + stake" | "stake back" | "reviewer fee" | "owner refund";

/**
 * One line of a wallet's LINT history. `delta` is what the wallet's LINT balance gained
 * (positive) or lost (negative) in that transaction.
 */
export type HistoryRow = { txHash: Hash; blockNumber: bigint; logIndex: number; timestamp: bigint; delta: bigint } & (
  | { kind: "bought"; eth: bigint }
  | { kind: "created"; bountyId: bigint }
  | { kind: "stake"; bountyId: bigint; submissionId: bigint; burned: boolean }
  | { kind: "claimed"; bountyId: bigint; what: ClaimedWhat }
);

type Untimed = HistoryRow extends infer R ? (R extends HistoryRow ? Omit<R, "timestamp"> : never) : never;

// BountyState in the contract.
const CLOSED = 3;

const CREATED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "BountyCreated" });
const PRE_REGISTERED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionPreRegistered" });
const SUBMISSION_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionClaimed" });
const REVIEWER_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "ReviewerBountyClaimed" });
const OWNER_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "OwnerBountyClaimed" });

/**
 * Every purchase, every LINT the wallet spent in the app (bounties it created, stakes it
 * locked) and every claim it made, newest first, from the events naming the wallet (indexed,
 * so the node filters them). Amounts spent come from the stored bounties, so a row whose bounty
 * isn't in `bounties` yet is left out. A stake is marked burned only when the contract's dry run
 * of its claim says so: the burn rule lives in the contract alone.
 */
export async function fetchHistory(
  client: Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getLogs" | "getBlock" | "simulateContract">,
  p: {
    shop: Address;
    bountyManager: Address;
    account: Address;
    shopFromBlock: bigint;
    bountyManagerFromBlock: bigint;
    rate: bigint;
    bounties: readonly BountyView[];
    chunkSize?: bigint;
  },
): Promise<HistoryRow[]> {
  const chunkSize = p.chunkSize ?? LOG_CHUNK_SIZE;
  const purchases = await fetchPurchases(client, {
    shop: p.shop,
    buyer: p.account,
    fromBlock: p.shopFromBlock,
    rate: p.rate,
    chunkSize,
  });

  // viem caches the block number for a few seconds: a transaction just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const byId = new Map(p.bounties.map((bounty) => [bounty.id, bounty]));
  const rows: Untimed[] = [];
  const claimedStakes = new Set<string>();
  const stakes: { row: Untimed & { kind: "stake" }; bounty: BountyView }[] = [];

  for (const range of blockRanges(p.bountyManagerFromBlock, latest, chunkSize)) {
    const base = { address: p.bountyManager, strict: true, ...range } as const;
    const [created, locked, hunterClaims, reviewerClaims, ownerClaims] = await Promise.all([
      client.getLogs({ ...base, event: CREATED_EVENT, args: { owner: p.account } }),
      client.getLogs({ ...base, event: PRE_REGISTERED_EVENT, args: { hunter: p.account } }),
      client.getLogs({ ...base, event: SUBMISSION_CLAIMED_EVENT, args: { hunter: p.account } }),
      client.getLogs({ ...base, event: REVIEWER_CLAIMED_EVENT, args: { reviewer: p.account } }),
      client.getLogs({ ...base, event: OWNER_CLAIMED_EVENT, args: { owner: p.account } }),
    ]);
    const at = (log: { transactionHash: Hash; blockNumber: bigint; logIndex: number }) => ({
      txHash: log.transactionHash,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
    });

    for (const log of created) {
      const bounty = byId.get(log.args.id);
      if (!bounty) continue;
      const locked = bounty.rewardLadder[3] + bounty.reviewerFee * BigInt(bounty.reviewerSeats);
      rows.push({ ...at(log), kind: "created", bountyId: bounty.id, delta: -locked });
    }
    for (const log of locked) {
      const bounty = byId.get(log.args.bountyId);
      if (!bounty) continue;
      const row = {
        ...at(log),
        kind: "stake" as const,
        bountyId: bounty.id,
        submissionId: log.args.submissionId,
        delta: -bounty.hunterStake,
        burned: false,
      };
      rows.push(row);
      stakes.push({ row, bounty });
    }
    for (const log of hunterClaims) {
      const bounty = byId.get(log.args.bountyId);
      if (!bounty) continue;
      claimedStakes.add(`${bounty.id}:${log.args.submissionId}`);
      const what = log.args.submissionId === bounty.winningSubmissionId ? "reward + stake" : "stake back";
      rows.push({ ...at(log), kind: "claimed", bountyId: bounty.id, what, delta: log.args.claimedAmount });
    }
    for (const log of reviewerClaims) {
      if (!byId.has(log.args.bountyId)) continue;
      rows.push({ ...at(log), kind: "claimed", bountyId: log.args.bountyId, what: "reviewer fee", delta: log.args.claimedAmount });
    }
    for (const log of ownerClaims) {
      if (!byId.has(log.args.bountyId)) continue;
      rows.push({ ...at(log), kind: "claimed", bountyId: log.args.bountyId, what: "owner refund", delta: log.args.claimedAmount });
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

  const blocks = [...new Set(rows.map((row) => row.blockNumber))];
  const timestamps = new Map(
    await Promise.all(
      blocks.map(async (blockNumber) => [blockNumber, (await client.getBlock({ blockNumber })).timestamp] as const),
    ),
  );

  const history: HistoryRow[] = [
    ...rows.map((row) => ({ ...row, timestamp: timestamps.get(row.blockNumber) ?? 0n }) as HistoryRow),
    ...purchases.map(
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
