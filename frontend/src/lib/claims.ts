import { type Address, BaseError, ContractFunctionRevertedError, type Hash, isAddressEqual, type PublicClient } from "viem";

import { bountyManagerCallAbi } from "../contracts";
import type { BountyView } from "./bounties";
import { describeTxError } from "./errors";
import { type EventScan, eventsNamed } from "./events";

/** A wallet's share of a bounty. Roles are exclusive on a bounty, so a wallet has at most one. */
export type Share = { role: "owner" } | { role: "reviewer" } | { role: "hunter"; submissionId: bigint };

// BountyState in the contract.
const CLOSED = 3;
const CANCELLED = 4;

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

/** The wallet's claim of this share, from its claim event in the scan, or undefined when there is none. */
export function pastClaim(
  scan: Pick<EventScan, "bountyManager">,
  p: { account: Address; bountyId: bigint; share: Share },
): PastClaim | undefined {
  const { account, bountyId, share } = p;
  const is = (address: Address) => isAddressEqual(address, account);
  const claims =
    share.role === "hunter"
      ? eventsNamed(scan.bountyManager, "SubmissionClaimed").filter(
          ({ args }) => is(args.hunter) && args.bountyId === bountyId && args.submissionId === share.submissionId,
        )
      : share.role === "reviewer"
        ? eventsNamed(scan.bountyManager, "ReviewerBountyClaimed").filter(({ args }) => is(args.reviewer) && args.bountyId === bountyId)
        : eventsNamed(scan.bountyManager, "OwnerBountyClaimed").filter(({ args }) => is(args.owner) && args.bountyId === bountyId);
  const found = claims.at(-1);
  return found && { amount: found.args.claimedAmount, txHash: found.transactionHash, timestamp: found.timestamp };
}

/** A share as the app shows it: the contract's answer, and the claim when it was already made. */
export type ShareView = { status: ShareStatus; claim?: PastClaim };

/**
 * Every bounty the wallet has a share of, by bounty id, from the three events in the scan that
 * name it: it created the bounty, took a seat, or locked a commit.
 */
export function mySharesOf(scan: Pick<EventScan, "bountyManager">, account: Address): Map<bigint, Share> {
  const shares = new Map<bigint, Share>();
  for (const event of scan.bountyManager) {
    if (event.eventName === "BountyCreated" && isAddressEqual(event.args.owner, account)) {
      shares.set(event.args.id, { role: "owner" });
    } else if (event.eventName === "ReviewerJoinedBounty" && isAddressEqual(event.args.reviewer, account)) {
      shares.set(event.args.bountyId, { role: "reviewer" });
    } else if (event.eventName === "SubmissionPreRegistered" && isAddressEqual(event.args.hunter, account)) {
      shares.set(event.args.bountyId, { role: "hunter", submissionId: event.args.submissionId });
    }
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
  client: Pick<PublicClient, "simulateContract">,
  p: { scan: Pick<EventScan, "bountyManager">; bountyManager: Address; account: Address; bounties: readonly BountyView[] },
): Promise<ClaimRow[]> {
  const mine = mySharesOf(p.scan, p.account);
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
