import { type ReactNode, useState } from "react";
import { type Address, isAddressEqual } from "viem";

import { useBountyReviewers } from "../../hooks/useBountyReviewers";
import { usePrivileged } from "../../hooks/usePrivileged";
import { usePull } from "../../hooks/usePull";
import type { ReadChain } from "../../hooks/useReadChain";
import { useScore } from "../../hooks/useScore";
import { useSubmissions } from "../../hooks/useSubmissions";
import { useSubmitFix } from "../../hooks/useSubmitFix";
import type { BountyView } from "../../lib/bounties";
import type { BountyPhase } from "../../lib/bountyPhase";
import { formatToken, shortAddress } from "../../lib/format";
import type { PullCheck } from "../../lib/github";
import { type IssueRef, parseIssueUrl } from "../../lib/issueUrl";
import { checkPull } from "../../lib/pullCheck";
import { parsePullUrl, pullLabel, type PullRef, sameRepo } from "../../lib/pullUrl";
import { copyOf, type SubmissionView } from "../../lib/submissions";
import { TxStatus } from "../ui/TxStatus";
import { ScoreBoard, ScorePicker } from "./Scoring";
import styles from "./Submissions.module.css";
import { LockStep, SendStep } from "./SubmitFix";

// BountyState.Open: every reviewer seat is taken, so hunters can submit.
const OPEN = 1;
const IDLE = { status: "idle" } as const;

/**
 * A bounty's submissions (from its events, each checked against GitHub, with its scores live) and
 * the two steps for a hunter, while the bounty is open on-chain and before its deadline: lock a
 * commit (a wallet that isn't the owner, a reviewer, the admin, in the reviewer pool, or a hunter
 * who already locked one), then send its pull request: that step stays open to a hunter added to
 * the pool after locking, as the contract allows. A seated reviewer scores each sent pull request once, from the moment
 * it is sent until the review end, as the contract allows.
 */
