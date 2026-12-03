import { useId } from "react";

import { formatDate, formatWeekdayDate } from "../../lib/format";
import {
  barShares,
  DAY,
  daysUntilDate,
  formatLength,
  lengthChoices,
  toDateInput,
} from "../../lib/schedule";
import styles from "./BountySchedule.module.css";

/** Each phase keeps at least this share of the bar, so the dates under it never overlap. */
const MIN_SHARE = 0.18;

const percent = (share: number) => `${share * 100}%`;

/**
 * The create page's schedule: the bounty's phases on a bar scaled to the whole span (reviewers
 * join, fixed by the admin → submissions → review), with length buttons and a date picker for
 * each phase the owner chooses. It holds no state: the page keeps the two lengths (whole days,
 * like the dates it shows) and sends them to createBounty as they are.
 */
export function BountySchedule({
  now,
  registrationLength,
  minSubmission,
  minReview,
  submissionLength,
  reviewLength,
  onSubmissionLength,
  onReviewLength,
  disabled = false,
}: {
  now: bigint;
  /** minDelayForReviewersRegistration: fixed by the admin. */
  registrationLength: bigint;
  /** minDelayForOpenBounty. */
  minSubmission: bigint;
  /** minDelayForBountyReview. */
  minReview: bigint;
  /** From the registration end to the deadline. */
  submissionLength: bigint;
  /** From the deadline to the end of the review. */
  reviewLength: bigint;
  onSubmissionLength: (seconds: bigint) => void;
  onReviewLength: (seconds: bigint) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const registrationEnd = now + registrationLength;
  const deadline = registrationEnd + submissionLength;
  const reviewEnd = deadline + reviewLength;
  const earliestDeadline = registrationEnd + minSubmission;
  const earliestReviewEnd = deadline + minReview;
  const submissionTooShort = submissionLength < minSubmission;
  const reviewTooShort = reviewLength < minReview;
  const [join, submissions, review] = barShares([registrationLength, submissionLength, reviewLength], MIN_SHARE);

  return (
    <div className={styles.schedule}>
      <div className={styles.bar} aria-hidden="true">
        <div className={`${styles.segment} ${styles.joining}`} style={{ left: 0, width: percent(join) }}>
          <span className={styles.name}>reviewers join</span>
        </div>
        <div className={`${styles.segment} ${styles.open}`} style={{ left: percent(join), width: percent(submissions) }}>
          <span className={styles.name}>submissions</span>
        </div>
        <div
          className={`${styles.segment} ${styles.review}`}
          style={{ left: percent(join + submissions), width: percent(review) }}
        >
          <span className={styles.name}>review</span>
        </div>
      </div>
      <div className={styles.tags} aria-hidden="true">
        <span className={styles.tag} style={{ left: 0 }}>
          today
          <span className={styles.muted}>{formatDate(now)}</span>
        </span>
        <span className={`${styles.tag} ${styles.before}`} style={{ left: percent(join + submissions) }}>
          <strong className={styles.deadline}>deadline</strong>
          <span>{formatDate(deadline)}</span>
          <span className={styles.muted}>{formatLength(submissionLength)}</span>
        </span>
        <span className={`${styles.tag} ${styles.before}`} style={{ left: "100%" }}>
          <strong className={styles.reviewEnd}>review ends</strong>
          <span>{formatDate(reviewEnd)}</span>
          <span className={styles.muted}>{formatLength(reviewLength)}</span>
        </span>
      </div>

      <div className={styles.phase}>
        <p className={styles.phaseName}>
          reviewers join<small>set by the admin</small>
        </p>
        <div className={styles.controls}>
          <span className={`${styles.chip} ${styles.fixed}`}>{formatLength(registrationLength)}</span>
          <span className={`${styles.muted} ${styles.note}`}>
            until {formatWeekdayDate(registrationEnd)} · earlier if every seat fills
          </span>
        </div>
      </div>

      <div className={styles.phase}>
        <p className={styles.phaseName}>
          submissions<small>hunters send their fix</small>
        </p>
        <div className={styles.controls}>
          <div role="group" aria-label="submission length" className={styles.chips}>
            {lengthChoices(minSubmission).map((length, i) => (
              <button
                key={length.toString()}
                type="button"
                className={`${styles.chip} ${styles.green}`}
                aria-pressed={length === submissionLength}
                disabled={disabled}
                onClick={() => onSubmissionLength(length)}
              >
                {formatLength(length)}
                {i === 0 && " · min"}
              </button>
            ))}
          </div>
          <label className={styles.ends}>
            <span className={styles.muted}>deadline</span>
            <input
              type="date"
              className={`${styles.date} ${styles.greenFocus}`}
              value={toDateInput(deadline)}
              min={toDateInput(earliestDeadline)}
              onChange={(event) => {
                const days = daysUntilDate(registrationEnd, event.target.value);
                if (days !== undefined) onSubmissionLength(days * DAY);
              }}
              disabled={disabled}
              aria-invalid={submissionTooShort}
              aria-describedby={`${id}-submission`}
            />
          </label>
        </div>
        <p id={`${id}-submission`} className={`${styles.hint} ${submissionTooShort ? styles.error : ""}`}>
          {submissionTooShort
            ? `The deadline must be on or after ${formatWeekdayDate(earliestDeadline)} (at least ${formatLength(minSubmission)} of submissions).`
            : `${formatLength(submissionLength)} after the reviewers join · at least ${formatLength(minSubmission)}`}
        </p>
      </div>

      <div className={styles.phase}>
        <p className={styles.phaseName}>
          review<small>reviewers score</small>
        </p>
        <div className={styles.controls}>
          <div role="group" aria-label="review length" className={styles.chips}>
            {lengthChoices(minReview).map((length, i) => (
              <button
                key={length.toString()}
                type="button"
                className={`${styles.chip} ${styles.blue}`}
                aria-pressed={length === reviewLength}
                disabled={disabled}
                onClick={() => onReviewLength(length)}
              >
                {formatLength(length)}
                {i === 0 && " · min"}
              </button>
            ))}
          </div>
          <label className={styles.ends}>
            <span className={styles.muted}>review ends</span>
            <input
              type="date"
              className={`${styles.date} ${styles.blueFocus}`}
              value={toDateInput(reviewEnd)}
              min={toDateInput(earliestReviewEnd)}
              onChange={(event) => {
                const days = daysUntilDate(deadline, event.target.value);
                if (days !== undefined) onReviewLength(days * DAY);
              }}
              disabled={disabled}
              aria-invalid={reviewTooShort}
              aria-describedby={`${id}-review`}
            />
          </label>
        </div>
        <p id={`${id}-review`} className={`${styles.hint} ${reviewTooShort ? styles.error : ""}`}>
          {reviewTooShort
            ? `The review must end on or after ${formatWeekdayDate(earliestReviewEnd)} (at least ${formatLength(minReview)}).`
            : `${formatLength(reviewLength)} after the deadline · at least ${formatLength(minReview)}`}
        </p>
      </div>

      <p className={styles.summary}>
        Hunters submit until <strong className={styles.deadline}>{formatWeekdayDate(deadline)}</strong> · reviewers
        score until <strong className={styles.reviewEnd}>{formatWeekdayDate(reviewEnd)}</strong>
      </p>
    </div>
  );
}
