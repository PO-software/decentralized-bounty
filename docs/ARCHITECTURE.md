# decentralized-bounty — Analysis & Architecture

> **Status:** in progress · **Written:** 2026-11-06 · **Updated:** 2026-12-14 ·
> **Hand-in:** 2026-12-12
>
> This document is the functional analysis and the technical architecture of the dApp.
> It is the reference for the smart contracts (written by the project author), the
> contract tests, the frontend, the KeeperHub workflow and the CI/CD pipeline (written by Claude).
> What the contract leaves out is listed in §9 (known limits & future work).
> Items marked **(Claude's call)** are defaults chosen during design; they can be changed.

---

## Table of contents

1. [Purpose](#1-purpose)
2. [Goals, non-goals, anti-goals](#2-goals-non-goals-anti-goals)
3. [Actors](#3-actors)
4. [Functional rules](#4-functional-rules)
5. [Functional diagrams](#5-functional-diagrams)
6. [Architecture](#6-architecture)
7. [Who builds what](#7-who-builds-what)
8. [Security & performance review checklist](#8-security--performance-review-checklist)
9. [Known limits & future work](#9-known-limits--future-work)
10. [Suggested schedule](#10-suggested-schedule)
11. [Decision log](#11-decision-log)

---

## 1. Purpose

Bug bounties pay people for *finding* problems. This dApp pays people for *fixing*
them, and for fixing them **well**:

- A project owner opens a GitHub issue ("the main screen takes 10 s to load") and locks
  a reward in a smart contract, together with a **reward ladder**: the better the fix,
  the bigger the reward.
- Anyone can work on it and submit a pull request (PR).
- Independent reviewers, drawn from a global pool, score each PR against the ladder.
- The contract pays the best PR once the deadline and review period are over (no payment
  before then, even at the top of the ladder: §4.7). If nobody reaches the first rung, the
  owner gets the reward back.

Rewards, fees and stakes are paid in **LINT** (Lint Token), an ERC-20
token sold at a fixed price for Sepolia ETH.

Bounties may target any measurable code aspect: performance, security, gas
optimization, code quality, etc.

## 2. Goals, non-goals, anti-goals

**Goals**

- A complete, working bounty lifecycle on Sepolia: create → reviewers join → hunters
  submit → reviewers score → payout or refund, **closed automatically** at the deadline.
- Scores that are **independent of the bounty owner**: only reviewers score.
- Reviewers are **vetted by the admin** (a curated pool) and **paid for their work** (fee).
- A tested, automatically deployed project: GitHub Actions + Hardhat 3, frontend on Vercel.
- A live end-to-end demo for the jury, on a local Hardhat chain whose clock the app can move
  forward (the demo clock, §4.3).

**Non-goals** (training project, not a production app)

- Mainnet deployment, audits, upgradeable contracts.
- An on-chain link between GitHub and the contract (contracts cannot call GitHub).
- Decentralized dispute resolution / arbitration.
- Selling LINT back to the shop for ETH (LINT earned can be reused to fund bounties
  or to stake as a hunter) **(Claude's call — to confirm)**.

**Anti-goals** (would make the project a failure even if it "works")

- A bounty owner can avoid paying a hunter who deserved it.
- Funds can get stuck in the contract forever (every bounty must be closable by anyone).
- The outcome depends on *when* someone calls the closing function.
- The contract has loops whose cost grows without limit (gas DoS).

## 3. Actors

| Actor | Who | Can |
|---|---|---|
| **Admin** | The project author's own wallet, passed as `initialOwner` at deployment — **not** the CI deployer key (single address, two-step ownership transfer, renouncing disabled) | Add/remove reviewers in the pool, change the bounty rules (§4.11), withdraw shop ETH, pause and resume LINT sales |
| **Bounty owner** | Any wallet but the admin's and the pool's | Buy LINT, create a bounty, claim back what wasn't paid out (everything when the bounty is cancelled) |
| **Reviewer** | A wallet added to the pool by the admin | Take a free seat on a bounty, score submissions, claim the fee once it closes |
| **Hunter** | Any wallet but the admin's and the pool's | Submit one PR per bounty by locking a small stake (anti-spam), claim the stake back and the reward once it closes |
| **Keeper** | Automated job (see §6.4) | End submissions once a bounty's deadline has passed (`openReview`), close it once its review period has ended (`finalize`) |
| **Anyone** | Any wallet | The keeper's two calls, from the app's buttons (manual fallback) |

Role exclusions (author, 2026-12-01): the bounty manager's admin and the pool's reviewers
cannot create a bounty or lock a commit (`PrivilegedUserNotAllowed`), and the admin cannot be
added to the pool (`AdminCannotReview`). The checks run at call time only: someone added to
the pool after creating a bounty or locking a commit still sends their PR and claims their
share. On a given bounty: the owner cannot be a reviewer or a hunter on their own bounty; a
seated reviewer cannot be a hunter on that bounty, even once removed from the pool.

## 4. Functional rules

### 4.1 Token and shop

- **LINT** is a standard ERC-20 with 18 decimals, no transfer hooks.
- **Shop** sells LINT at a fixed rate: 1 ETH = 1,000 LINT, a constant in the contract. The
  shop **mints** LINT on purchase, so it can never run out **(Claude's call)**. The admin
  withdraws the collected ETH, and can **pause sales** (author, 2026-12-01, OpenZeppelin
  `Pausable`): `buy` then reverts with `EnforcedPause`, while LINT already bought keeps working
  in bounties and the ETH can still be withdrawn.
- The shop is LINT's owner, for good: only `buy` mints, and nobody can take that role over.
  Changing the shop's admin changes who withdraws and pauses, not who mints.
- Everyone buys LINT from the shop: owners to fund bounties, hunters to stake. Reviewers need
  none: a seat locks no LINT (author, 2026-11-22).

### 4.2 Reviewer pool

- The admin adds and removes reviewer addresses in a global pool; the admin's own wallet
  can't join it (§3).
- Removing a reviewer only stops them joining **new** bounties; bounties they already
  sit on are unaffected **(Claude's call)**.

### 4.3 Creating a bounty

The owner first opens an issue on GitHub, then creates the bounty with:

| Field | Rule |
|---|---|
| Issue URL | Any non-empty text for the contract; the app requires a GitHub issue that exists, is open, and has no active bounty yet |
| Ladder | **4 tiers**, each a reward in LINT. Rewards are > 0 and strictly increase; tier 4's reward is the **max reward**. Score `0` means "no tier reached". What each tier means (the target to reach) is written in the GitHub issue: the contract stores only the rewards |
| Submission period | `openDelay`: from the registration end to the deadline, ≥ `minDelayForOpenBounty` (§4.11) |
| Review period | `reviewDelay`: from the deadline to the end of the review, during which reviewers finish scoring, ≥ `minDelayForBountyReview` (§4.11) |
| Seats | Number of reviewers: an **odd number from 3 to `maxReviewersCount`** (the admin can change the maximum, §4.11) |
| Reviewer fee | LINT **per reviewer**, paid **on top of** the reward, ≥ `minReviewersFees` (set by the admin, §4.11) |
| Reviewer stake | **None** (author, 2026-11-22): reviewers are vetted by the admin, so a seat locks no LINT |
| Hunter stake | LINT each hunter must lock to submit (anti-spam): the admin's `huntersStake`, a flat amount copied into the bounty when it is created (§4.11). The author's earlier rule of **≥ 10% of the max reward** is not in the contract (§9) |
| Creation fee | LINT **burned** when the bounty is created, never refunded, even if it is cancelled (anti-spam): the admin's `bountyFees`, a flat amount (§4.11). It prices the bounties a spammer would create to slow down the keeper's scans (§9) |

The create page mirrors every bound, so invalid bounties are caught before the transaction.

- On creation the contract pulls **max reward + reviewer fee × seats + creation fee** from the
  owner (`approve` then `createBounty`), holds the first two in escrow and burns the creation
  fee at once.
- **Three dates, stored in the bounty** at creation: the registration end (creation +
  `minDelayForReviewersRegistration`), the deadline `openBountyDeadline` (registration end +
  submission period) and the review end `reviewDeadline` (deadline + review period). A later
  rule change never moves an existing bounty.
- **Minimum durations (decided by the author):** at least **4 weeks** of reviewer
  registration, then at least **4 weeks** of submissions, then at least **4 weeks** of review
  (deployment defaults the admin can change, §4.11). A bounty therefore runs at least
  **12 weeks**, with its deadline at least 8 weeks after creation. The jury demo runs on a
  **local Hardhat chain** with these durations (author, 2026-12-13): the bounty page's **demo
  clock**, in development builds only, moves the chain's clock 1 minute past the deadline or the
  review end, so a whole bounty runs during the demo. The Sepolia deployment uses 1-minute
  periods instead (§4.11).
- **Not in the contract** (dropped for simplicity): a category, and tier descriptions on-chain.
  The `BountyCreated` event carries the owner, the id, the issue URL and the creation fee
  burned; the app finds every bounty from these events, read from the deployment block.

### 4.4 Reviewer seats (first come, first served)

- Any pool reviewer can take a free seat (`reviewerJoinBounty`, one transaction, no LINT
  locked), **while reviewers join**: until the bounty's stored registration end, which the
  contract enforces (author, 2026-11-19).
- When the last seat is filled, the bounty becomes **Open** (`BountyState.Open`, event
  `BountyStatusUpdate`), even before its registration end, and hunters can submit.
- A seated reviewer can't leave, and the owner can't cancel while seats are free (dropped by
  the author, 2026-12-03, §9).
- A bounty whose seats are still free at its registration end can't open any more: nobody
  can join, and nobody can submit. It becomes finalizable **right after its registration
  end**, and `finalize` cancels it (state `Cancelled`, author, 2026-11-22). The owner then
  claims the max reward and every seat's fee back (`ownerBountyClaim`, §4.7); the seated
  reviewers get nothing. The app shows it as ended, "never opened, waits to be cancelled".

### 4.5 Submissions

- **Two steps** (author, 2026-11-20), both while the bounty is Open (every seat taken) and
  until its deadline, inclusive:
  1. **Lock the commit:** `preRegisterSubmission(id, hash)`, before any code is public. The
     hunter commits on their machine and records `keccak256(abi.encodePacked(commitSha, wallet))`
     with their stake. It returns the submission id: 1, 2, … per bounty, in lock order
     (`submissionCount`).
  2. **Send the pull request:** `submit(id, submissionId, commitSha, prUrl)`, once the PR is
     open. Only the wallet that locked the commit can send it, only once (`AlreadySubmitted`),
     and only with the locked commit (`CommitShaMismatch`).
- One submission per hunter per bounty, not editable **(Claude's call)**.
- A submission stores the **PR URL** and the **commit SHA** the hunter wants judged
  (frozen: later pushes to the PR do not count) **(Claude's call)**.
- At most **`maxSubmissionsCount` submissions per bounty** (2,000 at deployment; author,
  2026-11-22). The admin can set any value from 1: there is no upper bound since nothing loops
  over the submissions any more (author, 2026-11-26, §4.7), so the cap only limits how many
  locks a bounty takes. Further locks revert (`SubmissionsLimitReached`). Unlike the other rules, the cap isn't copied into the bounty: a
  change applies at once to open bounties too.
- **Nobody can take a hunter's fix.** A pending lock shows only a hash, and copying it gains
  nothing: only the wallet inside the hash can send it. The commit SHA itself is not locked, so
  a later hunter can submit the same commit once it is public, but always under a later id,
  since the commit stayed hidden until the first hunter locked it. The lowest id is the original:
  the app marks later ones *copy of #n*, and reviewers score them `0` (§4.6). A copy changed
  slightly gets a new SHA, so the app can't mark it: reviewers have to spot it. If they don't
  and it scores the same as the original, the original still wins, since ties go to the
  lowest id (§4.7).
- A commit locked but whose PR isn't sent by the deadline can't be scored. Its stake is
  **burned** at closing (author, 2026-11-25): refunding it would let anyone fill the
  submission cap with locks they never send and get every stake back.
- **Hunter stake (anti-spam):** locking the commit locks the bounty's hunter stake
  (`approve` then `preRegisterSubmission`). At closing, the hunter gets it back if their submission
  wasn't scored **0 by more than half of the seats**, whether they won or not. Otherwise
  the stake is **burned** (§4.7). Burning — rather than paying it to
  reviewers — means reviewers never gain anything by scoring 0. With a stake of 10% of the
  max reward, filling every slot with junk to block real hunters would cost far more than the
  reward. The deployed stake is a flat 50 LINT instead, so this protection is weaker (§9).
- The frontend verifies the PR before letting the hunter send it (see §6.3.4); the
  contract only checks the commit against the locked hash.

### 4.6 Scoring

- Only the bounty's seated reviewers score; the owner has no say.
- A reviewer scores each submission once with a tier index `0..4`, any time from
  submission until the review end (`reviewDeadline`), inclusive. Scores are final.
- In the contract: `review(id, submissionId, score)`, one submission per transaction, only
  once its PR was sent; each score emits `SubmissionReviewed`. Batched scoring was dropped (§9).
- Scores are public as soon as they are cast (see §9 for the known limit).
- **Reviewer guidelines** (off-chain, shown in the scoring UI): judge the frozen commit.
  These score `0` **(Claude's call)**:
  - a submission whose PR description doesn't hold the hunter's wallet (the app shows it
    *unverified*): the PR belongs to someone else;
  - a PR that copies an earlier one. The same commit under a later id is a copy (the app
    shows *copy of #n*). For a copy with changed code, compare the submission ids (the order
    the commits were locked) and when each PR was opened on GitHub. Never trust commit dates:
    whoever makes a commit sets its date freely (`git commit --date`).
- A submission's **tier** is the highest tier that **more than half of the bounty's seats**
  scored at or above (author, 2026-11-26): 2 seats out of 3, 3 out of 5. A score of 4 also
  counts for tiers 3, 2 and 1; a seat that hasn't scored backs nothing.
  - every seat scored → the median of their scores;
  - only some seats scored → never more than the median of the scores cast: 4, 4, 0 from 3 of
    5 seats is no tier yet (only 2 seats at 4 or more), where that median would be 4;
  - fewer than half of the seats scored → no tier (`0`).
- **It only goes up.** Scores are only ever added, so the seats behind each tier only grow: a
  tier never drops, and once more than half of the seats scored 0, the submission can never
  reach tier 1. That is what lets `review` keep the winner and the stakes to burn up to date
  at each score (§4.7). The median of the scores cast, used until 2026-11-26, could fall at a
  late score (5 seats: 4, 4, 3 is 4, and a 0 after it makes 3), so a winner recorded at one
  score could be wrong at the next and strand part of the reward.
- **How the contract computes it:** each submission counts how many reviewers gave each tier
  (`tierScore[0..4]`). `_computeTier` walks the tiers from 4 down, adding their counts, and
  returns the first one whose total is more than half of the seats, or `0`. No array of
  scores and no sort. It runs at every score.

### 4.7 Closing

**In the contract (author, 2026-11-22, result and claims 2026-11-25, result kept at each score
2026-11-26):** everything below. The state changes, the result (`review` keeps
`winningSubmissionId`, `bestScore` and the number of stakes to burn up to date; `finalize`
emits `BountyWinner` or `NoBountyWinner` and burns the stakes due) and the three claims.

**No early close (author, 2026-11-22).** A bounty never closes before its review end, even
when a submission reaches the top tier: the original spec's "this hunter is immediately
paid" is dropped as too complicated. Closing early fairly would mean waiting until every
earlier submission is scored, since the earliest one at the top tier must win (§4.5, §9).

**Closing.** Two steps, each callable by **anyone**; the keeper (§6.4) calls both
automatically:

- `openReview(bountyId)`, once the submission deadline has passed: the bounty goes from
  `Open` to `ReviewInProgress` (`BountyStatusUpdate`). Reviewers can score from the moment a
  PR is sent, so this only records that submissions are over. If no commit was locked, there
  is nothing to review: the bounty goes to `Cancelled` instead (author, 2026-12-01), the owner
  takes back the max reward and every fee, and the seats get no fee. A commit locked but never
  sent still counts: that bounty goes to review, and the stake is burned at closing.
- `finalize(bountyId)`, once the review end has passed: the bounty goes from
  `ReviewInProgress` to `Closed`. For a bounty whose seats never filled, right after its
  registration end, it goes to `Cancelled` instead (§4.4). Otherwise it reverts
  (`BountyNotFinalizable`).

**The result** is kept up to date by `review` at each score (author, 2026-11-26), and is final
once `finalize` closes the bounty:

1. Each submission has its tier (§4.6), from the scores cast so far.
2. **Winner** = the highest tier ≥ 1. A tier needs more than half of the seats behind it (2 of
   3, 3 of 5, …), so a single reviewer can't pick the winner (author, 2026-11-25). Ties go to
   the **earliest** submission. At each score, the scored submission takes the lead if its tier
   is higher than the leader's, or equal with a lower id. Tiers never drop (§4.6), so the
   leader never goes stale; `getBounty` shows it during the review.
3. The winner receives that tier's reward; the owner gets `max reward − tier reward` back.
   No winner → the owner gets the whole max reward back.
4. **Reviewer fees: the full fee to every seat** (author, 2026-11-25), whatever it scored,
   even when no PR was sent. There is no reviewer stake (2026-11-22), so nobody is slashed. A
   bounty only closes once every seat was filled, so the fees paid are exactly fee × seats,
   and the owner gets no fee back. A reviewer who didn't show up is still paid (§9); every
   submission's row shows how many seats scored it.
5. **Hunter stakes:** a hunter gets their stake back unless **more than half of the seats**
   scored their submission 0: that stake is **burned**, and so is the stake of a commit locked
   whose PR was never sent (§4.5). A submission with fewer 0s and no tier (3 seats: 0, 4, the
   third silent) gets its stake back: the hunter is not punished for the reviewers' no-show
   **(Claude's call)**. The count of stakes to burn goes up when a commit is locked, down when
   its PR is sent, and up once more on the 0 that takes a submission's 0s past half.
6. `finalize` loops over nothing: it emits the result, marks the bounty `Closed`, then burns
   the stakes due in one call (`token.burn`). It transfers nothing else.

**Claims (pull over push, author 2026-11-18).** `finalize` pays nobody: each recipient
claims their share once, after it.

| Function | Who | Receives | Reverts with |
|---|---|---|---|
| `submissionClaim(id, submissionId)` | The submission's hunter, bounty `Closed` | Their stake back, plus their tier's reward for the winner | `SubmissionStakeBurned`, `SubmissionAlreadyClaimed`, `NotSubmissionOwner`, `BountyNotClosed` |
| `reviewerBountyClaim(id)` | A seated reviewer, bounty `Closed` | The full fee | `NotBountyReviewer`, `BountyAlreadyClaimed`, `BountyNotClosed` (also on a `Cancelled` bounty) |
| `ownerBountyClaim(id)` | The owner, bounty `Closed` or `Cancelled` | Closed: max − the winner's reward (the whole max with no winner, nothing after a top-tier win). Cancelled: max reward + fee × seats | `NotBountyOwner`, `BountyAlreadyClaimed`, `BountyNotClosed` |

Each claim is marked done before its transfer and emits `SubmissionClaimed`,
`ReviewerBountyClaimed` or `OwnerBountyClaimed` with the amount. Once everyone has claimed,
every token the bounty locked has been paid out or burned; the tests check it on scenarios A
and B (§4.10), and that another bounty's escrow is never touched.

**Invariant:** after the review period ends, no more scores are accepted. The result is
therefore fully determined at that moment, and **does not depend on when `finalize` is
called** (a late keeper changes nothing).

### 4.8 Money flows summary

Hunter stakes are not repeated in the table: every hunter gets their stake back, **except**
submissions that more than half of the seats scored 0, and commits locked whose PR was never
sent: those stakes are burned. Reviewers lock nothing; on a closed bounty each seat
receives the full fee (§4.7).

| Situation | Hunter(s) | Owner | Reviewers |
|---|---|---|---|
| Deadline, winner at tier *k* | Winner: reward(*k*) | Max − reward(*k*) | The full fee each |
| Deadline, submissions but no winner | — | Max reward | The full fee each |
| Deadline, commits locked but no pull request sent | Stakes burned | Max reward | The full fee each |
| Deadline, no commit locked: cancelled by `openReview` (author, 2026-12-01) | — | Max reward + fee × seats | — |
| Cancelled: seats not filled at the registration end | — (cannot submit yet) | Max reward + fee × seats | — |

### 4.9 Reputation (dropped)

Dropped by the author on 2026-11-30: no reviewer trust score, no badges, no owner ratings.
The scores stay public (every submission's row shows them, §6.3.2); what reputation would
have added is a known limit (§9).

### 4.10 Worked example

Ladder for "main screen loads in 10 s": tier 1 = < 5 s → 1,000 LINT · tier 2 = < 3 s →
2,500 · tier 3 = < 2 s → 5,000 · tier 4 = < 1 s → **10,000 (max)**. Seats: 3 · fee: 100 per
reviewer (300 in total) · hunter stake: 50 · creation fee: 10 (the deployment defaults, §4.11).
The owner locks **10,300 LINT** and burns the 10 LINT creation fee (10,310 in all); Alice, Bob
and Carol lock nothing; each hunter locks **50**. The scenarios below follow the 10,300 locked.

**Scenario A — top tier, one PR.** Dave's PR gets 4, 4, 3 → 2 of 3 seats at 4 = top tier. The
bounty still waits for its review end (no early close, §4.7); then `finalize`: Dave can
claim 10,000 reward + 50 stake, Alice/Bob/Carol each their 100 fee, the owner nothing.
10,350 in, 10,350 out.

**Scenario B — deadline.** Three PRs:

- Eve's PR gets 2, 2, 3 → three seats at 2 or more, one at 3 → **tier 2**.
- Frank's PR gets 1 (Alice) and 2 (Bob); Carol never scores it → two seats at 1 or more, one
  at 2 → **tier 1**.
- Gina's PR is junk: 0, 0, 0 → more than half of the seats scored **0**.

After the review period, `finalize`:

| Who | Receives | Why |
|---|---|---|
| Eve | 2,500 + 50 = 2,550 | Winner, tier 2 + her stake back |
| Frank | 50 | Tier 1 reached: stake back |
| Gina | 0 | Scored 0 by more than half of the seats: her 50 are **burned** |
| Owner | 7,500 | 10,000 − 2,500 |
| Alice | 100 | The full fee |
| Bob | 100 | The full fee |
| Carol | 100 | The full fee, although she missed Frank's PR (§9) |

10,450 in (10,300 + 150) = 10,400 paid out + 50 burned (§4.7). Each one claims their share
after `finalize`.

### 4.11 Protocol parameters

**Bounty rules (in the contract, decided by the author on 2026-11-17).** They are
constructor parameters, and the admin can change each of them later with a setter that emits
an event. A change only applies to bounties created afterwards, except the submission cap,
which applies at once: each bounty copies its fee, hunter stake, registration end and deadline
when it is created, so refunds and phases never move under it.

| Parameter | Deployed with | Setter · event | Rule |
|---|---|---|---|
| `MIN_REVIEWERS_COUNT` | 3 (constant) | — | Smallest number of seats |
| `maxReviewersCount` | 5 | `setMaxReviewersCount` · `MaxReviewersCountChanged` | Odd and ≥ 3 (checked in the constructor too); a `uint16`, so at most 65,535, but the admin page stops at 255 (§6.2) |
| `maxSubmissionsCount` | 2,000 | `setMaxSubmissionsCount` · `MaxSubmissionsCountChanged` | At least 1, no upper bound (`uint256` since 2026-11-26: nothing loops over the submissions; checked in the constructor too). Read live: applies at once to open bounties |
| `minDelayForReviewersRegistration` | 4 weeks | `setMinDelayForReviewersRegistration` · `…Changed` | Registration end = creation + this |
| `minDelayForOpenBounty` | 4 weeks | `setMinDelayForOpenBounty` · `…Changed` | Submission period (from the registration end) ≥ this |
| `minDelayForBountyReview` | 4 weeks | `setMinDelayForBountyReview` · `…Changed` | Review period (from the deadline) ≥ this |
| `minReviewersFees` | 100 LINT | `setMinReviewersFees` · `…Changed` | Lowest fee per reviewer |
| `huntersStake` | 50 LINT | `setHuntersStake` · `…Changed` | Copied into each new bounty |
| `bountyFees` | 10 LINT | `setBountyFees` · `BountyFeesChanged` | Creation fee, burned by `createBounty` and never refunded; 0 for none. Not stored in the bounty: its `BountyCreated` event records what was burned |

The "deployed with" values are the Ignition module's defaults: the review period, fee and stake
were set by the author on 2026-11-19 (the reviewer stake was removed on 2026-11-22), the others
are **Claude's call** (the creation fee's 10 LINT included). The parameters file can
override any of them: the Sepolia deployment's (`contracts/ignition/parameters/sepolia.json`)
sets 1-minute periods (author, 2026-12-13, so a bounty is soon due for KeeperHub) and a 1 LINT
fee and stake: reviewers then have **1 minute** after the creation to take every seat, or the
bounty can only be cancelled. It keeps the 10 LINT creation fee. Delays and deadlines are
`uint256` (the author's choice, 2026-11-20): Solidity's checked arithmetic makes an oversized
delay revert instead of wrapping around.

**No upper bounds** on the durations: dropped (author, 2026-12-03, §9).

## 5. Functional diagrams

### 5.1 Use cases

```mermaid
flowchart LR
    Admin(["👤 Admin"])
    Owner(["👤 Bounty owner"])
    Reviewer(["👤 Reviewer"])
    Hunter(["👤 Hunter"])
    Keeper(["⚙️ Keeper / anyone"])

    subgraph dApp["decentralized-bounty dApp"]
        UC1["Manage reviewer pool"]
        UC2["Change the bounty rules / withdraw shop ETH / pause sales"]
        UC3["Buy LINT"]
        UC4["Create bounty"]
        UC6["Take a reviewer seat"]
        UC7["Score a submission"]
        UC8["Submit a PR"]
        UC9["End submissions / close a due bounty"]
        UC10["Browse bounties"]
    end

    Admin --> UC1 & UC2
    Owner --> UC3 & UC4
    Reviewer --> UC3 & UC6 & UC7
    Hunter --> UC8
    Keeper --> UC9
    Owner & Reviewer & Hunter --> UC10
```

### 5.2 Bounty lifecycle (state machine)

The contract stores `ReviewersRegistration`, `Open`, `ReviewInProgress`, `Closed` and
`Cancelled`. A stored state only changes with a transaction, so every time limit is checked
against the bounty's dates instead: joining until the registration end, submitting until the
deadline, scoring until the review end.

```mermaid
stateDiagram-v2
    [*] --> ReviewersRegistration: createBounty (max reward + fees locked, creation fee burned)
    ReviewersRegistration --> Open: last seat taken (reviewerJoinBounty)
    ReviewersRegistration --> Cancelled: finalize after the registration end, seats not filled
    Open --> ReviewInProgress: openReview after the deadline, commits locked (anyone, KeeperHub)
    Open --> Cancelled: openReview after the deadline, no commit locked
    ReviewInProgress --> Closed: finalize after the review end (anyone, KeeperHub)
    Closed --> [*]
    Cancelled --> [*]
```

The app shows a **phase** worked out from the stored state and the dates, so it is right even
before KeeperHub has run: *reviewers join* → *open* → *in review* (deadline passed) → *ended*
(review over, waiting to be closed) → *closed* or *cancelled*. A bounty still waiting for
reviewers past its registration end shows as *ended*, and so does an open bounty past its
deadline with no commit locked: the next call cancels it instead of starting a review.

### 5.3 From GitHub PR to contract calls (happy path)

Amounts are the worked example's (§4.10).

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner
    actor R as Reviewers (×3)
    actor H as Hunter
    participant GH as GitHub
    participant FE as Frontend
    participant T as LintToken
    participant BM as BountyManager

    O->>GH: Open issue #35;42 (the target of each tier)
    O->>FE: Fill bounty form
    FE->>GH: GET issue #35;42 (exists, open?)
    O->>T: approve(BM, 10,310)
    O->>BM: createBounty(seats, issueUrl, openDelay, reviewDelay, fee, ladder)
    BM-->>FE: event BountyCreated(owner, id, issueUrl, bountyFees = 10)
    BM->>T: transferFrom(owner, BM, 10,310)
    BM->>T: burn(10): the creation fee

    loop each reviewer
        R->>BM: reviewerJoinBounty(id) (no LINT locked)
        BM-->>FE: event ReviewerJoinedBounty
    end
    BM-->>FE: event BountyStatusUpdate(id, Open)

    H->>H: Fork, fix, commit (not pushed yet)
    H->>FE: Paste the commit hash
    H->>T: approve(BM, 50)
    H->>BM: preRegisterSubmission(id, keccak256(commitSha, wallet))
    BM->>T: transferFrom(hunter, BM, 50)
    BM-->>FE: event SubmissionPreRegistered (submission 1)
    H->>GH: Push, open PR #35;57 ("Fixes #35;42" + wallet address)
    H->>FE: Paste PR URL
    FE->>GH: GET PR #35;57 (repo, issue ref, wallet, head SHA)
    FE->>BM: simulate submit (is the head the locked commit?)
    H->>BM: submit(id, 1, commitSha, prUrl)
    BM-->>FE: event SubmissionOpened

    loop each reviewer
        R->>GH: Check out the commit, measure
        R->>BM: review(id, 1, 4)
        BM-->>FE: event SubmissionReviewed
    end
    Note over BM: each score updates the tier and the leader · 2 of 3 seats at 4 → top tier (no early close)
    Note over BM: deadline → openReview(id) · review end → finalize(id) (keeper, §5.4)
    H->>BM: submissionClaim(id, 1): 10,000 reward + 50 stake
    R->>BM: reviewerBountyClaim(id): 100 fee each
    O->>BM: ownerBountyClaim(id): 0 (top tier won)
```

### 5.4 Automatic closing at the deadline

```mermaid
sequenceDiagram
    autonumber
    participant K as Closer (KeeperHub workflow, or anyone)
    participant RPC as Sepolia RPC
    participant BM as BountyManager
    participant T as LintToken

    K->>RPC: nextReviewable(): an open bounty past its deadline?
    RPC-->>K: 5 (0 = none)
    K->>BM: openReview(5)
    BM-->>K: event BountyStatusUpdate(5, ReviewInProgress, or Cancelled when no commit was locked)
    K->>RPC: nextFinalizable(): a bounty past its review end, or unfilled past its registration end?
    RPC-->>K: 7 (0 = none)
    K->>BM: finalize(7)
    BM->>BM: read the leader and the stakes to burn (kept up to date by review, no loop)
    BM-->>K: event BountyWinner or NoBountyWinner, then BountyStatusUpdate(7, Closed or Cancelled)
    BM->>T: burn(the stakes due), if any
    Note over BM: Nothing else is transferred: each participant claims their share afterwards.
    Note over K,BM: One bounty per call. If a user already did it, the view no longer returns it.
```

## 6. Architecture

### 6.1 System context

```mermaid
flowchart TB
    subgraph Users
        U["Owners · Reviewers · Hunters · Admin<br/>(browser + wallet, e.g. MetaMask)"]
    end

    subgraph Vercel
        FE["React SPA<br/>Vite · wagmi · viem · RainbowKit"]
    end

    subgraph Sepolia["Ethereum Sepolia"]
        TOK["LintToken (ERC-20)"]
        SHOP["Shop"]
        BM["BountyManager"]
    end

    subgraph GitHub
        REPO["Target repos<br/>(issues & PRs)"]
        GHA["GitHub Actions<br/>CI · deploy"]
    end

    KH["KeeperHub<br/>(hosted closing workflow)"]

    RPC["RPC provider<br/>(Infura)"]
    ES["Etherscan · Blockscout · Sourcify<br/>(verification)"]

    U -->|HTTPS| FE
    U -->|sign txs| RPC
    FE -->|reads: views + events| RPC
    FE -->|REST API: issue / PR checks| REPO
    RPC --- TOK & SHOP & BM
    SHOP -->|mint| TOK
    BM -->|transferFrom / transfer| TOK
    KH -->|nextReviewable · openReview · nextFinalizable · finalize| RPC
    GHA -->|deploy contracts| RPC
    GHA -->|verify source| ES
    GHA -->|deploy frontend| FE
```

### 6.2 Smart contracts

Three contracts, built on OpenZeppelin (ERC20, ERC20Burnable, Ownable, Ownable2Step).
The names and signatures are the contract author's; the diagram shows the
contract as it is.

```mermaid
classDiagram
    class LintToken {
        <<ERC20Burnable, Ownable>>
        +mint(to, amount) onlyOwner
    }
    class Shop {
        <<Ownable2Step, Pausable>>
        +uint16 RATE constant = 1000
        +LintToken token
        +buy() payable whenNotPaused
        +withdraw() onlyOwner
        +pause() onlyOwner
        +unpause() onlyOwner
        +paused() view
        +renounceOwnership() reverts
        «event» TokenPurchased(buyer, amount)
        «event» Paused(account) / Unpaused(account)
    }
    class BountyManager {
        <<Ownable2Step>>
        +addReviewerToWhitelist(addr) onlyOwner, not the owner
        +renounceOwnership() reverts
        +removeReviewerFromWhitelist(addr) onlyOwner
        +setMaxReviewersCount(n) onlyOwner
        +setMaxSubmissionsCount(n) onlyOwner
        +setMinDelayForReviewersRegistration(s) onlyOwner
        +setMinDelayForOpenBounty(s) onlyOwner
        +setMinDelayForBountyReview(s) onlyOwner
        +setMinReviewersFees(amount) onlyOwner
        +setHuntersStake(amount) onlyOwner
        +setBountyFees(amount) onlyOwner
        +createBounty(seats, issueUrl, openDelay, reviewDelay, fee, ladder[4]) notPrivilegedUser
        +reviewerJoinBounty(id)
        +preRegisterSubmission(id, commitHash) notPrivilegedUser
        +submit(id, submissionId, commitSha, prUrl)
        +review(id, submissionId, score)
        +getBounty(id) view
        +bountyCount() view
        +the bounty rules, as public getters
        +openReview(id)
        +finalize(id): state, winner, burns the stakes due
        +nextReviewable() view
        +nextFinalizable() view
        +submissionClaim(id, submissionId)
        +reviewerBountyClaim(id)
        +ownerBountyClaim(id)
    }
    Shop --> LintToken : mints
    BountyManager --> LintToken : escrows & pays
```

**Events** (they feed the frontend; the addresses are indexed so
they can be filtered):

| Event | Fields |
|---|---|
| `ReviewerAdded` / `ReviewerRemoved` | `reviewer` (indexed) |
| `MaxReviewersCountChanged`, `MaxSubmissionsCountChanged`, `MinDelayForReviewersRegistrationChanged`, `MinDelayForOpenBountyChanged`, `MinDelayForBountyReviewChanged`, `MinReviewersFeesChanged`, `HuntersStakeChanged`, `BountyFeesChanged` | the new value |
| `BountyCreated` | `owner` (indexed), `id` (indexed), `issueUrl`, `bountyFees` (the creation fee burned) |
| `BountyStatusUpdate` | `id` (indexed), `state`: `Open` when the last seat is taken, `ReviewInProgress` (`openReview`), `Closed` (`finalize`), `Cancelled` (`finalize` for unfilled seats, `openReview` when no commit was locked) |
| `ReviewerJoinedBounty` | `reviewer` (indexed), `bountyId` (indexed) |
| `SubmissionPreRegistered` | `hunter` (indexed), `bountyId` (indexed), `submissionId` (indexed): the commit is locked |
| `SubmissionOpened` | `hunter` (indexed), `bountyId` (indexed), `submissionId` (indexed), `commitSha`, `prUrl` |
| `SubmissionReviewed` | `reviewer` (indexed), `bountyId` (indexed), `submissionId` (indexed), `score` |
| `SubmissionStatusUpdate` | `bountyId` (indexed), `submissionId` (indexed), `state` (in review at the first score, reviewed at the last) |
| `BountyWinner` / `NoBountyWinner` | `bountyId` (indexed), plus `winner` (indexed) and `winnerTier` for a winner (`finalize`) |
| `SubmissionClaimed` | `hunter` (indexed), `bountyId` (indexed), `submissionId` (indexed), `claimedAmount` |
| `ReviewerBountyClaimed` / `OwnerBountyClaimed` | `reviewer` or `owner` (indexed), `bountyId` (indexed), `claimedAmount` |
| `TokenPurchased` (shop) | `buyer` (indexed), `amount`: the LINT minted |
| `Paused` / `Unpaused` (shop, OpenZeppelin) | `account`: the admin who paused or resumed sales |

**Design rules for gas and safety**

- **No loop over the submissions** (author, 2026-11-26): `review` keeps the leader and the
  number of stakes to burn up to date, so `finalize` costs the same whatever the number of
  submissions: at most about 59,000 gas, against about 80,000 + 3,120 per submission with the
  loop it replaced. A score costs 76,000 to 104,000 (both measured 2026-11-26 with
  `--gas-stats`). The only loop left in a transaction walks the 4 tiers (§4.6), with no sort.
  `finalize` records the outcome and burns the stakes due, and pays nobody: everyone
  **claims** their own share afterwards (pull over push, author 2026-11-18).
- Seats and a submission's score counts (`scoreCount`, `tierScore`) are `uint16` (author,
  2026-11-26), so every seat of a bounty with up to 65,535 seats can score; with `uint8`
  counts the 256th score reverted (a test covers it). The admin page still refuses a maximum
  above 255: the create page lists every odd seat count up to it.
- No list of "active bounties" is needed on-chain: the closers find the bounties due with
  view calls, `nextReviewable()` and `nextFinalizable()`.
- Each returns the lowest id due, or `0`. Their loops over all bounties are acceptable only
  because they are never called on-chain (§6.4), and the creation fee prices the bounties a
  spammer would add to them (§9). Each reads `bountyCount` once, before its loop. Each view and its function (`openReview`,
  `finalize`) share one private check, so the keeper never sends a call that reverts.
- Checks-effects-interactions on every function that moves tokens: `finalize` marks the
  bounty `Closed` before burning, and each claim is marked done before its transfer. There
  is no `nonReentrant`: the only token is LINT, an OpenZeppelin ERC20 with no callback, so
  nothing can call back in.
- Plain `transfer`/`transferFrom`, no `SafeERC20` (author, 2026-11-26): the only token is
  LINT, whose OpenZeppelin ERC20 reverts on failure, so there is no `false` return to catch
  (an off-standard token such as USDT is out of scope). **Pull over push for every payout**
  (author, 2026-11-18): the winner's reward, reviewer fees, hunter stakes and the owner's
  refund are each claimed by their recipient, so nothing is paid twice (§4.7).
- `finalize` must never revert for a reason a participant controls (otherwise funds get
  stuck — anti-goal).
- Store small numbers in packed types (`uint8` and `uint16` counts) inside the bounty struct. The dates
  are `uint256` (author, 2026-11-20): no casts to get wrong, at the cost of three more
  storage slots per bounty: `createBounty` costs about 69,000 more gas (+22%, measured
  2026-11-20 with `--gas-stats`), `reviewerJoinBounty` and `submit` about 1,900 more.
- Due for `openReview`: `Open && now > openBountyDeadline` (it cancels the bounty when
  `submissionCount == 0`). Due for `finalize`:
  `ReviewersRegistration && now > reviewersRegistrationDeadline` (cancelled) or
  `ReviewInProgress && now > reviewDeadline` (closed). An `Open` bounty past its review end
  needs `openReview` first; both are permissionless, so it can't get stuck.
- LINT is **burnable** (every bounty's creation fee; hunter stakes of submissions scored 0 by a majority, and of commits
  locked but never sent, are burned, §4.7).
- `renounceOwnership` is overridden to revert on the shop and the manager (otherwise shop
  ETH or the reviewer pool could be frozen forever).

**Deployment wiring** (the author picks the exact shape; the Ignition module follows):

- Every `Ownable` contract takes `initialOwner` = the author's own wallet (the admin). The
  CI deployer key only pays for deployment and holds no power afterwards.
- `BountyManager` takes the token address and the bounty rules (§4.11). The admin adds the
  reviewers after deployment.
- Token ↔ shop: the shop's constructor deploys the token and is its minter by construction;
  the Ignition module reads the token's address back from the shop.

**Keeping the frontend in sync.** The frontend uses ABIs exported from the compiled artifacts
(`node scripts/export-abi.ts`, together with the deployed addresses), so after every contract
change the export is re-run, and the contract tests and the frontend follow the new interface.

### 6.3 Frontend

#### 6.3.1 Stack (Claude's call)

| Concern | Choice |
|---|---|
| Build / language | Vite + React + TypeScript |
| Wallet & chain | wagmi 2.19 + viem 2 + RainbowKit 2.2 (RainbowKit does not support wagmi 3 yet). WalletConnect project ID for mobile/QR wallets; without one, browser wallets only |
| Server state & cache | TanStack Query (bundled with wagmi) |
| Routing | React Router |
| Contract types | ABIs exported from Hardhat artifacts as `as const` TypeScript for viem type inference |
| Tests | Vitest + React Testing Library (wagmi mocked) |
| Hosting | Vercel (static SPA) |

#### 6.3.2 Pages

| Route | Page | Main actions |
|---|---|---|
| `/` | Home (public) | **Built:** what the app does: the headline, a reward ladder with no amounts (tier 1 to 4, a bigger bar and more LINT coins at each tier), the four steps of a bounty, each drawn in the color of its phase with the status the list shows, links to the bounties, the create page (not for the admin and the pool's reviewers) and the shop |
| `/bounties` | Bounty list (public) | **Built:** newest first, filter by phase (reviewers join · open · in review · ended · closed · cancelled, §5.2) kept in the URL; each row shows the max reward, reviewers joined / seats, the fee each and the timing ("41 days left", "in review until Jan 28", "not enough reviewers by Nov 24"); no create link for the admin and the pool's reviewers. Later: sort by reward / deadline |
| `/bounties/new` | Create bounty (wallet only) | **Built:** the admin and the pool's reviewers get the reason they can't instead of the form; for everyone else, one column. GitHub issue check (title, open, not a PR), 4-tier ladder editor, reviewer count (odd, 3 to the max) and fee per reviewer, a check that no active bounty (not closed or cancelled) already covers the issue, and the **schedule**: a timeline shown from the start with the admin's minimums, scaled to the whole span, dates with their year; for submissions and for the review, length buttons (the minimum, then the next usual lengths above it) and a date picker, whole days, no time of day. Under the form, a bar with the total to pay (max reward + reviewer fees + the creation fee, which stays in sight as burned and never refunded; with a balance check) and the button: `approve` (when the allowance is short) then `createBounty` with the two lengths. |
| `/bounties/:id` | Bounty detail (public) | **Built:** issue & ladder, owner, creation date, reviewers (joined / seats, fee each, fees in total; the wallets seated, from `ReviewerJoinedBounty` events), **join** for a pool reviewer while reviewers join (not the owner, not seated, a free seat left): one `reviewerJoinBounty`, no LINT locked; timeline (reviewers join → open → review, with the registration end, the deadline and the review end; once registration is over, from the open phase on, "open since every seat was filled" when the last seat opened it; a bounty that never filled its seats shows only its registration); **submissions** (from `SubmissionPreRegistered` + `SubmissionOpened` events, by id: hunter, "locked, pull request not sent yet" or the pull request, commit and verified / unverified / not checked against GitHub, or *copy of #n* for a later submission of the same commit; each one a card titled with its pull request's title from GitHub, its status chip, and under it LEADING (from `getBounty`'s leader) or WINNER once closed, with the reward; under each sent pull request its **scoring**, live and for everyone, from `SubmissionReviewed` events: **Reviewer scores**, a box per seat, empty until that seat scores, "2 of 3 scored", "you gave n" for the reviewer who did, and the **Tier** reached by the contract's rule, or "stake burned"), the **score picker** for a seated reviewer on each sent pull request they haven't scored, while the bounty is open or in review and before its review end: pick 0–4 in a select (each option with its reward; the reviewer guidelines behind an ⓘ), then **Score: s** sends `review` (that a score is final is in the ⓘ), and the **two steps** for a hunter while the bounty is open on-chain and before its deadline (not the owner, not a seated reviewer, not the admin or a pool reviewer, who are told why; one submission each; step 2 stays open to a hunter added to the pool after locking): **1.** paste the commit hash, `approve` the hunter stake then `preRegisterSubmission`; **2.** paste the pull request, checked on GitHub then by a simulated `submit` (§6.3.4), then `submit`; at the top, while the bounty is due, its **next step** for anyone (**End submissions** = `openReview`, **Close this bounty** = `finalize`, or `openReview` when no commit was locked, which cancels the bounty), then, once closed or cancelled, the **result** (the winner, or no winner, or cancelled, with why: free seats or no submission) and the connected wallet's **share** with its **Claim** button, the amount worked out from `getBounty` and the claim checked first by a dry run of `submissionClaim` / `reviewerBountyClaim` / `ownerBountyClaim` (a burned stake, a share already claimed with its date and proof, a reviewer of a cancelled bounty: no fee) |
| `/shop` | Buy LINT | Rate, balance, `buy`; while sales are paused, says so and disables the form |
| `/profile` | Profile (connected wallet; no address in the URL) | **Built:** the LINT balance, **To claim** (every share the wallet can claim now across bounties, found from `BountyCreated` / `ReviewerJoinedBounty` / `SubmissionPreRegistered` filtered by the wallet, each checked by a dry run, with its Claim button), the **History** (every purchase, every LINT spent in the app — bounties created, their creation fee included (read from `BountyCreated`), stakes — and every claim, newest first, with its bounty and proof; a stake the contract burned says so, asked by the same dry run). The header shows the wallet's LINT balance next to the wallet buttons, linking here. Later: bounties as owner / reviewer / hunter, "my pending reviews" |
| `/admin` | Admin (admin wallet only) | **Built:** reviewer list (from events), add/remove reviewers, bounty rules (current value and a new one for max seats, the three minimum durations in days, minimum fee, the hunter stake and the creation fee, each sent with its setter; the admin's own wallet is refused as a reviewer), withdraw the shop's ETH, pause or resume sales (`pause` / `unpause`, the pause's scope behind an ⓘ) |

#### 6.3.3 Module structure and data access

```mermaid
flowchart TB
    subgraph UI["UI layer"]
        Pages["pages/*"]
        Comp["components/: layout/ (AppShell…), ui/ (Section, Info…), bounty/ (Submissions, Scoring…)"]
    end
    subgraph Hooks["Hooks layer"]
        HB["useBounties / useSubmissions / useHistory…"]
        HG["usePull / useIssue"]
        HW["one write hook per action: useJoinBounty, useSubmitFix, useScore, useClaim… (on useTx)"]
    end
    subgraph Data["Data layer"]
        DC["contracts/ (ABIs + addresses per chain)"]
        DE["events (one shared getLogs scan + cache)"]
        DG["github/ (REST client + cache)"]
    end
    Pages --> Comp
    Pages --> Hooks
    HB --> DC
    HB --> DE
    HG --> DG
    HW --> DC
```

- **Current state** (each bounty's state, seats taken, dates, rewards and leader) is read with
  **view functions** (`getBounty`, batched via multicall).
- **Who did what** (the seated reviewers, submissions, scores, history) comes from **events**, read by **one shared scan**: a single
  `getLogs` per 10,000-block slice (Infura's range limit) for the Shop and the BountyManager
  together, from the earlier deployment block. Every page section (bounty list, reviewers,
  submissions, shares, history) filters that scan in memory; dates come from each log's
  `blockTimestamp`, so no block is read for them. The scan is cached by React Query and
  refreshed incrementally after every confirmed transaction (the blocks added since, plus the
  last 12 again, which a lagging node or a reorg could have changed).
  This keeps a page under Infura's free rate limit (500 credits/s, 255 per `getLogs`): the
  profile went from 34 calls (14 refused) to 5 (2026-11-30). A hosted indexer (e.g. The Graph)
  is future work; the data layer isolates this so it can be swapped without touching pages.
- The RPC URL (with an API key) ends up in the public bundle: use a dedicated free key
  restricted to the Vercel domain.

#### 6.3.4 PR verification (frontend only)

Before enabling **send pull request**, the frontend calls the public GitHub REST API:

1. The PR exists and its base repository is the bounty's repository.
2. The PR title or description references the bounty's issue (`#42` or the issue URL).
3. The PR description contains the hunter's connected wallet address.
4. It reads the PR's head commit SHA, which is sent with the submission.
5. It simulates `submit` from the hunter's wallet: the contract holds only the hash of the
   locked commit, so it is the one that says whether the head is that commit
   (`CommitShaMismatch` → "its latest commit isn't the one you locked"), before the wallet opens.

If a check fails → sending blocked with an explanation. If GitHub is unreachable or
rate-limited (60 unauthenticated requests/hour/IP) → warning, and the app sends the commit it
remembers the hunter locked (kept in the browser), or the hunter types it (its full
40-character hash). Each submission in the list is checked
the same way against its hunter's wallet and shows **verified**, **unverified** (with the
failing check) or **not checked** (GitHub unreachable). Only a pull request on the bounty's
repository is linked or looked up: anything else stored on-chain stays plain text.

The PR can be public as soon as the commit is locked: a copy gets a later id (§4.5), so the
draft-PR advice of the one-step version is gone.

### 6.4 Automatic closing

> **Context.** Chainlink Automation was the first choice, but it has been **deprecated and
> its testnet service sunset (June 2026)**; Gelato Web3 Functions also shut down (March
> 2026) and OpenZeppelin Defender in July 2026. Chainlink's replacement,
> **CRE** (Chainlink Runtime Environment), needs **deploy access** approved by Chainlink on
> request, with no published timing, plus an adapter contract to receive its reports.
> **[KeeperHub](https://keeperhub.com/)** is a hosted, open-source (Apache-2.0) workflow
> service for on-chain automation. It supports Sepolia, sponsors testnet gas and needs no
> approval. It is still in **beta**.

**Decided (2026-11-09): KeeperHub as the closer.** A backup keeper in GitHub Actions was built,
then removed (author, 2026-11-30): the app's closing buttons already cover a KeeperHub outage, and
a second wallet would need its own Sepolia ETH.
The keeper has two jobs (author, 2026-11-22): `openReview(id)` for an open bounty past its
deadline, and `finalize(id)` for a bounty past its review end (or unfilled past its
registration end). Ending reviewer registration needs no keeper: the contract checks the
registration end itself.
Two layers, safe to run together (whichever calls first wins; the other sees the bounty is
no longer due):

1. **`openReview(id)` and `finalize(id)` are public and permissionless** (§4.7). This alone
   guarantees no bounty is ever stuck: the bounty page shows **End submissions** or **Close
   this bounty** to any connected wallet once one is due.
2. **KeeperHub workflow.**

   ```mermaid
   sequenceDiagram
       participant KH as KeeperHub workflow (hosted, scheduled)
       participant BM as BountyManager
       KH->>BM: read nextReviewable()
       alt id ≠ 0
           KH->>BM: openReview(id) from the KeeperHub wallet
       end
       KH->>BM: read nextFinalizable()
       alt id ≠ 0
           KH->>BM: finalize(id) from the KeeperHub wallet
           BM-->>KH: event BountyStatusUpdate(id, Closed or Cancelled)
       else 0: nothing to close
           KH->>KH: stop, no transaction
       end
   ```

   - **Workflow** (designed by Claude, created in the author's KeeperHub account): one
     Schedule trigger, then two branches, each Read Contract → Condition `result ≠ 0` →
     Write Contract: `nextReviewable()` → `openReview(result)`, and `nextFinalizable()` →
     `finalize(result)`. These are documented building blocks: KeeperHub's own "Keeper
     Network Job Scanner" example uses the same read → condition → write pattern. Two
     branches in one workflow keep one run per schedule tick (to check at setup); two
     separate workflows every 15 minutes would need about 5,800 runs a month, over the
     free tier, so they would run every 30 minutes instead.
   - **`nextReviewable()` and `nextFinalizable()`** (Solidity, author, in the contract): views
     that return the lowest id due, or `0` if there is none. They loop over all bounties,
     which is acceptable only because they are called off-chain (`eth_call`, free) and never
     by the contract itself. Each run handles **one** bounty per job; several due bounties
     are handled over successive runs. *Why not loop in the workflow:* KeeperHub's docs
     don't confirm a For Each loop that sends transactions, and Batch Read arguments are
     typed by hand (no `1..bountyCount` range).
   - **No adapter contract.** `BountyManager` only gains those views. The KeeperHub wallet
     (custodial, kept by Turnkey) is just another caller of a permissionless function, so
     it has **no power over funds**: the worst case is that it stops running.
   - **Gas:** KeeperHub sponsors gas on Sepolia. If sponsorship stops, the workflow wallet
     needs a little Sepolia ETH.
   - **Cadence and cost:** the free tier allows **5,000 runs/month**, and every run counts,
     even one that only reads and finds nothing. Every 15 min ≈ 2,900 runs/month (under
     the cap); every minute ≈ 43,000 (far over it, $0.01 per extra run). The workflow runs
     **every minute until the jury demo** (`* * * * *`, author, 2026-12-13), so a due bounty
     moves within a minute: 1,440 runs a day, which fits the free runs for those few days only.
     After the demo it goes back to every 15 minutes, or off.
   - **Configuration as code:** KeeperHub has no version history, so the workflow is
     exported as JSON (`GET /api/workflows/{id}/download`) and committed in
     `automation/keeperhub/` (`bounty-closer.json`, with setup notes in its README).
     **After each Sepolia redeploy** the workflow must be pointed at the new
     `BountyManager` address (§6.5). Read Contract fetches the ABI from Etherscan, which
     works because the deploy verifies the contracts.
   - Fast enough to close a Sepolia bounty live (one-minute schedule). The jury demo runs on a
     local chain, which KeeperHub can't reach: there, the app's closing buttons close the
     bounty, as anyone may.

**Setting up KeeperHub** (project author, with Claude's step-by-step instructions): create a
free account at [app.keeperhub.com](https://app.keeperhub.com/), which provisions the
workflow wallet; create the workflow from Claude's design (or let Claude build it through
KeeperHub's MCP server, if the author connects it); test it against a demo deployment with
short durations (§4.11); then enable it.

### 6.5 CI/CD (GitHub Actions)

```mermaid
flowchart LR
    subgraph Checks["Every push and pull request, and first in a manual run"]
        C1["contracts:<br/>install · compile · test · coverage"]
        C2["Slither static analysis"]
        F1["frontend:<br/>lint · typecheck · test · build"]
        S1["scripts: export, gas and coverage report tests"]
    end
    subgraph Manual["Manual run on main (Actions → CI → Run workflow)"]
        D1["If ticked, after approval:<br/>fresh Ignition deploy to Sepolia<br/>+ block explorer verify"]
        D2["Export addresses & ABIs,<br/>commit them to main"]
        P2["Vercel production deploy"]
    end
    Checks -->|all passed| D1 --> D2 --> P2
    Checks -->|all passed, box unticked| P2
```

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` (the only workflow, author 2026-12-01) | PR and push: the checks only. Manual run (`workflow_dispatch`): every check, then on `main` the deploys | **contracts:** `pnpm install --frozen-lockfile`, `hardhat build`, `hardhat test --coverage` (Hardhat 3 built-in, node:test + viem; the HTML report uploaded as an artifact, and a table of the lines covered per contract, with any never run, in the run's summary by `scripts/coverage-report.ts`), then the tests again with `--gas-stats-json` (the coverage's instrumentation inflates gas), turned into a table per contract in the run's summary by `scripts/gas-report.ts`: min, average, median and max gas per function, the deployment cost and the bytecode size (author, 2026-12-01: a report, no gas limits in the tests) · **slither:** static analysis (0.11.6, crytic-compile 0.4.2 for Hardhat 3), fails on high severity; run through `pnpm exec` with `--npx-disable`, since npm is refused in the project; `contracts/slither.config.json` excludes only `unchecked-transfer` (author, 2026-11-30: LINT, the only token, is an OpenZeppelin ERC20 that reverts on failure, so the plain `transfer`/`transferFrom` cannot fail silently) · **frontend:** lint, typecheck, Vitest, build · **scripts:** `export-abi`, `gas-report` and `coverage-report` tests · **deploy-contracts:** only on a manual run on `main` with **Deploy the contracts too** ticked, once every check passed, after the author's approval (GitHub Environment `sepolia`): always a fresh deploy (`hardhat ignition deploy --network sepolia --parameters ignition/parameters/sepolia.json --reset`: new addresses, so bounties, LINT balances and the reviewer pool start over; unchanged contracts would deploy nothing, changed ones can't be updated in place), `hardhat ignition verify` as a separate step (Etherscan, Blockscout and Sourcify; a failure only warns, so a block explorer being down never loses the new record), then LINT with `hardhat verify` (the shop creates it, so Ignition skips it; built first with the deployment's `production` profile, since `verify` reuses the artifacts as they are), export addresses + ABIs to the frontend (chains with no Ignition folder on the runner, like the git-ignored local one, are kept), type-check and test the frontend with them, then commit the Ignition record and the frontend files to `main` with the run's token (which starts no new run; rebased if `main` moved during the approval). The run's summary gives a table of the three contracts, each with its address and its deploy transaction on Etherscan (LINT shares the shop's: the shop creates it), then the KeeperHub and reviewer-pool reminders. If any step fails after contracts went on-chain, the run keeps the Ignition record as an artifact (`ignition-chain-11155111`): commit it to resume · **deploy-frontend:** every manual run on `main`, once every check passed and the contracts (if ticked) are deployed, built from the deployment commit (or else the run's own commit); deploys production on Vercel (CLI 66.6.0: `vercel pull` · `vercel build --prod` · `vercel deploy --prebuilt --prod`; fails on a Sensitive `VITE_` variable, which the build can't read; ends with a notice while `VERCEL_TOKEN` is not set) (author, 2026-11-30: a failing test never reaches production; 2026-12-01: the deploy lives in CI itself, there are no previews, and deploying is a manual run, never a merge alone). Path filters (against the previous push, or the pull request's files) skip untouched parts; a change to a workflow, or a manual run, runs every check. New checks on a branch cancel its older ones; a manual run has a queue of its own that nothing cancels, so a push can't stop a deploy halfway. |

**The repository is public** (since 2026-11-30). That gives unlimited minutes on standard
GitHub runners and environment approval rules (the `sepolia` approval gate is unavailable on a
private Free repository).

Public-repo hygiene:

- Secrets live only in GitHub/Vercel secrets, never in files; `.env*` is git-ignored.
- PRs from forks get no secrets, and CI needs none for them: the only jobs using secrets are the
  two deploys, which run only on a manual run on `main`. `pull_request_target` is never used, so fork code
  never runs with secrets.
- Third-party actions are pinned to a commit SHA.

The KeeperHub workflow lives in the author's KeeperHub account (which holds the workflow
wallet), not in CI. Its exported JSON is committed in `automation/keeperhub/` and updated
after each redeploy; no KeeperHub secret is stored in GitHub.

**Why contracts are not deployed on every push:** each deployment creates new addresses
and an empty state (all bounties gone). Deploying is a deliberate, approved action; the run
that deploys commits the new addresses and puts the frontend live with them.

**Secrets**

| Where | Name | Purpose |
|---|---|---|
| GitHub (env `sepolia`) | `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY` | Deploy & verify (read by Hardhat `configVariable`s from env; the workflow passes `DEPLOYER_PRIVATE_KEY` as `SEPOLIA_PRIVATE_KEY`, the name `hardhat.config.ts` reads) |
| GitHub | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Frontend production deploy |
| Vercel | `VITE_SEPOLIA_RPC_URL`, `VITE_WALLETCONNECT_PROJECT_ID` | Public frontend config |

Vercel's own Git auto-deploy is disabled so that all deploys go through the pipeline
(single source of truth); `vercel.json` rewrites all routes to `index.html` for the SPA.

### 6.6 Environments

| Environment | Chain | Used for |
|---|---|---|
| Local | Hardhat network (in-process / `hardhat node`) | Contract tests, local frontend dev, the jury demo (demo clock) |
| CI | Hardhat network | Automated tests |
| Production | Sepolia | The public app on Vercel, closed automatically by KeeperHub |

### 6.7 Repository layout

```
decentralized-bounty/
├── contracts/                  Hardhat 3 project (author)
│   ├── contracts/              LintToken · Shop · BountyManager
│   ├── test/                   node:test + viem tests (Claude)
│   ├── ignition/modules/       Deployment module (Claude)
│   ├── ignition/deployments/   Committed deployment records
│   └── hardhat.config.ts
├── frontend/                   React SPA (Claude)
│   ├── src/                    pages · components/{layout,ui,bounty} · hooks · lib · contracts · styles
│   ├── scripts/seed-demo.ts    One bounty per step on a local chain
│   └── vercel.json
├── automation/
│   └── keeperhub/              Exported KeeperHub workflow (JSON) + setup notes (Claude)
├── scripts/                    export-abi.ts, gas-report.ts, coverage-report.ts (Claude)
├── docs/ARCHITECTURE.md        This document
├── .github/workflows/          ci: the checks, and the manual deploys of the contracts and the frontend (Claude)
└── README.md
```

One `package.json` per folder, **pnpm** (npm refused through `devEngines`, author's choice for supply-chain safety), Node 24 LTS (Hardhat 3 needs Node ≥ 22)
**(Claude's call)**.

## 7. Who builds what

| Part | Author | Claude's role |
|---|---|---|
| Solidity contracts, incl. the `nextFinalizable()` view | **Project author** | Review for critical security & performance issues — never writes Solidity |
| Contract tests (TypeScript, `node:test` + viem) | Claude | Written against the author's contract, kept in step with it |
| KeeperHub account (holds the workflow wallet), enabling the workflow, updating its address after a redeploy | **Project author** | Step-by-step instructions; can build the workflow through KeeperHub's MCP server if the author connects it |
| Ignition deployment module, ABI export script | Claude | — |
| Frontend + frontend tests | Claude | — |
| KeeperHub workflow design + JSON export | Claude | — |
| CI/CD workflows | Claude | — |
| README + this document | Claude | Kept up to date |

## 8. Security & performance review checklist

What the contract review will look for:

- **Fund safety:** every path out of `ReviewersRegistration` / `Open` / `ReviewInProgress` ends in `Closed` or
  `Cancelled` with every token claimable by someone (or burned); sum in == sum claimable +
  burned (the tests assert it on scenarios A and B); no double claim (claim marked before the
  transfer).
- **Reentrancy & ordering:** CEI, plain LINT transfers that revert on failure (no
  `nonReentrant`: LINT has no callback, §6.2).
- **Access control:** admin-only functions, seat checks on `review`, role
  exclusions (§3: the admin and the pool can't create or lock, the admin can't join the pool),
  `renounceOwnership` disabled on both
  contracts, sales pausable by the shop's admin only.
- **Input validation:** 4 tiers, strictly increasing, all > 0; seats odd and 3 ≤ seats ≤
  `maxReviewersCount`; fee ≥ `minReviewersFees`; submission and review periods ≥ their
  minimums (§4.11); score ≤ 4; one score per reviewer per submission; one submission per
  hunter; a non-zero commit hash, and on `submit` the commit that matches it; submission cap; no joining after the registration end;
  no submission after the deadline; no scores after the review end.
- **Arithmetic:** the owner's refund with no winner (no `bestScore − 1`), the majority tests
  without overflow (`atLeast > seats / 2`, `tierScore[0] > seats / 2`), each burned stake
  counted once, shop rate with 18 decimals.
- **DoS / gas:** no loop over submissions in a transaction; `finalize` costs the same
  whatever their number and cannot be blocked by a participant;
  packed storage; strings only where needed; the unbounded loop in the
  `nextFinalizable()` view is never reached from a transaction.
- **Time:** `block.timestamp` is fine at minute/day granularity.
- **Shop:** ETH withdrawal restricted, no stuck ETH, minting restricted to the shop.

## 9. Known limits & future work

| Limit | Mitigation now | Future work |
|---|---|---|
| Admin is a single trusted key (controls the pool and the shop) | Two-step ownership transfer | Multisig (e.g. Safe), governance |
| Scores are public when cast, and the app shows them live to everyone (author, 2026-11-30) → later reviewers can copy | A tier needs more than half of the seats, so one copied score moves little | Commit-reveal scoring |
| A stored state only changes with a transaction: an open bounty stays `Open` past its deadline until someone calls `openReview` (normally KeeperHub) | The contract checks every time limit against the bounty's dates, and the app works out the phase from them (§5.2) | — |
| No early close (author, 2026-11-22): a submission at the top tier is paid only after the review end, not "immediately" as in the original spec | Closing early fairly would mean waiting until every earlier submission is scored, so the earliest top-tier one wins (§4.5): dropped as too complicated | An early close once every earlier submission is fully scored |
| Several bounties can cover the same issue: the contract accepts it | The create page blocks an issue that an active bounty already covers (owner and repo compared without case) | A per-issue mapping in the contract; or one shared bounty that several funders top up |
| A reviewer may collude with a hunter | A tier needs more than half of the seats; curated pool | Random seat assignment (Chainlink VRF), larger panels |
| Reviewers lock nothing (author, 2026-11-22) and every seat gets the full fee (author, 2026-11-25): an idle reviewer loses nothing on that bounty | The admin vets the pool and can remove a reviewer (only for new bounties); a submission needs a majority of seats to win or to lose its stake | A fee split by the PRs each reviewer scored, or a reviewer stake again |
| No reviewer reputation (author, 2026-11-30): a reviewer who scores carelessly, or not at all, keeps their place in the pool | The admin vets the pool and can remove a reviewer; every score is public on its submission's row | Reputation from events: no-show rate, distance from the final tier, trust badges |
| Automatic closing relies on KeeperHub, a hosted service in beta: custodial wallet, no audit or status page, not a decentralized network | `openReview` and `finalize` are permissionless, so the KeeperHub wallet has no power over funds; anyone can move a due bounty on with the app's closing buttons | Decentralized keeper network (e.g. Chainlink CRE once deploy access is granted) |
| KeeperHub handles one bounty per job per run, and runs count against a 5,000/month free cap | Every minute until the demo, then every 15 minutes; due bounties wait at most a few runs | Batch closing (a workflow loop, or a `finalizeMany` function) |
| `nextReviewable()` and `nextFinalizable()` scan every bounty ever created, closed ones included. Measured 2026-12-13: about 4,750 gas per bounty waiting for reviewers, 2,840 per closed or cancelled one, so with a 50M-gas `eth_call` cap (Geth's default; each RPC sets its own) the reads fail around 10,500 to 17,600 bounties and automatic closing stops. Anyone can create bounties to get there, or keep KeeperHub busy with more than ~96 cancellations a day (one per run) | The creation fee (`bountyFees`, 10 LINT) is burned at each bounty: breaking the scan burns at least 105,000 LINT, keeping the keeper busy at least 960 LINT a day. `finalize(id)` needs no scan, so the app's closing buttons always work | Start the scan from a cursor, or an indexer |
| Once a PR is public, someone can copy its code into their own commit, lock that and submit it | Commit pre-registration (2026-11-20): the original was locked first, so the copy has a later id; the same commit shows *copy of #n*, and reviewers score copies 0 (§4.6) | — |
| Someone copies a hunter's pending lock transaction | Useless: the hash holds the hunter's wallet, so only the hunter can send its PR, and nothing blocks the hunter (no lock on the commit SHA) (§4.5) | — |
| PR ↔ wallet link is checked off-chain only | Verified badge; reviewers score submissions without the hunter's wallet 0 (§4.6) | Signed attestations, GitHub App |
| Anyone can create a bounty on any public issue: nothing proves the bounty owner maintains the project | The issue link and repo are shown on every bounty; only reviewers score, so the owner can't steer the result | Maintainer proof: a comment on the issue by the repo's owner/member/collaborator containing the owner's wallet (checked by the frontend for every bounty shown, with a "maintainer-verified" badge), or an attestation checked on-chain |
| The admin and the pool's reviewers can't create bounties or submit fixes (author, 2026-12-01), but the check is per wallet: a second wallet gets around it | It stops the obvious conflicts (an admin or reviewer funding or hunting their own work); the pool is vetted | Identity checks, e.g. a GitHub account per wallet |
| Handing the bounty manager over to a wallet already in the pool makes it admin and reviewer at once (the pool check only runs when a reviewer is added) | The new admin can remove itself from the pool; ownership changes take two steps, so they are deliberate | Override `transferOwnership` to refuse a pool member |
| Events read directly from RPC (slow with many blocks) | Chunked reads + cache | Indexer (The Graph / Ponder) |
| RPC key visible in the frontend bundle | Domain-restricted free key | Backend proxy |
| wagmi 2 line no longer updated (RainbowKit has no wagmi 3 support yet) | Pinned versions, small wagmi surface behind hooks | Move to wagmi 3 when RainbowKit supports it |
| LINT cannot be sold back for ETH | Reusable on the platform | Buy-back in the shop |
| The profile's History lists only what the app did (purchases, bounties, stakes, claims): LINT sent between wallets outside the app (e.g. from MetaMask) isn't in it, so it may not add up to the balance (author, 2026-11-25) | The balance itself is always the token's own, in the header and on the profile | Read LINT's `Transfer` events too and match them to the app's events |
| The price is fixed in the contract (1 ETH = 1,000 LINT) | Enough for a testnet demo | Admin-adjustable rate with a `RateChanged` event and a `minTokens` slippage guard |
| A bounty owner could try to fill every slot (2,000 at deployment) from throwaway wallets so real hunters can't submit, and copy their public PRs | Hunter stakes burned for locks never sent and for 0-score submissions: with the deployed flat 50 LINT, filling 2,000 slots with locks burns 100,000 LINT, ten times a 10,000 LINT reward. Junk PRs that are sent are burned only if a majority of seats scores them 0: if reviewers can't keep up, those stakes come back, and blocking costs almost nothing | A hunter stake proportional to the max reward (author to decide); larger or dynamic submission caps |
| An honest hunter whose fix fails completely (score 0) loses their stake | The stake is set by the admin (50 LINT at deployment); refunded unless more than half of the seats scored it 0 | — |
| With 5 or more seats, a seat that never scores backs no tier: 4, 4, 0 from 3 of 5 seats wins nothing | The pool is vetted, and each row shows how many seats scored it; the hunter gets the stake back | Replacing a silent seat, or a longer review period |
| A hunter who locks a commit but doesn't send the PR before the deadline loses their stake (author, 2026-11-25) | The app shows the lock as "pull request not sent yet" with the second step next to it | — |
| The minimum fee per reviewer is a flat amount (100 LINT at deployment): on a small bounty the fees can exceed the reward (a 100 LINT bounty pays at least 300 in fees) | The admin can lower it (§4.11) | A minimum proportional to the max reward |
| Payouts are claimed, not sent: every participant must come back to collect their share | The app lists what each wallet can claim | — |
| Seated reviewers earn nothing when nobody locks a commit: `openReview` cancels the bounty and the owner gets the fees back (author, 2026-12-01) | Seats lock no LINT, and there is nothing to score | A smaller fee for an empty bounty |
| A seated reviewer can't leave a bounty, and its owner can't cancel it while seats are still free (dropped by the author, 2026-12-03) | A bounty whose seats aren't all taken by its registration end is cancelled by `finalize`, which anyone can call, and the owner takes everything back | `leaveBounty` and `cancelBounty`, both only before the seats fill |
| Durations have minimums but no maximum: an owner can set a submission or review period of years, keeping their LINT and the hunters' stakes locked that long (dropped, 2026-12-03) | Each bounty shows its dates before anyone joins or locks a commit, so reviewers and hunters can stay away from one that runs too long | Upper bounds as rules the admin sets, e.g. 60 days of submissions and 30 of review |
| Each score is its own transaction (batched scoring dropped, 2026-12-03) | At least 4 weeks of review by default | A `review` that takes several submissions at once |
| There is no getter per submission (`getSubmission` dropped, 2026-12-03) | The app rebuilds submissions and scores from the contract's events, in its one shared scan (§6.3.3) | A view returning a submission's state, hunter and scores |

## 10. Suggested schedule

**Where things stand (2026-12-03).**
- **Done:** LintToken, Shop, the reviewer pool, the bounty rules, `createBounty`,
  `reviewerJoinBounty`, the two-step submission (`preRegisterSubmission`, `submit`) and `review`
  (the tier rule, with the winner and the stakes to burn kept at each score), the closing
  (`openReview`, `finalize` with the result and the burn, `nextReviewable()`,
  `nextFinalizable()`), the submission cap and the three claims, the role exclusions, the
  shop's pause and disabled renouncing (author), with NatSpec on every contract and 308 contract
  tests covering every line; the frontend's list, bounty and create pages (join, the two
  submission steps, the schedule, closing and claiming), the shop, the profile (balance, what's
  left to claim, the LINT history; the balance also in the header) and the admin page; scoring
  on the bounty page, and a home page that introduces the app. A bounty with no commit locked
  by its deadline is cancelled (author). Reputation was dropped (§4.9), and so were leaving,
  the owner's cancel, batched scoring, `getSubmission` and duration bounds (§9). CI/CD (§6.5):
  one GitHub Actions workflow, checks on every push (with the coverage and the gas per
  function in each run's summary), deploys by hand (the
  contracts on Sepolia if ticked, then the frontend on Vercel at
  https://decentralized-bounty.vercel.app). The contracts were redeployed on Sepolia
  on 2026-12-01 (role exclusions, the shop's pause, the cancel when no commit was locked). The
  KeeperHub workflow is built (its definition
  in `automation/keeperhub/`) and its cancel path tested on Sepolia.
- **Next:** KeeperHub pointed at the current `BountyManager` (its export in
  `automation/keeperhub/` still targets an earlier deployment), its full-path test and turning
  its schedule on.

The original plan, kept for reference:

| Week | Project author (Solidity) | Claude |
|---|---|---|
| Nov 6–15 | Commit interfaces (ABI freeze). LintToken, Shop, pool, `createBounty`, `reviewerJoinBounty`, `leaveBounty`, `cancelBounty` + tests | Repo scaffold, `ci.yml`, frontend skeleton, wallet connect, Shop page |
| Nov 16–22 | `submit`, `review`, median, `finalize` + tests | Bounty list / detail / create, GitHub verification, contract review #1 |
| Nov 23–29 | `nextFinalizable()`, edge cases, events, coverage. Create the KeeperHub account | Scoring UI, profile & reputation, KeeperHub workflow design, deploy workflows, contract review #2 |
| Nov 30–Dec 6 | Fixes from review, trigger the Sepolia deploy workflow, create and enable the KeeperHub workflow | Frontend tests, Vercel production, end-to-end demo rehearsal |
| Dec 7–12 | Freeze | Docs final pass, buffer |

## 11. Decision log

**Decided by the project author**

- Reviewers form a **global pool** managed by the contract owner (admin).
- Reviewers take seats on a bounty **first come first served** (by staking LINT until
  2026-11-22, see "No reviewer stake" below).
- **Only reviewers score**; the bounty owner has no influence on the score.
- **Every participating reviewer earns a fee**; reviewer staking/fees are in version 1.
- **Hunters stake to submit** (anti-spam) and get the stake back at closing, win or lose,
  **unless their submission's final score is 0** — then the stake is burned. Minimum hunter
  stake: 10% of the max reward (not in the contract: the deployed stake is a flat amount, §9).
- LINT is sold by a **fixed-price shop for Sepolia ETH**.
- ~~Reputation is computed from **events**, not stored in the contract.~~ Reputation dropped
  (2026-11-30): no exam value; listed as a known limit (§9).
- Training-level simplicity: prefer simple mechanisms, list robust ones as future work.
- Hardhat 3 with viem (node:test).
- Seats: any **odd number ≥ 3**; the maximum is a parameter the admin can update
  (2026-11-17).
- Minimum durations: 4 weeks of reviewer registration, then 4 weeks for hunters to submit,
  so a deadline is at least 8 weeks away (2026-11-10). Since 2026-11-17 they are deployed at
  4 weeks and the admin can change them.
- The reviewer fee is **per reviewer**; the owner locks max reward + fee × seats
  (2026-11-17).
- The fee minimum and both stakes are **set by the admin** (not by each owner) and copied into
  each bounty at creation (2026-11-17).
- **No reviewer stake** (2026-11-22): reviewers are vetted by the admin, so they have no reason
  to stay idle; nobody is slashed.
- **The full fee to every seat** (2026-11-25), whatever it scored, even with no PR sent; the
  owner gets no fee back from a closed bounty (all of it from a cancelled one).
- **A submission needs scores from a majority of seats to win** (2026-11-25), as it does to
  lose its stake: one reviewer can't pick the winner.
- **The tier only goes up** (2026-11-26): a submission's tier is the highest tier that more
  than half of the seats scored at or above, and its stake burns once more than half of the
  seats scored 0. It replaced the median of the scores cast, which could fall at a late score.
  `review` keeps the winner and the stakes to burn, so `finalize` has no loop (§4.6, §4.7).
- **The stake of a commit locked but never sent is burned** (2026-11-25), so filling the
  submission cap with locks costs the stakes.
- **Three claims** (2026-11-25): `submissionClaim`, `reviewerBountyClaim`, `ownerBountyClaim`,
  with plain LINT transfers (`SafeERC20` dropped 2026-11-26: LINT is the only token);
  `finalize` burns the stakes due in one call.
- **Submission cap** (2026-11-22): `maxSubmissionsCount`, 2,000 at deployment, the admin sets 1 to
  4,000 (20 was judged too low); no upper bound since 2026-11-26, with no loop left. Read live,
  so a change applies to open bounties too.
- Reviewer registration ends at each bounty's stored registration end, **checked by the
  contract** (2026-11-19; the earlier plan, on 2026-11-18, was for KeeperHub to end it).
- A **review period** follows the deadline: the owner picks its length, at least
  `minDelayForBountyReview`, and reviewers score until its end (2026-11-19).
- **KeeperHub moves open bounties to `ReviewInProgress` at their deadline**, a stored state; to
  build with the closing workflow (2026-11-19).
- Deployment defaults: review period 4 weeks, minimum fee 100 LINT per reviewer, reviewer and
  hunter stakes 50 LINT each (2026-11-19).
- The create page's schedule: a timeline with length buttons and a date picker per phase,
  dates only, chosen from browser mockups (2026-11-19).
- **Commit pre-registration, built** (2026-11-20; on 2026-11-19 it was future work): lock
  `keccak256(commitSha, wallet)` with the stake, then send the PR. No lock on the commit SHA:
  the lowest submission id is the original (§4.5).
- Delays and deadlines are plain `uint256`, not packed `uint40`/`uint32` through `SafeCast`;
  the `Submission` struct is ordered to fit in 4 slots (2026-11-20).
- **One active bounty per issue, checked by the app only** (not in the contract): the create
  page blocks an issue that a bounty not yet closed or cancelled already covers (2026-11-17).
- ~~Chainlink Automation for automatic closing~~ — service sunset. ~~Chainlink CRE
  workflow~~ — deploy access needs Chainlink's approval (no published timing) and an
  adapter contract. **KeeperHub workflow as the closer** (§6.4, decided 2026-11-09); the
  GitHub Actions backup keeper was removed on 2026-11-30.
- The GitHub repository is **public** (since 2026-11-30).
- **Pull over push for every payout** (2026-11-18): `finalize` records the outcome, then the
  winner, reviewers, hunters and owner each claim their own share.
- **Scores shown live to everyone** (2026-11-30): each sent pull request's row shows how many
  seats scored it, the scores, the tier and the leader while the review runs, not only after it
  (anyone can read them on-chain anyway).
- **Role exclusions** (2026-12-01): the bounty manager's admin and the pool's reviewers can't
  create bounties or lock commits; the admin can't join the pool. The app hides the create link,
  the create form and the lock from them, with the reason (§3).
- **One workflow** (2026-12-01): the checks run by themselves on every push and pull request;
  deploying is a manual run of the same workflow on `main`, with a box to deploy the contracts
  too (after approval), then the frontend. A merge alone deploys nothing (§6.5).
- **No submission, no review** (2026-12-01): an open bounty with no commit locked at its
  deadline is cancelled by `openReview`; the owner takes everything back, fees included, so the
  seats get no fee in that case. A locked commit, sent or not, still sends the bounty to review.
- **No leaving, no owner cancel** (2026-12-03): a seated reviewer stays, and the owner can't
  cancel; dropped too: batched scoring, `getSubmission` and upper bounds on the durations. All
  are known limits (§9).
- **Pausable sales** (2026-12-01): the shop's admin can pause and resume `buy`; `withdraw` and
  LINT itself keep working. **`renounceOwnership` reverts** on the shop and the bounty manager
  (2026-12-01; postponed since 2026-11-08). Handing the bounty manager to a pool member is
  left as a known limit (§9).
- **Creation fee** (2026-12-13): `createBounty` burns a flat fee, `bountyFees` (admin setter,
  10 LINT by default), never refunded, so spamming bounties to slow down the keeper's scans has a
  price (§9). `BountyCreated` carries the fee, so the History counts it.
- **Jury demo on a local chain** (2026-12-13), not on Sepolia: the bounty page gets a demo clock
  that moves the local chain's clock past a bounty's deadline or review end (development
  builds only, absent from the production build), so bounties keep their real durations.

**Claude's calls** (change any of them freely)

- ~~Median of the seated reviewers' scores, lower middle when an even number was cast~~ — replaced by the tier rule (author, 2026-11-26, §4.6).
- Fee paid regardless of outcome (not for agreeing with the others).
- A hunter stake is burned only if more than half of the seats scored the submission 0; fewer 0s and no tier give the stake back.
- The deployment defaults of the bounty rules the author didn't set (§4.11).
- No early close (author, 2026-11-22, too complicated): every bounty closes after its review
  end, ties go to the earliest submission.
- Closing in two permissionless calls (author, 2026-11-22): `openReview` after the deadline,
  `finalize` after the review end; the keeper finds them with `nextReviewable()` and
  `nextFinalizable()`.
- Joining only before the registration end; an unfilled bounty is cancelled by `finalize`,
  callable by anyone, right after its registration end (author, 2026-11-22).
- One frozen submission per hunter (PR URL + commit SHA); the same commit can come back
  under a later id, marked as a copy.
- Tier targets live in the GitHub issue (the contract stores only the 4 rewards); the app finds
  bounties from their creation events, read from the deployment block.
- The tier from per-tier counts (walk down from tier 4, no sort), adopted by the author (§4.6).
- The app's phases come from the stored state and the dates (§5.2); a bounty that never filled
  its seats shows as ended; the create page sends whole-day lengths, so dates fall at the time
  of day the bounty is created.
- Admin = author's wallet via `initialOwner`, not the CI key; `renounceOwnership`
  disabled; the admin adds the reviewers after deployment.
- ABIs exported from the compiled artifacts after every contract change (instead of the
  planned week-1 interface freeze).
- Shop mints on purchase; no buy-back.
- Removing a reviewer from the pool only affects future bounties.
- The score picker: two clicks (pick, then a send button naming the score), each choice
  labelled with its reward; "winner" instead of "leading" once the bounty is closed (2026-11-30).
  A select instead of radio buttons (2026-12-01). The button reads just **Score: s**; that a
  score is final moved into the guidelines' ⓘ (2026-12-01).
- Each submission a card (picked over rows after a preview): the pull request's title, its status
  chip with LEADING / WINNER under it, then labelled blocks, Reviewer scores (a box per seat) and
  Tier, with the tier rule behind an ⓘ. Warnings in a yellow box with a ⚠ (2026-12-01).
- Explanations behind an ⓘ that opens a bubble on click or tap (hover doesn't exist on a phone);
  warnings, amounts and errors stay on screen (2026-12-01).
- One box per section, titled, with the page's background between boxes (bounty, profile and
  create pages; the admin page already worked this way), picked over stronger titles in one
  box after a side-by-side preview (2026-12-01).
- A bounty's status in caps with a dot, in its phase's color, plus a stripe in that color on
  the left of its list row and of its page's top box; on the list, above "up to X LINT".
  Closed is grey (done), ended white (waiting to be closed). Picked after a preview (2026-12-01).
- Frontend stack (§6.3.1), GitHub-based PR verification, then a simulated `submit` to check
  the commit (§6.3.4).
- Reviewer guidelines (§4.6): a PR without the hunter's wallet scores 0; copies are judged by
  the order the commits were locked (submission ids) and when each PR was opened, never by
  commit dates (2026-11-19, updated 2026-11-20).
- Node 24, pnpm (switched from npm by the author on 2026-11-10), one package per folder.