export function Submissions({
  bounty,
  phase,
  read,
  onScored,
}: {
  bounty: BountyView;
  phase: BountyPhase;
  read: ReadChain;
  /** After a confirmed score: the bounty's leader (getBounty) may have changed. */
  onScored: () => void;
}) {
  const { account } = read;
  const issue = parseIssueUrl(bounty.issueUrl);
  const { submissions, isError, refetch } = useSubmissions(read, bounty.id);
  const seated = useBountyReviewers(read, bounty.id);
  const privileged = usePrivileged(read);
  const fix = useSubmitFix(read);
  const scoring = useScore(read);

  const is = (address: Address) => account !== undefined && isAddressEqual(address, account);
  const isOwner = is(bounty.owner);
  const isReviewer = (seated.reviewers ?? []).some(is);
  // The contract takes one submission per wallet.
  const mine = submissions?.find((submission) => is(submission.hunter));
  const takesSubmissions = bounty.state === OPEN && phase === "open" && issue !== undefined && account !== undefined;
  const mayLock =
    takesSubmissions && !isOwner && seated.reviewers !== undefined && !isReviewer && submissions !== undefined && mine === undefined;
  // The contract refuses the admin and the pool's reviewers a submission (PrivilegedUserNotAllowed).
  const canLock = mayLock && !privileged.isLoading && privileged.role === undefined;
  const unsent = mine !== undefined && mine.opened === undefined;
  // review() takes scores while the bounty is open or in review on-chain, until its review end.
  const takesScores = isReviewer && (phase === "open" || phase === "review");
  const scoreBusy = scoring.state.status === "wallet" || scoring.state.status === "mining";
  // The submission whose score was sent last: its row shows the transaction.
  const [target, setTarget] = useState<bigint>();
  // Scores confirmed in this visit, by wallet: their pickers go before the event scan has them
  // (a lagging node can take a while), so a second score can't be sent and revert.
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const scoreKey = (wallet: Address | undefined, submissionId: bigint) => `${wallet ?? ""}:${submissionId}`;

  return (
    <>
      {bounty.state < OPEN ? (
        <p className={styles.muted}>Hunters can submit once every reviewer seat is taken.</p>
      ) : isError ? (
        <p role="alert" className={styles.error}>
          Couldn't load the submissions. Try again later.
        </p>
      ) : submissions === undefined ? (
        <p className={styles.muted}>loading the submissions…</p>
      ) : submissions.length === 0 ? (
        <p className={styles.muted}>No submission yet.</p>
      ) : (
        <ul className={styles.list} aria-label="submissions">
          {submissions.map((submission) => {
            const copy = copyOf(submissions, submission);
            const yours = submission.opened?.scores.find(({ reviewer }) => is(reviewer))?.score;
            const leads = bounty.bestScore > 0 && bounty.winningSubmissionId === submission.id;
            const { opened } = submission;
            const canScore =
              takesScores && opened !== undefined && yours === undefined && !confirmed.includes(scoreKey(account, submission.id));
            const isTarget = target === submission.id;
            return (
              <SubmissionRow
                key={submission.id.toString()}
                submission={submission}
                copy={copy}
                issue={issue}
                isYou={is(submission.hunter)}
                seats={bounty.reviewerSeats}
                lead={leads ? (phase === "closed" ? "winner" : "leading") : undefined}
                reward={leads ? bounty.rewardLadder[bounty.bestScore - 1] : undefined}
                yours={yours}
                picker={
                  canScore &&
                  opened && (
                    <ScorePicker
                      submissionId={submission.id}
                      commitSha={opened.commitSha}
                      ladder={bounty.rewardLadder}
                      copy={copy}
                      busy={scoreBusy}
                      read={read}
                      onSend={(score) => {
                        setTarget(submission.id);
                        void scoring.send(bounty.id, submission.id, score, () => {
                          setConfirmed((keys) => [...keys, scoreKey(account, submission.id)]);
                          onScored();
                        });
                      }}
                    />
                  )
                }
                status={
                  // Kept once done, so the proof stays on screen; rendered with the picker so it is announced.
                  isReviewer &&
                  (canScore || isTarget) && (
                    <TxStatus
                      state={isTarget ? scoring.state : IDLE}
                      chainId={read.chainId}
                      success={({ submissionId, score }) => `Scored #${submissionId}: ${score}.`}
                    />
                  )
                }
              />
            );
          })}
        </ul>
      )}

      {canLock && <LockStep bounty={bounty} read={read} fix={fix} onLocked={refetch} />}
      {mayLock && privileged.role !== undefined && (
        <p className={styles.muted}>
          {privileged.role === "admin"
            ? "The admin wallet can't submit fixes."
            : "Wallets in the reviewer pool can't submit fixes, even on bounties they don't review."}
        </p>
      )}
      {unsent && takesSubmissions && (
        <SendStep bounty={bounty} read={read} issue={issue} submissionId={mine.id} fix={fix} onSent={refetch} />
      )}
      {unsent && phase !== "open" && (
        <p className={styles.muted}>
          Your commit is locked as submission #{mine.id.toString()}, but its pull request wasn't sent before the deadline.
        </p>
      )}

      {/* Kept once done, so the proof stays on screen. */}
      {account !== undefined && !isOwner && !isReviewer && (
        <div>
          <TxStatus
            state={fix.approval}
            chainId={read.chainId}
            success={({ amount }) => `${formatToken(amount)} LINT approved for your stake.`}
          />
          <TxStatus
            state={fix.lockState}
            chainId={read.chainId}
            success={({ submissionId }) => `Commit locked as submission #${submissionId}.`}
          />
          <TxStatus
            state={fix.sendState}
            chainId={read.chainId}
            success={({ submissionId }) => `Pull request sent for submission #${submissionId}.`}
          />
        </div>
      )}
    </>
  );
}

/** The pull request a stored URL points to, only when it is one on the bounty's repository (anything else stays text). */
function pullOnRepo(url: string, issue?: IssueRef): PullRef | undefined {
  const ref = parsePullUrl(url);
  return ref !== undefined && issue !== undefined && sameRepo(ref, issue) ? ref : undefined;
}

type Verdict = { label: "verified" | "unverified" | "not checked" | "checking…"; reason?: string };

/** What the list says about an opened submission once its pull request is checked like step 2 does. */
function verdictOf(hunter: Address, ref: PullRef | undefined, check: PullCheck | undefined, issue?: IssueRef): Verdict {
  if (ref === undefined || issue === undefined) {
    const repo = issue ? `${issue.owner}/${issue.repo}` : "the bounty's repository";
    return { label: "unverified", reason: `not a pull request on ${repo}` };
  }
  if (check === undefined) return { label: "checking…" };
  if (check.status === "unreachable") return { label: "not checked", reason: "GitHub unreachable" };
  if (check.status === "not-found") return { label: "unverified", reason: "pull request not found" };
  const checks = checkPull(ref, check, { issue, wallet: hunter });
  if (!checks.issue) return { label: "unverified", reason: `doesn't reference #${issue.number}` };
  if (!checks.wallet) return { label: "unverified", reason: "hunter's wallet not in the description" };
  return { label: "verified" };
}

