import { type Address, isAddressEqual } from "viem";

import { useBountyReviewers } from "../../hooks/useBountyReviewers";
import { useJoinBounty } from "../../hooks/useJoinBounty";
import type { ReadChain } from "../../hooks/useReadChain";
import { useReviewers } from "../../hooks/useReviewers";
import type { BountyView } from "../../lib/bounties";
import type { BountyPhase } from "../../lib/bountyPhase";
import { formatToken } from "../../lib/format";
import { TxStatus } from "../ui/TxStatus";
import { Info } from "../ui/Info";
import styles from "./ReviewerSeats.module.css";

/**
 * Who sits on the bounty, and the join action for a pool reviewer while reviewers join:
 * not its owner, not seated yet, with a free seat left, until the bounty's registration end
 * (the contract refuses a seat after it). A seat locks no LINT.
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
  const { state, join } = useJoinBounty(read);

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

  const busy = state.status === "wallet" || state.status === "mining";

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
            Take one of the {freeSeats} free seats and earn the {formatToken(bounty.reviewerFee)} LINT fee.
            <Info label="About reviewer seats">Joining locks no LINT: you earn the fee for scoring the submissions.</Info>
          </p>
          {read.isWrongNetwork ? (
            <button type="button" className={styles.button} onClick={read.switchToDefault}>
              switch to {read.defaultChainName}
            </button>
          ) : (
            <button
              type="button"
              className={styles.button}
              disabled={busy}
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
        </div>
      )}

      {/* Kept once seated, so the proof of the join stays on screen. */}
      {inPool && (
        <div>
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
