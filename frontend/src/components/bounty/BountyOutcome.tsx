import { useBountyReviewers } from "../../hooks/useBountyReviewers";
import { useCloseBounty } from "../../hooks/useCloseBounty";
import type { ReadChain } from "../../hooks/useReadChain";
import { useShare } from "../../hooks/useShare";
import { useSubmissions } from "../../hooks/useSubmissions";
import type { BountyView } from "../../lib/bounties";
import type { BountyPhase } from "../../lib/bountyPhase";
import { type Share, shareAmount, shareOf, winnerReward } from "../../lib/claims";
import { type ClosingStep, closingStep } from "../../lib/closing";
import { txUrl } from "../../lib/explorer";
import { formatDate, formatToken, shortAddress } from "../../lib/format";
import { Info } from "../ui/Info";
import { Section } from "../ui/Section";
import { TxStatus } from "../ui/TxStatus";
import { ClaimButton } from "./ClaimButton";
import styles from "./BountyOutcome.module.css";

// BountyState in the contract.
const REVIEWERS_REGISTRATION = 0;
const CANCELLED = 4;

const lint = (amount: bigint) => `${formatToken(amount)} LINT`;

/**
 * The top of a bounty's page once it is due or done, one box each: the next step anyone can take
 * (end the submissions, close it), then, once it is closed or cancelled, its result and the
 * connected wallet's share with its Claim button.
 */
export function BountyOutcome({
  bounty,
  phase,
  read,
  now,
  onChanged,
}: {
  bounty: BountyView;
  phase: BountyPhase;
  read: ReadChain;
  now: bigint;
  /** After a closing step was sent, confirmed or refused: the bounties are read again. */
  onChanged: () => void;
}) {
  const step = closingStep(bounty, now);
  const done = phase === "closed" || phase === "cancelled";

  return (
    <>
      {step && <NextStep bounty={bounty} step={step} read={read} now={now} onChanged={onChanged} />}
      {done && (
        <>
          <Section title="Result">
            <Result bounty={bounty} read={read} />
            {read.account === undefined && <p className={styles.muted}>Connect your wallet to see your share.</p>}
          </Section>
          <YourShare bounty={bounty} read={read} />
        </>
      )}
    </>
  );
}

function NextStep({
  bounty,
  step,
  read,
  now,
  onChanged,
}: {
  bounty: BountyView;
  step: ClosingStep;
  read: ReadChain;
  now: bigint;
  onChanged: () => void;
}) {
  const { state, close } = useCloseBounty(read);
  const busy = state.status === "wallet" || state.status === "mining";

  let when: string;
  let why: string;
  if (step === "openReview" && bounty.submissionCount === 0n) {
    // Nothing to review: the contract's openReview cancels the bounty.
    when = `Submissions closed on ${formatDate(bounty.deadline)} with no submission: closing cancels it.`;
    why = "The owner then gets everything back, the reviewers' fees included. KeeperHub does it automatically too.";
  } else if (step === "openReview") {
    when = `Submissions closed on ${formatDate(bounty.deadline)}.`;
    // Nobody ended the submissions before the review end: the review is over too.
    why =
      now >= bounty.reviewEnd
        ? `The review period ended too, on ${formatDate(bounty.reviewEnd)}: end the submissions, then close the bounty. KeeperHub does both automatically too.`
        : "Ending the submissions starts the review: reviewers finish scoring. KeeperHub does it automatically too.";
  } else if (bounty.state === REVIEWERS_REGISTRATION) {
    when = `Registration ended on ${formatDate(bounty.registrationEnd)} with free seats: closing cancels it.`;
    why = "The owner then gets everything back. KeeperHub does it automatically too.";
  } else {
    when = `The review ended on ${formatDate(bounty.reviewEnd)}.`;
    why = "Closing makes the result final and burns the lost stakes. KeeperHub does it automatically too.";
  }

  return (
    <Section title="Next step">
      <p className={styles.line}>
        {when}
        <Info label="About this step">{why}</Info>
      </p>
      {read.account !== undefined &&
        (read.isWrongNetwork ? (
          <button type="button" className={styles.button} onClick={read.switchToDefault}>
            switch to {read.defaultChainName}
          </button>
        ) : (
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={async () => {
              await close(bounty.id, step);
              // Confirmed or refused, read the bounties again: someone may have done it already.
              onChanged();
            }}
          >
            {step === "openReview" && bounty.submissionCount > 0n ? "End submissions" : "Close this bounty"}
          </button>
        ))}
      <TxStatus
        state={state}
        chainId={read.chainId}
        success={({ state: next }) =>
          next === CANCELLED ? "The bounty is cancelled." : next === 3 ? "The bounty is closed." : "Submissions are over: the review is on."
        }
      />
    </Section>
  );
}

