import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  getAbiItem,
  type Hash,
  isAddressEqual,
  type PublicClient,
} from "viem";

import { bountyManagerAbi, bountyManagerCallAbi } from "../contracts";
import type { BountyView } from "./bounties";
import { describeTxError } from "./errors";
import { blockRanges, LOG_CHUNK_SIZE } from "./purchases";

/** A wallet's share of a bounty. Roles are exclusive on a bounty, so a wallet has at most one. */
export type Share = { role: "owner" } | { role: "reviewer" } | { role: "hunter"; submissionId: bigint };

// BountyState in the contract.
const CLOSED = 3;
const CANCELLED = 4;

const CREATED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "BountyCreated" });
const JOINED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "ReviewerJoinedBounty" });
const PRE_REGISTERED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionPreRegistered" });
const SUBMISSION_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "SubmissionClaimed" });
const REVIEWER_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "ReviewerBountyClaimed" });
const OWNER_CLAIMED_EVENT = getAbiItem({ abi: bountyManagerAbi, name: "OwnerBountyClaimed" });

/** The wallet's role on a bounty: its owner, a seated reviewer, or the hunter of one submission. */
export function shareOf(p: {
  account: Address;
  owner: Address;
  reviewers: readonly Address[];
  submissions: readonly { id: bigint; hunter: Address }[];
}): Share | undefined {
  const is = (address: Address) => isAddressEqual(address, p.account);
  if (is(p.owner)) return { role: "owner" };
  if (p.reviewers.some(is)) return { role: "reviewer" };
  const mine = p.submissions.find((submission) => is(submission.hunter));
  return mine ? { role: "hunter", submissionId: mine.id } : undefined;
}

/** The reward of the winning tier, 0 when nobody won. */
export function winnerReward(b: Pick<BountyView, "rewardLadder" | "bestScore">): bigint {
  return b.bestScore > 0 ? (b.rewardLadder[b.bestScore - 1] ?? 0n) : 0n;
}

/**
 * How much a share is worth, from the bounty alone (ARCHITECTURE §4.7). It says nothing about
 * whether it can still be claimed: only the contract's dry run does (`checkShare`).
 */
export function shareAmount(b: BountyView, share: Share): bigint {
  if (share.role === "hunter") {
    return b.hunterStake + (share.submissionId === b.winningSubmissionId ? winnerReward(b) : 0n);
  }
  if (share.role === "reviewer") return b.reviewerFee;
  if (b.state === CANCELLED) return b.rewardLadder[3] + b.reviewerFee * BigInt(b.reviewerSeats);
  return b.rewardLadder[3] - winnerReward(b);
}

/** The claim a share is collected with. */
export function claimCall(bountyId: bigint, share: Share) {
  if (share.role === "hunter") return { functionName: "submissionClaim", args: [bountyId, share.submissionId] } as const;
  if (share.role === "reviewer") return { functionName: "reviewerBountyClaim", args: [bountyId] } as const;
  return { functionName: "ownerBountyClaim", args: [bountyId] } as const;
}

export type ShareStatus =
  | { status: "claimable" }
  | { status: "claimed" }
  | { status: "burned" }
  | { status: "no-fee" }
  | { status: "refused"; message: string };

/**
 * Whether the contract would pay this share now, asked with a dry run of its claim from the
 * wallet: the rules (burned stakes, double claims) live only in the contract. Only the contract's
 * refusal is an answer: when the node can't be asked, this throws, so the question can be asked again.
 */
export async function checkShare(
  client: Pick<PublicClient, "simulateContract">,
  p: { bountyManager: Address; account: Address; bountyId: bigint; share: Share },
): Promise<ShareStatus> {
  try {
    const call = claimCall(p.bountyId, p.share);
    await client.simulateContract({
      address: p.bountyManager,
      abi: bountyManagerCallAbi,
      functionName: call.functionName,
      args: call.args,
      account: p.account,
    } as Parameters<typeof client.simulateContract>[0]);
    return { status: "claimable" };
  } catch (error) {
    const reverted = error instanceof BaseError ? error.walk((e) => e instanceof ContractFunctionRevertedError) : undefined;
    if (!(reverted instanceof ContractFunctionRevertedError)) throw error;
    const name = reverted.data?.errorName;
    if (name === "SubmissionAlreadyClaimed" || name === "BountyAlreadyClaimed") return { status: "claimed" };
    if (name === "SubmissionStakeBurned") return { status: "burned" };
    // A cancelled bounty pays its seats nothing: the owner gets every fee back.
    if (name === "BountyNotClosed" && p.share.role === "reviewer") return { status: "no-fee" };
    return { status: "refused", message: describeTxError(error) };
  }
}

/** A claim already made: what it paid, its transaction and its block's time. */
export type PastClaim = { amount: bigint; txHash: Hash; timestamp: bigint };

type ClaimLog = { args: { claimedAmount: bigint }; transactionHash: Hash; blockNumber: bigint };
type ClaimClient = Pick<PublicClient, "getBlockNumber" | "getLogs" | "getBlock">;

