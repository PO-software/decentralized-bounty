# Scoring in the app: design

Talked through with the author on 2026-11-30 ("build scoring, drop reputation", "A", "ok go").

## Why

The contract takes scores (`review(bountyId, submissionId, score)`), but nothing in the app
calls it: a bounty can't get a winner from the app, so the jury demo stops at "in review".
Reputation (the reviewer trust score of ARCHITECTURE §4.9) is dropped: it has no exam value
and is listed as a known limit instead.

## Goals

- A seated reviewer scores each sent pull request from the bounty page, 0 to 4, once.
- Every submission row shows its scoring, live, to everyone: how many seats scored it, the
  scores, the tier they back, and whether it is the contract's current leader.

## Non-goals

- A "to score" list on the profile: reviewers find their bounties through the list's
  "open" and "in review" filters.
- Which reviewer gave which score (the chain has it; the app shows only the scores, plus
  "you gave n" to the reviewer who gave it).
- Changing a score: the contract refuses a second one (`AlreadyReviewed`).
- Reputation, trust badges.

## Anti-goals

- Offering the picker when the contract would refuse the score (not seated, pull request not
  sent, already scored, review over): the wallet would open for a transaction that reverts.
- Sending a score in one click: it is final.

## Approaches

1. **Rebuild the scores from `SubmissionReviewed` events in the shared scan** (chosen). The
   contract has no getter for a submission's scores (the struct holds a mapping), but each
   score is in an event, with its reviewer. The app already reads every event once
   (`useEvents`), so this costs no extra call (Infura limits).
2. A new contract getter returning `tierScore` / `scoreCount` / `tier` per submission, read per
   row: one call per submission, and a contract change for the author, for data the events
   already carry.
3. Reading `reviewersScored` per seat and submission: private mapping, would also need a getter.

## Decided

- **What everyone sees (option A, live):** under each sent pull request,
  `scored 2/3 · 4, 3 · tier 3 · leading`.
  - scores in the order they were cast, no reviewer names;
  - the tier is worked out with the contract's rule (`_computeTier`: the highest tier that more
    than half of the seats scored at or above); before that, "no tier yet";
  - more than half of the seats scored 0: "scored 0 by most seats, stake burned";
  - "leading" is the contract's own `winningSubmissionId` from `getBounty` (ties go to the
    earliest), shown only when `bestScore > 0`; once the bounty is closed it reads "winner"
    (Claude's call);
  - a submission nobody scored yet shows `scored 0/3`.
- **When the picker shows** (what `review` accepts): the connected wallet is seated on the
  bounty, the pull request is sent, the wallet hasn't scored it, more seats can still score it,
  the bounty is open or in review on-chain, and the chain clock is before the review end. That
  includes the open phase: the contract takes a score as soon as a pull request is sent.
- **The picker:** five choices labelled with what each means (`0 · stake burned if most agree`,
  `1 · 1,000 LINT` … `4 · 10,000 max`), then a separate send button naming the submission and
  the score (`Score #2: 3 — final`). On a *copy of #n* row, a reminder that copies get 0
  (§4.6); not enforced.
- **After sending:** the usual transaction status ("Scored #2: 3."); `useTx` re-reads the event
  scan, so the row updates. The receipt must hold this wallet's `SubmissionReviewed` for this
  submission, or the transaction counts as replaced.
- **Errors:** plain sentences for `AlreadyReviewed`, `ReviewNotOpened`, `NotAValidScore`; the
  `NotBountyReviewer` sentence no longer says "claim its fee" (now raised by scoring too).
- **Docs:** ARCHITECTURE §4.9 loses the trust-score formula and owner/reviewer ratings, §6.3
  pages and modules lose `useReputation` / `TrustBadge` / "reputation" / "trust badges", §9
  gets a known-limit row, the bounty page row describes scoring, README and frontend README
  "Next" / "score from a script" updated.

## Left to the builder

- Where the scoring line and the picker sit in `Submissions.tsx` (a new component is fine).
- The picker's markup (radio group or buttons), within the page's existing styles and tokens.
- Test coverage, following the existing Vitest + Testing Library patterns.