function SubmissionRow({
  submission,
  copy,
  issue,
  isYou,
  seats,
  lead,
  reward,
  yours,
  picker,
  status,
}: {
  submission: SubmissionView;
  /** The earliest submission of the same commit, when this one is a later copy. */
  copy?: bigint;
  issue?: IssueRef;
  isYou: boolean;
  /** The bounty's reviewer seats: a tier needs more than half of them. */
  seats: number;
  lead?: "leading" | "winner";
  /** What the leader or winner gets: its tier's reward. */
  reward?: bigint;
  /** The connected reviewer's own score of it. */
  yours?: number;
  /** The connected reviewer's score picker, when they can still score it. */
  picker?: ReactNode;
  /** The connected reviewer's score transaction for this submission. */
  status?: ReactNode;
}) {
  const { opened } = submission;
  const ref = opened ? pullOnRepo(opened.prUrl, issue) : undefined;
  const { check } = usePull(ref?.url);

  // The pull request's own title when GitHub has it: what the fix is, at first sight.
  let title: string;
  if (opened === undefined) title = "pull request not sent yet";
  else if (ref === undefined) title = opened.prUrl;
  else title = check?.status === "found" ? check.title : pullLabel(ref);

  let chip: { label: string; tone: "good" | "warn" | "muted"; reason?: string };
  if (opened === undefined) chip = { label: "locked", tone: "muted" };
  // The earliest pre-registration of a commit is the original: its commit was hidden until then.
  else if (copy !== undefined) chip = { label: `copy of #${copy}`, tone: "warn" };
  else {
    const verdict = verdictOf(submission.hunter, ref, check, issue);
    const tone = verdict.label === "verified" ? "good" : verdict.label === "unverified" ? "warn" : "muted";
    chip = { label: verdict.label, tone, reason: verdict.reason };
  }

  return (
    <li className={styles.row}>
      <div className={styles.head}>
        <div className={styles.what}>
          <p className={styles.titleLine}>
            <span className={styles.id}>#{submission.id.toString()}</span> <span className={styles.title}>{title}</span>
          </p>
          <p className={styles.meta}>
            {"by "}
            <span className={styles.hunter} title={submission.hunter}>
              {shortAddress(submission.hunter)}
            </span>
            {isYou && <span className={styles.you}> (you)</span>}
            {opened && <Links opened={opened} pullRef={ref} issue={issue} />}
          </p>
        </div>
        {/* Its status, then whether it leads: the two things to see first. */}
        <div className={styles.flags}>
          <span className={styles.check}>
            <span className={styles.chip} data-tone={chip.tone}>
              {chip.label}
            </span>
            {chip.reason && <span className={styles.reason}> · {chip.reason}</span>}
          </span>
          {lead && (
            <span className={styles.chip} data-tone={lead}>
              {lead}
              {reward !== undefined && ` · ${formatToken(reward)} LINT`}
            </span>
          )}
        </div>
      </div>
      {opened && <ScoreBoard scores={opened.scores} seats={seats} yours={yours} />}
      {picker}
      {status}
    </li>
  );
}

/** A sent pull request's links: the pull request, then the commit its hunter locked. */
function Links({ opened, pullRef: ref, issue }: { opened: { commitSha: `0x${string}` }; pullRef?: PullRef; issue?: IssueRef }) {
  const sha = opened.commitSha.slice(2);
  return (
    <>
      {/* Anyone can store any string through the contract: link only to a pull request on the bounty's repository. */}
      {ref && (
        <>
          {" · "}
          <a href={ref.url} target="_blank" rel="noreferrer">
            {pullLabel(ref)} ↗
          </a>
        </>
      )}
      {" · commit "}
      {issue ? (
        <a href={`https://github.com/${issue.owner}/${issue.repo}/commit/${sha}`} target="_blank" rel="noreferrer">
          {sha.slice(0, 7)}
        </a>
      ) : (
        sha.slice(0, 7)
      )}
    </>
  );
}