function Result({ bounty, read }: { bounty: BountyView; read: ReadChain }) {
  const { submissions } = useSubmissions(read, bounty.id);

  if (bounty.state === CANCELLED) {
    return (
      <p className={styles.line}>
        {bounty.reviewersJoined < bounty.reviewerSeats
          ? "Cancelled: its seats were never all taken. The owner gets everything back."
          : "Cancelled: nobody submitted before the deadline. The owner gets everything back, the reviewers' fees included."}
      </p>
    );
  }
  if (bounty.winningSubmissionId === 0n) {
    return (
      <p className={styles.line}>
        No winner: the owner gets the whole max reward back.
        <Info label="Why no winner">No pull request had more than half of the seats score it 1 or more.</Info>
      </p>
    );
  }
  const winner = submissions?.find((submission) => submission.id === bounty.winningSubmissionId);
  return (
    <p className={styles.line}>
      {`#${bounty.winningSubmissionId} by ${winner ? shortAddress(winner.hunter) : "…"} won tier ${bounty.bestScore} · ${lint(winnerReward(bounty))}`}
    </p>
  );
}

const roleLabel = (share: Share) => (share.role === "hunter" ? `hunter, submission #${share.submissionId}` : share.role);

function YourShare({ bounty, read }: { bounty: BountyView; read: ReadChain }) {
  const { account } = read;
  const seated = useBountyReviewers(read, bounty.id);
  const { submissions } = useSubmissions(read, bounty.id);
  const share =
    account !== undefined && seated.reviewers !== undefined && submissions !== undefined
      ? shareOf({ account, owner: bounty.owner, reviewers: seated.reviewers, submissions })
      : undefined;
  const { view, isError, refetch } = useShare(read, bounty, share);

  // Without a wallet, the result's box asks to connect one.
  if (account === undefined || share === undefined) return null;

  let body;
  if (isError) {
    body = (
      <>
        <p role="alert" className={styles.error}>
          Couldn't check your share. Try again later.
        </p>
        <button type="button" className={styles.secondary} onClick={refetch}>
          check again
        </button>
      </>
    );
  } else if (view === undefined) {
    body = <p className={styles.line}>checking your share…</p>;
  } else {
    body = <ShareBody bounty={bounty} read={read} share={share} view={view} opened={sentPullRequest(share, submissions)} />;
  }

  return <Section title={`Your share · ${roleLabel(share)}`}>{body}</Section>;
}

/** Whether the hunter's submission had its pull request sent (only hunters have one). */
function sentPullRequest(share: Share, submissions: readonly { id: bigint; opened?: unknown }[] | undefined): boolean {
  if (share.role !== "hunter") return false;
  return submissions?.find((submission) => submission.id === share.submissionId)?.opened !== undefined;
}

function ShareBody({
  bounty,
  read,
  share,
  view,
  opened,
}: {
  bounty: BountyView;
  read: ReadChain;
  share: Share;
  view: NonNullable<ReturnType<typeof useShare>["view"]>;
  opened: boolean;
}) {
  const amount = shareAmount(bounty, share);
  const { status } = view;

  if (status.status === "claimed") {
    const claim = view.claim;
    if (!claim) return <p className={styles.done}>✓ you claimed your share</p>;
    const link = txUrl(read.chainId, claim.txHash);
    return (
      <p className={styles.done}>
        ✓ you claimed {lint(claim.amount)} on {formatDate(claim.timestamp)} ·{" "}
        {link ? (
          <a href={link} target="_blank" rel="noreferrer">
            Etherscan ↗
          </a>
        ) : (
          <span className={styles.hash}>tx {claim.txHash}</span>
        )}
      </p>
    );
  }
  if (status.status === "burned") {
    const reason = opened
      ? "more than half of the seats scored your pull request 0."
      : "you didn't send your pull request before the deadline.";
    return <p className={styles.line}>{`Your ${lint(bounty.hunterStake)} stake was burned: ${reason}`}</p>;
  }
  if (status.status === "no-fee") {
    const why = bounty.reviewersJoined < bounty.reviewerSeats ? "cancelled before it opened" : "cancelled, nobody submitted";
    return <p className={styles.line}>{why}: no fee</p>;
  }
  if (status.status === "refused") {
    return (
      <p role="alert" className={styles.error}>
        {status.message}
      </p>
    );
  }

  // Claimable.
  if (amount === 0n) return <p className={styles.line}>nothing comes back: the top tier was won</p>;
  return (
    <>
      <p className={styles.line}>
        <span className={styles.amount}>{shareLine(bounty, share, amount)}</span>
      </p>
      <ClaimButton read={read} bountyId={bounty.id} share={share} label={`Claim ${lint(amount)}`} />
    </>
  );
}

/** How the share adds up, in the words of the spec. */
function shareLine(bounty: BountyView, share: Share, amount: bigint): string {
  if (share.role === "reviewer") return `the full fee: ${lint(amount)}`;
  if (share.role === "owner") {
    return bounty.state === CANCELLED ? `everything comes back: ${lint(amount)}` : `back from the max reward: ${lint(amount)}`;
  }
  const reward = amount - bounty.hunterStake;
  return reward > 0n
    ? `reward ${lint(reward)} + stake back ${lint(bounty.hunterStake)} = ${lint(amount)}`
    : `stake back: ${lint(amount)}`;
}
