import { Link } from "react-router";
import { type Address, isAddressEqual } from "viem";

import { useBountyReviewers } from "../hooks/useBountyReviewers";
import { useJoinBounty } from "../hooks/useJoinBounty";
import type { ReadChain } from "../hooks/useReadChain";
import { useReviewers } from "../hooks/useReviewers";
import { useTokenBalance } from "../hooks/useTokenBalance";
import type { BountyView } from "../lib/bounties";
import type { BountyPhase } from "../lib/bountyPhase";
import { formatToken } from "../lib/format";
import { TxStatus } from "./TxStatus";
import styles from "./ReviewerSeats.module.css";

/**
 * Who sits on the bounty, and the join action for a pool reviewer while reviewers join:
 * not its owner, not seated yet, with a free seat left. Registration ends at the bounty's
 * stored registration end; the contract doesn't check it (KeeperHub will end it on-chain),
 * so the app stops offering seats then.
 */
export function ReviewerSeats({
  bounty,
  phase,
  read,
  onJoined,
}: {
  bounty: BountyView;
  phase: BountyPhase;
  read: ReadChain;
  /** After a confirmed join: the bounty's count (and maybe its state) changed. */
  onJoined: () => void;
}) {
  const { account } = read;
  const pool = useReviewers(read);
  const seated = useBountyReviewers(read, bounty.id);
  const balance = useTokenBalance(read, account);
  const { approval, state, join } = useJoinBounty(read);

  const is = (address: Address) => account !== undefined && isAddressEqual(address, account);
  const inPool = (pool.reviewers ?? []).some(is);
  const isSeated = (seated.reviewers ?? []).some(is);
  const freeSeats = bounty.reviewerSeats - bounty.reviewersJoined;
  const canOffer =
    phase === "reviewers-join" &&
    inPool &&
    !is(bounty.owner) &&
    seated.reviewers !== undefined &&
    !isSeated &&
    freeSeats > 0;

  const stake = bounty.reviewerStake;
  const shortOfLint = balance !== undefined && balance < stake;
  const busy = [approval.status, state.status].some((status) => status === "wallet" || status === "mining");

  return (
    <>
      {seated.isError ? (
        <p role="alert" className={styles.error}>
          Couldn't load the reviewers who joined. Try again later.
        </p>
      ) : seated.reviewers === undefined ? (
        <p className={styles.muted}>loading the reviewers…</p>
      ) : seated.reviewers.length === 0 ? (
        <p className={styles.muted}>No reviewer has joined yet.</p>
      ) : (
        <ul className={styles.list} aria-label="reviewers who joined">
          {seated.reviewers.map((reviewer) => (
            <li key={reviewer} className={styles.address}>
              {reviewer}
              {is(reviewer) && <span className={styles.you}> (you)</span>}
            </li>
          ))}
        </ul>
      )}

      {canOffer && (
        <div className={styles.join}>
          <p className={styles.offer}>
            Lock {formatToken(stake)} LINT as your stake to take one of the {freeSeats} free seats. You earn the{" "}
            {formatToken(bounty.reviewerFee)} LINT fee for scoring the submissions.
          </p>
          {balance !== undefined && <p className={styles.hint}>you have {formatToken(balance)} LINT</p>}
          {shortOfLint && (
            <p className={`${styles.hint} ${styles.errorText}`}>
              You have only {formatToken(balance)} LINT. <Link to="/shop">Buy LINT in the shop</Link>
            </p>
          )}
          {read.isWrongNetwork ? (
            <button type="button" className={styles.button} onClick={read.switchToDefault}>
              switch to {read.defaultChainName}
            </button>
          ) : (
            <button
              type="button"
              className={styles.button}
              disabled={shortOfLint || busy}
              onClick={() =>
                void join(bounty, () => {
                  seated.refetch();
                  onJoined();
                })
              }
            >
              join as reviewer
            </button>
          )}
          <p className={styles.hint}>
            Your wallet asks you to approve the {formatToken(stake)} LINT first (unless you already did), then to join.
          </p>
        </div>
      )}

      {/* Kept once seated, so the proof of the join stays on screen. */}
      {inPool && (
        <div>
          <TxStatus
            state={approval}
            chainId={read.chainId}
            success={({ amount }) => `${formatToken(amount)} LINT approved for your stake.`}
          />
          <TxStatus
            state={state}
            chainId={read.chainId}
            success={({ bountyId }) => `You joined bounty #${bountyId} as a reviewer.`}
          />
        </div>
      )}
    </>
  );
}