/** The share's claim event in one block range, filtered by the claimer's indexed wallet. */
function claimLogs(
  client: ClaimClient,
  p: { bountyManager: Address; account: Address; bountyId: bigint; share: Share },
  range: { fromBlock: bigint; toBlock: bigint },
): Promise<ClaimLog[]> {
  const base = { address: p.bountyManager, strict: true, ...range } as const;
  const { account, bountyId, share } = p;
  if (share.role === "hunter") {
    return client.getLogs({
      ...base,
      event: SUBMISSION_CLAIMED_EVENT,
      args: { hunter: account, bountyId, submissionId: share.submissionId },
    });
  }
  if (share.role === "reviewer") {
    return client.getLogs({ ...base, event: REVIEWER_CLAIMED_EVENT, args: { reviewer: account, bountyId } });
  }
  return client.getLogs({ ...base, event: OWNER_CLAIMED_EVENT, args: { owner: account, bountyId } });
}

/** The wallet's claim of this share, from its claim event, or undefined when there is none. */
export async function fetchClaim(
  client: ClaimClient,
  p: { bountyManager: Address; account: Address; bountyId: bigint; share: Share; fromBlock: bigint; chunkSize?: bigint },
): Promise<PastClaim | undefined> {
  // viem caches the block number for a few seconds: a claim just confirmed would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  let found: ClaimLog | undefined;
  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const logs = await claimLogs(client, p, range);
    found = logs.at(-1) ?? found;
  }
  if (!found) return undefined;
  const { timestamp } = await client.getBlock({ blockNumber: found.blockNumber });
  return { amount: found.args.claimedAmount, txHash: found.transactionHash, timestamp };
}

/** A share as the app shows it: the contract's answer, and the claim when it was already made. */
export type ShareView = { status: ShareStatus; claim?: PastClaim };

/** The dry run, then the past claim only when the contract says it was already claimed. */
export async function readShare(
  client: Pick<PublicClient, "simulateContract" | "getBlockNumber" | "getLogs" | "getBlock">,
  p: { bountyManager: Address; account: Address; bountyId: bigint; share: Share; fromBlock: bigint },
): Promise<ShareView> {
  const status = await checkShare(client, p);
  if (status.status !== "claimed") return { status };
  const claim = await fetchClaim(client, p);
  return claim ? { status, claim } : { status };
}

/**
 * Every bounty the wallet has a share of, by bounty id, from the three events that name it
 * (indexed, so the node filters them): it created the bounty, took a seat, or locked a commit.
 */
export async function fetchMyShares(
  client: Pick<PublicClient, "getBlockNumber" | "getLogs">,
  p: { bountyManager: Address; account: Address; fromBlock: bigint; chunkSize?: bigint },
): Promise<Map<bigint, Share>> {
  // viem caches the block number for a few seconds: a role just taken would be missed.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const shares = new Map<bigint, Share>();

  for (const range of blockRanges(p.fromBlock, latest, p.chunkSize ?? LOG_CHUNK_SIZE)) {
    const base = { address: p.bountyManager, strict: true, ...range } as const;
    const [created, joined, locked] = await Promise.all([
      client.getLogs({ ...base, event: CREATED_EVENT, args: { owner: p.account } }),
      client.getLogs({ ...base, event: JOINED_EVENT, args: { reviewer: p.account } }),
      client.getLogs({ ...base, event: PRE_REGISTERED_EVENT, args: { hunter: p.account } }),
    ]);
    for (const { args } of created) shares.set(args.id, { role: "owner" });
    for (const { args } of joined) shares.set(args.bountyId, { role: "reviewer" });
    for (const { args } of locked) shares.set(args.bountyId, { role: "hunter", submissionId: args.submissionId });
  }
  return shares;
}

/** A share the wallet can claim now, on the profile. */
export type ClaimRow = { bounty: BountyView; share: Share; amount: bigint };

/**
 * The shares the wallet can claim now, in the order of `bounties`: its bounties that are closed
 * or cancelled, each asked with a dry run, kept when the contract would pay more than 0.
 */
export async function claimableShares(
  client: Pick<PublicClient, "getBlockNumber" | "getLogs" | "simulateContract">,
  p: { bountyManager: Address; account: Address; fromBlock: bigint; bounties: readonly BountyView[]; chunkSize?: bigint },
): Promise<ClaimRow[]> {
  const mine = await fetchMyShares(client, p);
  const candidates = p.bounties.flatMap((bounty) => {
    const share = mine.get(bounty.id);
    return share && (bounty.state === CLOSED || bounty.state === CANCELLED) ? [{ bounty, share }] : [];
  });
  const statuses = await Promise.all(
    candidates.map(({ bounty, share }) =>
      checkShare(client, { bountyManager: p.bountyManager, account: p.account, bountyId: bounty.id, share }),
    ),
  );
  return candidates.flatMap(({ bounty, share }, i) => {
    const amount = shareAmount(bounty, share);
    return statuses[i]?.status === "claimable" && amount > 0n ? [{ bounty, share, amount }] : [];
  });
}
