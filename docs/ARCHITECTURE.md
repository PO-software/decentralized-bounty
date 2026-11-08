# Code Enhancement Bounty — Analysis & Architecture

> **Status:** draft for approval · **Written:** 2026-11-06 · **Hand-in:** 2026-12-12
>
> This document is the functional analysis and the technical architecture of the dApp.
> It is the reference for the smart contracts (written by the project author), the
> frontend, the keeper and the CI/CD pipeline (written by Claude).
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
- The contract pays automatically: immediately if a PR reaches the top of the ladder,
  otherwise to the best PR once the deadline and review period are over. If nobody
  reaches the first rung, the owner gets the reward back.

Rewards, fees and stakes are paid in **CHBT** (Code enHancement Bounty Token), an ERC-20
token sold at a fixed price for Sepolia ETH.

Bounties may target any measurable code aspect: performance, security, gas
optimization, code quality, etc.

## 2. Goals, non-goals, anti-goals

**Goals**

- A complete, working bounty lifecycle on Sepolia: create → reviewers join → hunters
  submit → reviewers score → payout or refund, **closed automatically** at the deadline.
- Scores that are **independent of the bounty owner**: only reviewers score.
- Reviewers have **skin in the game** (stake) and are **paid for their work** (fee).
- Visible **reputation** for reviewers (and activity stats for owners) built from
  on-chain events.
- A tested, automatically deployed project: GitHub Actions + Hardhat 3, frontend on Vercel.
- A live end-to-end demo for the jury (see the "demo-friendly durations" rule in §4.3).

**Non-goals** (training project, not a production app)

- Mainnet deployment, audits, upgradeable contracts.
- An on-chain link between GitHub and the contract (contracts cannot call GitHub).
- Decentralized dispute resolution / arbitration.
- Selling CHBT back to the shop for ETH (CHBT earned can be reused to fund bounties
  or to stake as a reviewer) **(Claude's call — to confirm)**.

**Anti-goals** (would make the project a failure even if it "works")

- A bounty owner can avoid paying a hunter who deserved it.
- Funds can get stuck in the contract forever (every bounty must be closable by anyone).
- The outcome depends on *when* someone calls the closing function.
- The contract has loops whose cost grows without limit (gas DoS).

## 3. Actors

| Actor | Who | Can |
|---|---|---|
| **Admin** | The project author's own wallet, passed as `initialOwner` at deployment — **not** the CI deployer key (single address, two-step ownership transfer, renouncing disabled) | Add/remove reviewers in the pool, set the CHBT price, withdraw shop ETH |
| **Bounty owner** | Any wallet | Buy CHBT, create a bounty, cancel it while it is still waiting for reviewers |
| **Reviewer** | A wallet added to the pool by the admin | Take a seat on a bounty by staking CHBT, score submissions, earn fees |
| **Hunter** | Any wallet | Submit one PR per bounty by locking a small stake (anti-spam), earn rewards |
| **Keeper** | Automated job (see §6.4) | Close bounties whose review period has ended |
| **Anyone** | Any wallet | Close a bounty whose review period has ended (manual fallback) |

Role exclusions on a given bounty: the owner cannot be a reviewer or a hunter on their
own bounty; a seated reviewer cannot be a hunter on that bounty.

## 4. Functional rules

### 4.1 Token and shop

- **CHBT** is a standard ERC-20 with 18 decimals, no transfer hooks.
- **CHBTShop** sells CHBT at a fixed rate (e.g. 1 ETH = 1,000 CHBT). The shop **mints**
  CHBT on purchase, so it can never run out **(Claude's call)**. The admin can change the
  rate and withdraw the collected ETH.
- Everyone buys CHBT from the shop: owners to fund bounties, reviewers to stake.

### 4.2 Reviewer pool

- The admin adds and removes reviewer addresses in a global pool.
- Removing a reviewer only stops them joining **new** bounties; bounties they already
  sit on are unaffected **(Claude's call)**.

### 4.3 Creating a bounty

The owner first opens an issue on GitHub, then creates the bounty with:

| Field | Rule |
|---|---|
| Issue URL | GitHub issue URL (frontend checks it exists) |
| Category | Performance · Security · Gas optimization · Code quality · Other |
| Ladder | 1 to 5 tiers. Each tier has a description and a reward. Rewards strictly increase; the top tier's reward is the **max reward**. Score `0` means "no tier reached". |
| Submission deadline | Absolute timestamp, in the future, at most `maxSubmissionWindow` away (§4.11) |
| Review period | Duration after the deadline during which reviewers finish scoring, between `minReviewPeriod` and `maxReviewPeriod` (§4.11) |
| Seats | Number of reviewers: **3 or 5** (odd, so the median is a real score) |
| Reviewer fee | Total CHBT for all reviewers, paid **on top of** the reward, > 0 |
| Reviewer stake | CHBT each reviewer must lock to take a seat, > 0 |
| Hunter stake | CHBT each hunter must lock to submit (anti-spam), **≥ 10% of the max reward** (protocol minimum, §4.11) |

All tier rewards are > 0. The frontend form mirrors every bound so invalid bounties are
caught before the transaction.

- On creation the contract pulls **max reward + reviewer fee** from the owner
  (`approve` then `createBounty`).
- Tier descriptions are emitted in the creation event, not stored, to save gas
  **(Claude's call)**. The frontend reads them from the event.
- **Demo-friendly durations:** the bounds are deployment parameters (§4.11), so a demo
  deployment can allow periods of a few minutes and show the full lifecycle live.
- The bounty records its **creation block number**, so the frontend can fetch its
  `BountyCreated` event (tier descriptions) with a single narrow log query.

### 4.4 Reviewer seats (first come, first served)

- Any pool reviewer can take a free seat by locking the stake (`approve` then `joinBounty`),
  **only before the submission deadline**.
- When the last seat is filled, the bounty becomes **Active** and hunters can submit.
- While seats are not all filled:
  - a seated reviewer may **leave** (`leaveBounty`) and gets their stake back;
  - the owner may **cancel**: the owner gets reward + fee back, seated reviewers get
    their stake back.
- If the submission deadline passes with seats still empty, the bounty becomes
  finalizable **immediately** (no review period to wait for); `finalize` cancels it with
  the same refunds. Since nobody can join after the deadline, this outcome is fixed at the
  deadline and does not depend on who calls first.

### 4.5 Submissions

- Only while the bounty is Active and before the submission deadline.
- One submission per hunter per bounty, not editable **(Claude's call)**.
- A submission stores the **PR URL** and the **commit SHA** the hunter wants judged
  (frozen: later pushes to the PR do not count) **(Claude's call)**.
- Cap of **20 submissions per bounty** to bound gas and reviewer workload
  **(Claude's call)**.
- A commit SHA can be submitted only once per bounty (cheap on-chain duplicate check).
- **Hunter stake (anti-spam):** submitting locks the bounty's hunter stake
  (`approve` then `submit`). At closing, the hunter gets it back if their submission
  reached **tier 1 or more**, whether they won or not. A submission whose final score is
  **0** loses its stake, which is **burned** (§4.7). Burning — rather than paying it to
  reviewers — means reviewers never gain anything by scoring 0. With a minimum stake of 10%
  of the max reward, filling the 20 slots with junk to block real hunters would burn about
  twice the reward: never worth it.
- The frontend verifies the PR before letting the hunter submit (see §6.3.4); the
  contract does not.

### 4.6 Scoring

- Only the bounty's seated reviewers score; the owner has no say.
- A reviewer scores each submission once with a tier index `0..N`, any time from
  submission until the end of the review period. Scores are final.
- Scoring is **batched**: one transaction can score several submissions
  (`scoreSubmissions(id, subIds[], scores[])`), so a reviewer can clear a whole bounty
  at once.
- Scores are public as soon as they are cast (see §9 for the known limit).
- **Reviewer guidelines** (off-chain, shown in the scoring UI): judge the frozen commit;
  a PR that copies an earlier PR (check timestamps on GitHub) scores `0`.
- A submission's **final score** is the **median** of the reviewers' scores:
  - all seats scored → median of all scores;
  - at closing time, if only some reviewers scored it → median of the cast scores,
    taking the **lower middle** value when the count is even **(Claude's call)**;
  - no reviewer scored it → `0`.

### 4.7 Closing

**Early close (top tier reached).** When the last seated reviewer scores a submission
and its median equals the top tier, the bounty closes **in the same transaction**. The
**first submission to reach the top tier wins**, as in the original spec ("this hunter is
immediately paid"), even if an earlier submission would also have reached it later —
the "earliest submission" tie rule only applies at a normal close **(Claude's call)**.

- the hunter receives the max reward;
- every seated reviewer receives an equal share of the fee and gets their stake back
  (nobody is slashed, since the review period was cut short);
- every hunter (winner included) gets their stake back — the review was cut short, so
  no hunter is slashed either.

**Normal close.** Once `submission deadline + review period` has passed (or the
deadline alone, for a bounty still waiting for reviewers — §4.4), **anyone** can call
`finalize(bountyId)`. The keeper (§6.4) calls it automatically.

1. Each submission gets its final score (§4.6), from whatever scores were cast.
2. **Winner** = highest final score ≥ 1. Ties go to the **earliest** submission.
3. The winner receives that tier's reward; the owner gets `max reward − tier reward` back.
   No winner → the owner gets the whole max reward back.
4. **Participating reviewers** = reviewers who scored **every** submission.
   **No-shows** = seated reviewers who missed at least one.
   - Participating reviewers share the fee equally and get their stake back.
   - No-shows lose their whole stake; it is shared equally among participating reviewers.
   - No submissions at all → nobody had work: the fee goes back to the owner and all
     stakes are returned.
   - Submissions exist but **no** reviewer participated → the fee goes back to the owner
     and the slashed stakes are **burned**. They never go to hunters or to the owner, so
     nobody can profit from flooding a bounty with submissions to make reviewers miss
     some **(Claude's call)**.
5. **Hunter stakes:** a hunter gets their stake back if their final score is ≥ 1. A
   submission with final score 0 that was scored by a **majority of seats** (2 of 3,
   3 of 5) has its stake **burned**. A submission that fewer reviewers scored gets its
   stake back: the hunter is not punished for the reviewers' no-show **(Claude's call)**.
6. Rounding dust from equal splits goes to the owner **(Claude's call)**.

The minimum review period (§4.11) plus batched scoring make "too many submissions to
review in time" unrealistic, so all-or-nothing slashing stays fair.

**Invariant:** after the review period ends, no more scores are accepted. The result is
therefore fully determined at that moment, and **does not depend on when `finalize` is
called** (a late keeper changes nothing).

### 4.8 Money flows summary

Hunter stakes are not repeated in the table: at an early close every hunter gets their
stake back; at a normal close every hunter does too, **except** submissions with final
score 0 scored by a majority of seats, whose stakes are burned.

| Situation | Hunter(s) | Owner | Participating reviewers | No-show reviewers |
|---|---|---|---|---|
| Top tier reached (early close) | Winner: max reward | — | Fee share + stake | n/a (all get fee + stake) |
| Deadline, winner at tier *k* | Winner: reward(*k*) | Max − reward(*k*) | Fee share + stake + slashed share | Lose stake |
| Deadline, submissions but all score 0 | — | Max reward | Fee share + stake + slashed share | Lose stake |
| Deadline, no submissions | — | Max reward + fee | Stake back | Stake back |
| Submissions, no reviewer scored all of them | Winner (if any score ≥ 1 was cast): reward(*k*) | Max − reward(*k*) + fee | n/a | Lose stake (burned) |
| Cancelled (owner, or seats not filled at deadline) | — (cannot submit yet) | Max reward + fee | Stake back | Stake back |
| Reviewer leaves before seats fill | — | — | Leaving reviewer: stake back | — |

### 4.9 Reputation

The contract **does not store** reputation. It emits events; the frontend aggregates
them and computes ratings, so the formula can change without redeploying.

- **Reviewers** — bounties joined, submissions scored, no-shows (slashes), average
  distance between their score and the final (median) score.
- **Owners** — bounties created, paid out, refunded, cancelled (owners no longer score, so
  this is activity, not honesty).

Reviewer **trust score** (frontend formula, tunable) **(Claude's call)**:

```
noShowRate   = slashes / bountiesJoined
avgDeviation = mean(|reviewerScore − finalScore|)  over all their scores
trust        = 100 × (1 − noShowRate) × max(0, 1 − avgDeviation / 2)
badge        = "new" if bountiesJoined < 3, else green ≥ 75, orange ≥ 50, red < 50
```

Ratings are informative only: they never block an action.

### 4.10 Worked example

Ladder for "main screen loads in 10 s": tier 1 = < 5 s → 10 CHBT · tier 2 = < 3 s → 25 ·
tier 3 = < 2 s → 50 · tier 4 = < 1 s → **100 (max)**. Seats: 3 · fee: 15 ·
reviewer stake: 20 · hunter stake: 10 (the 10% minimum).
The owner locks **115 CHBT**; Alice, Bob and Carol lock **20** each; each hunter locks **10**.

**Scenario A — early close.** Dave's PR gets 4, 4, 3 → median 4 = top tier. In the
transaction of the third score: Dave +100 reward +10 stake back, Alice/Bob/Carol each +5
fee and +20 stake back. 185 in, 185 out.

**Scenario B — deadline.** Three PRs:

- Eve's PR gets 2, 2, 3 → median **2**.
- Frank's PR gets 1 (Alice) and 2 (Bob); Carol never scores it → median of two values,
  lower middle → **1**.
- Gina's PR is junk: 0, 0, 0 → median **0**, scored by all three seats.

After the review period, `finalize`:

| Who | Receives | Why |
|---|---|---|
| Eve | 25 + 10 = 35 | Winner, tier 2 + her stake back |
| Frank | 10 | Tier 1 reached: stake back |
| Gina | 0 | Final score 0, scored by a majority: her 10 are **burned** |
| Owner | 75 | 100 − 25 |
| Alice | 20 + 7.5 + 10 = 37.5 | Stake + half the fee + half Carol's stake |
| Bob | 37.5 | Same |
| Carol | 0 | No-show on Frank's PR: stake slashed |

205 in (115 + 60 + 30) = 195 paid out + 10 burned.

### 4.11 Protocol parameters (set at deployment)

Bounds are **constructor parameters** (immutable), so the test suite and the jury demo can
use short durations while a "realistic" deployment uses safe ones **(Claude's call)**.

| Parameter | Demo / tests | Realistic | Why |
|---|---|---|---|
| `minReviewPeriod` | 5 min | 3 days | Reviewers always have time to score late submissions |
| `maxReviewPeriod` | 1 day | 30 days | Bounds how long stakes stay locked |
| `maxSubmissionWindow` | 1 day | 60 days | Deadline ≤ now + window; bounds reviewer stakes locked while waiting |
| `maxSubmissions` | 20 | 20 | Bounds gas in `finalize` |
| `minHunterStakeBps` | 1000 (10%) | 1000 (10%) | Minimum hunter stake as a share of the max reward |

## 5. Functional diagrams

### 5.1 Use cases

```mermaid
flowchart LR
    Admin(["👤 Admin"])
    Owner(["👤 Bounty owner"])
    Reviewer(["👤 Reviewer"])
    Hunter(["👤 Hunter"])
    Keeper(["⚙️ Keeper / anyone"])

    subgraph dApp["Code Enhancement Bounty dApp"]
        UC1["Manage reviewer pool"]
        UC2["Set CHBT price / withdraw ETH"]
        UC3["Buy CHBT"]
        UC4["Create bounty"]
        UC5["Cancel bounty (seats not filled)"]
        UC6["Take a reviewer seat (stake)"]
        UC7["Score a submission"]
        UC8["Submit a PR"]
        UC9["Finalize an expired bounty"]
        UC10["Browse bounties & reputation"]
    end

    Admin --> UC1 & UC2
    Owner --> UC3 & UC4 & UC5
    Reviewer --> UC3 & UC6 & UC7
    Hunter --> UC8
    Keeper --> UC9
    Owner & Reviewer & Hunter --> UC10
```

### 5.2 Bounty lifecycle (state machine)

Only `WaitingReviewers`, `Active`, `Closed` and `Cancelled` are stored. The phases inside
`Active` are derived from the current time and need no transaction.

```mermaid
stateDiagram-v2
    [*] --> WaitingReviewers: createBounty (reward + fee locked)
    WaitingReviewers --> Active: last seat filled (joinBounty)
    WaitingReviewers --> Cancelled: owner cancels
    WaitingReviewers --> Cancelled: finalize after deadline, seats not filled

    state Active {
        [*] --> OpenForSubmissions
        OpenForSubmissions --> InReview: now ≥ submission deadline
        InReview --> AwaitingFinalization: now ≥ deadline + review period
    }

    Active --> Closed: top-tier median reached (early close)
    Active --> Closed: finalize (keeper or anyone)
    Closed --> [*]
    Cancelled --> [*]
```

### 5.3 From GitHub PR to contract calls (happy path, early close)

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner
    actor R as Reviewers (×3)
    actor H as Hunter
    participant GH as GitHub
    participant FE as Frontend
    participant T as CHBToken
    participant BM as BountyManager

    O->>GH: Open issue #35;42
    O->>FE: Fill bounty form
    FE->>GH: GET issue #35;42 (exists?)
    O->>T: approve(BM, 115)
    O->>BM: createBounty(...)
    BM->>T: transferFrom(owner, BM, 115)
    BM-->>FE: event BountyCreated (incl. tier descriptions)

    loop each reviewer
        R->>T: approve(BM, 20)
        R->>BM: joinBounty(id)
        BM->>T: transferFrom(reviewer, BM, 20)
    end
    BM-->>FE: event BountyActivated

    H->>GH: Fork, fix, open PR #35;57 ("Fixes #35;42" + wallet address)
    H->>FE: Paste PR URL
    FE->>GH: GET PR #35;57 (repo, issue ref, wallet, head SHA)
    H->>T: approve(BM, 5)
    H->>BM: submit(id, prUrl, commitSha)
    BM->>T: transferFrom(hunter, BM, 5)

    loop each reviewer
        R->>GH: Check out commit, measure, comment
        R->>BM: scoreSubmissions(id, subIds, scores) — PR gets 4
    end
    Note over BM: 3rd score → median = 4 = top tier
    BM->>T: transfer(winner, 100 + 5)
    BM->>T: transfer(each reviewer, 5 + 20)
    BM->>T: transfer(each other hunter, 5)
    BM-->>FE: event BountyClosed(winner, payout)
```

### 5.4 Automatic closing at the deadline

```mermaid
sequenceDiagram
    autonumber
    participant K as Closer (CRE workflow via adapter, or backup keeper)
    participant RPC as Sepolia RPC
    participant BM as BountyManager
    participant T as CHBToken

    K->>RPC: read bountyCount()
    K->>RPC: multicall isFinalizable(id) for open bounties
    RPC-->>K: [7, 12]
    loop each finalizable bounty
        K->>BM: finalize(id)
        BM->>BM: final scores, winner, participating reviewers
        BM->>T: transfer winner / owner / reviewers (bounded loops)
        BM-->>K: event BountyClosed
    end
    Note over K,BM: If a user already finalized it, the call reverts and the keeper skips it.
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
        TOK["CHBToken (ERC-20)"]
        SHOP["CHBTShop"]
        BM["BountyManager"]
    end

    subgraph GitHub
        REPO["Target repos<br/>(issues & PRs)"]
        GHA["GitHub Actions<br/>CI · deploy · keeper"]
    end

    RPC["RPC provider<br/>(Alchemy / Infura)"]
    ES["Etherscan<br/>(verification)"]

    U -->|HTTPS| FE
    U -->|sign txs| RPC
    FE -->|reads: views + events| RPC
    FE -->|REST API: issue / PR checks| REPO
    RPC --- TOK & SHOP & BM
    SHOP -->|mint| TOK
    BM -->|transferFrom / transfer| TOK
    GHA -->|deploy contracts, finalize| RPC
    GHA -->|verify source| ES
    GHA -->|deploy frontend| FE
```

### 6.2 Smart contracts

Three contracts, built on OpenZeppelin (ERC20, Ownable2Step, SafeERC20, ReentrancyGuard).
The interface below is a **suggestion**: names and exact signatures are the contract
author's choice. The frontend and keeper will be adapted to the final ABI.

```mermaid
classDiagram
    class CHBToken {
        <<ERC20Burnable>>
        +address minter
        +mint(to, amount) onlyMinter
    }
    class CHBTShop {
        <<Ownable2Step>>
        +uint256 tokensPerEth
        +buy() payable
        +setRate(tokensPerEth) onlyOwner
        +withdraw(to) onlyOwner
        «event» TokensPurchased
    }
    class BountyManager {
        <<Ownable2Step, ReentrancyGuard>>
        +addReviewer(addr) onlyOwner
        +removeReviewer(addr) onlyOwner
        +createBounty(params) returns id
        +cancelBounty(id)
        +joinBounty(id)
        +leaveBounty(id)
        +submit(id, prUrl, commitSha)
        +scoreSubmissions(id, subIds, scores)
        +finalize(id)
        +getBounty(id) view
        +getSubmissions(id) view
        +getScores(id, subId) view
        +isFinalizable(id) view
        +bountyCount() view
        +isReviewer(addr) view
    }
    CHBTShop --> CHBToken : mints
    BountyManager --> CHBToken : escrows & pays
```

**Suggested events** (they feed the frontend and the reputation system — index the
addresses so they can be filtered):

| Event | Key fields |
|---|---|
| `ReviewerAdded / ReviewerRemoved` | `reviewer` (indexed) |
| `BountyCreated` | `id` (indexed), `owner` (indexed), `issueUrl`, `category`, `tierRewards`, `tierDescriptions`, deadlines, seats, fee, reviewer stake, hunter stake |
| `ReviewerJoined` | `id` (indexed), `reviewer` (indexed) |
| `BountyActivated` | `id` (indexed) |
| `Submitted` | `id` (indexed), `subId`, `hunter` (indexed), `prUrl`, `commitSha` |
| `Scored` | `id` (indexed), `subId`, `reviewer` (indexed), `score` |
| `FinalScore` | `id` (indexed), `subId`, `score` |
| `ReviewerPaid` | `id` (indexed), `reviewer` (indexed), `amount` |
| `ReviewerSlashed` | `id` (indexed), `reviewer` (indexed), `amount` |
| `HunterStakeBurned` | `id` (indexed), `subId`, `hunter` (indexed), `amount` |
| `BountyClosed` | `id` (indexed), `winner` (indexed), `payout`, `ownerRefund`, `early` |
| `BountyCancelled` | `id` (indexed) |

**Design rules for gas and safety**

- All loops are bounded: ≤ 5 reviewers, ≤ 20 submissions, ≤ 5 tiers. Median of ≤ 5
  values = insertion sort in memory. Worst-case `finalize` ≈ 20 hunter refunds + 5
  reviewer payouts + owner refund ≈ 26 transfers — well within a block.
- No list of "active bounties" is needed on-chain: the keeper discovers expired
  bounties off-chain with view calls.
- Checks-effects-interactions + `nonReentrant` on functions that move tokens; mark the
  bounty `Closed` **before** transferring.
- Use `SafeERC20`. Since CHBT has no hooks, direct ("push") payouts in `finalize` are
  acceptable; a pull/claim pattern is listed as future work.
- `finalize` must never revert for a reason a participant controls (otherwise funds get
  stuck — anti-goal).
- Store timestamps and small numbers in packed types (`uint64`, `uint8`) inside the
  bounty struct, plus `createdAtBlock` (§4.3).
- `isFinalizable(id)` is true when `WaitingReviewers && now ≥ deadline` or
  `Active && now ≥ deadline + reviewPeriod`.
- CHBT is **burnable** (slashed stakes nobody earned are burned, §4.7).
- `renounceOwnership` is overridden to revert on the shop and the manager (otherwise shop
  ETH or the reviewer pool could be frozen forever).

**Deployment wiring** (the author picks the exact shape; the Ignition module follows):

- Every `Ownable` contract takes `initialOwner` = the author's own wallet (the admin). The
  CI deployer key only pays for deployment and holds no power afterwards.
- `BountyManager` takes the token address, the protocol parameters (§4.11) and an
  `initialReviewers[]` list, so every redeployment re-seeds the pool for the demo.
- Token ↔ shop: avoid a circular setup. One simple option is that the shop's constructor
  deploys the token and is its minter by construction.

**Interface freeze (end of week 1).** The author commits the Solidity **interfaces**
(`IBountyManager`, `ICHBTShop`: functions, structs, events). That is the contract between
the Solidity and the frontend: until then the frontend is built against a hand-written
TypeScript ABI matching this section; afterwards the ABI is generated from the compiled
artifacts. Any later interface change is announced so the frontend can follow.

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
| `/` | Bounty list | Filter by status & category, sort by reward / deadline |
| `/bounties/new` | Create bounty | Issue check, ladder editor, `approve` + `createBounty` |
| `/bounties/:id` | Bounty detail | Issue & ladder, timeline, reviewers with trust badges, submissions with scores. Role-aware actions: join (reviewer), submit (hunter), score (seated reviewer), cancel (owner), finalize (anyone, after review period) |
| `/shop` | Buy CHBT | Rate, balance, `buy` |
| `/profile/:address` | Profile | Reputation, bounties as owner / reviewer / hunter, "my pending reviews" |
| `/admin` | Admin (admin wallet only) | Add/remove reviewers, set rate, withdraw ETH |

#### 6.3.3 Module structure and data access

```mermaid
flowchart TB
    subgraph UI["UI layer"]
        Pages["pages/*"]
        Comp["components/* (BountyCard, LadderEditor, ScoreForm, TrustBadge…)"]
    end
    subgraph Hooks["Hooks layer"]
        HB["useBounties / useBounty"]
        HR["useReputation"]
        HG["useGithubPr / useGithubIssue"]
        HW["useBountyActions (writes)"]
    end
    subgraph Data["Data layer"]
        DC["contracts/ (ABIs + addresses per chain)"]
        DE["events/ (chunked getLogs + cache)"]
        DG["github/ (REST client + cache)"]
        DRep["reputation/ (pure functions, unit-tested)"]
    end
    Pages --> Comp
    Pages --> Hooks
    HB --> DC
    HB --> DE
    HR --> DE --> DRep
    HR --> DRep
    HG --> DG
    HW --> DC
```

- **Current state** (bounties, seats, submissions, scores) is read with **view functions**
  (batched via multicall).
- **History & reputation** come from **events** read with `getLogs` from the deployment
  block, in chunks sized to the RPC provider's range limit, cached in memory and
  incrementally refreshed. A hosted indexer (e.g. The Graph) is future work; the data
  layer isolates this so it can be swapped without touching pages.
- The RPC URL (with an API key) ends up in the public bundle: use a dedicated free key
  restricted to the Vercel domain.

#### 6.3.4 PR verification (frontend only)

Before enabling **Submit**, the frontend calls the public GitHub REST API:

1. The PR exists and its base repository is the bounty's repository.
2. The PR title or description references the bounty's issue (`#42` or the issue URL).
3. The PR description contains the hunter's connected wallet address.
4. It reads the PR's head commit SHA, which is sent with the submission.

If a check fails → submission blocked with an explanation. If GitHub is unreachable or
rate-limited (60 unauthenticated requests/hour/IP) → warning, and submission allowed as
"unverified". Reviewers see a **verified / unverified** badge on each submission.

To shrink the window in which someone could copy a public PR and submit it first, the UI
tells hunters to open the PR as a **draft**, submit on-chain right away, then mark it ready.

### 6.4 Automatic closing

> **Context.** Chainlink Automation was the first choice, but it has been **deprecated and
> its testnet service sunset (June 2026)**; Gelato Web3 Functions also shut down (March
> 2026). Chainlink's replacement is **CRE** (Chainlink Runtime Environment). Running a CRE
> workflow on Chainlink's network requires **deploy access**, approved by Chainlink on
> request — a CRE account alone only allows local simulation.

**Decided: CRE as the primary closer, GitHub Actions keeper as backup.** Three layers,
all safe to run together (whichever finalizes a bounty first wins; the others see
`isFinalizable == false` and skip it):

1. **`finalize(id)` is public and permissionless** (§4.7). This alone guarantees no bounty
   is ever stuck: the frontend shows a **Finalize** button on expired bounties.
2. **Primary: Chainlink CRE cron workflow.**

   ```mermaid
   sequenceDiagram
       participant W as CRE workflow (TypeScript, cron)
       participant BM as BountyManager
       participant F as KeystoneForwarder (Chainlink)
       participant A as FinalizerAdapter
       W->>BM: read bountyCount() + isFinalizable(id)
       W->>W: build report = list of finalizable ids
       W->>F: signed report (Chainlink network)
       F->>A: onReport(metadata, report)
       A->>A: require msg.sender == forwarder
       loop each id
           A->>BM: finalize(id) (try/catch, skip if already closed)
       end
   ```

   - **Workflow** (TypeScript, Claude): cron trigger (CRE allows intervals down to 30 s),
     reads the contract, sends a report only when there is something to close.
   - **`FinalizerAdapter`** (Solidity, author, ~30 lines): implements CRE's `IReceiver`
     (`onReport` + ERC-165), accepts reports only from the Sepolia `KeystoneForwarder`
     (optionally checks the workflow ID), and calls `finalize` for each ID inside
     `try/catch` so one failure never blocks the others.
   - **`BountyManager` does not change** — the adapter is just another caller of a
     permissionless function.
   - Fast enough to close a bounty **live during the jury demo**.
3. **Backup: GitHub Actions keeper** (`keeper.yml`, scheduled + manual trigger). A small
   TypeScript + viem script does the same scan and sends `finalize(id)` from a dedicated
   keeper wallet funded with a little Sepolia ETH.
   - Built first: it is small and guarantees closing works even if CRE access is late.
   - The keeper key has **no special power** (`finalize` is permissionless): if it
     leaked, an attacker could only spend its Sepolia ETH.
   - GitHub may delay or skip scheduled runs; by the invariant in §4.7 a delay never
     changes the outcome — but it is **not reliable enough for a live demo**. Without
     CRE, the demo shows the automatic early close plus the Finalize button / a manual
     keeper run.
   - Runs every 15 minutes (the repository is public, §6.5).

**Getting CRE deploy access** (project author, as early as possible): install the CRE CLI,
run `cre login`, then `cre whoami` (shows `Deploy Access: Not enabled`), then
`cre account access` and describe the use case. Approval arrives by email; no timing is
published. Everything can be developed and simulated (`cre workflow simulate`) meanwhile.

### 6.5 CI/CD (GitHub Actions)

```mermaid
flowchart LR
    subgraph PR["On pull request / push"]
        C1["contracts:<br/>install · compile · test · coverage"]
        C2["Slither static analysis"]
        F1["frontend:<br/>lint · typecheck · test · build"]
        P1["Vercel preview deploy<br/>(URL commented on PR)"]
    end
    subgraph Main["On push to main"]
        P2["Vercel production deploy"]
    end
    subgraph Manual["Manual trigger (approval required)"]
        D1["Ignition deploy to Sepolia<br/>+ Etherscan verify"]
        D2["Export addresses & ABIs<br/>→ frontend/src/contracts"]
        D3["Open PR 'Update Sepolia deployment'"]
    end
    subgraph Cron["Scheduled (backup closer)"]
        K1["Keeper: finalize expired bounties"]
    end
    C1 --> C2
    F1 --> P1
    D1 --> D2 --> D3 -->|merge| P2
```

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` | PR, push | **contracts:** `npm ci`, `hardhat compile`, `hardhat test` with coverage (Hardhat 3 built-in, node:test + viem) · **slither:** static analysis, fails on high severity (needs crytic-compile ≥ 0.4.0 for Hardhat 3) · **frontend:** lint, typecheck, Vitest, build. Path filters skip untouched parts. |
| `deploy-contracts.yml` | Manual (`workflow_dispatch`), GitHub Environment `sepolia` with required approval | `hardhat ignition deploy --network sepolia --verify` (deploys the adapter too), then export addresses + ABIs to the frontend and open a PR with the Ignition deployment files |
| `deploy-frontend.yml` | PR from a branch of this repo → preview; push to `main` → production | Vercel CLI: `vercel pull` · `vercel build` · `vercel deploy --prebuilt` |
| `keeper.yml` | `schedule` every 15 min + manual | Run the backup keeper script (§6.4) |

**The repository is public** (decided). That gives unlimited minutes on standard GitHub
runners and environment approval rules. It must be switched from private to public
**before** `keeper.yml` is enabled — on a private Free repo a 15-minute schedule (~2,900
runs/month) would exhaust the 2,000 free minutes and stop CI.

Public-repo hygiene:

- Secrets live only in GitHub/Vercel secrets, never in files; `.env*` is git-ignored.
- PRs from forks get no secrets: CI runs for them, but the preview deploy is skipped.
  `pull_request_target` is never used, so fork code never runs with secrets.
- Third-party actions are pinned to a commit SHA.

The CRE workflow is deployed from the author's machine with the CRE CLI (it needs the
author's CRE login), not from CI; CI only runs its unit tests.

**Why contracts are not deployed on every push:** each deployment creates new addresses
and an empty state (all bounties gone). Deploying is a deliberate, approved action; the
resulting addresses reach the frontend through a reviewed PR.

**Secrets**

| Where | Name | Purpose |
|---|---|---|
| GitHub (env `sepolia`) | `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY` | Deploy & verify (read by Hardhat `configVariable`s from env) |
| GitHub | `KEEPER_PRIVATE_KEY`, `SEPOLIA_RPC_URL` | Keeper |
| GitHub | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Frontend deploys |
| Vercel | `VITE_SEPOLIA_RPC_URL`, `VITE_WALLETCONNECT_PROJECT_ID` | Public frontend config |

Vercel's own Git auto-deploy is disabled so that all deploys go through the pipeline
(single source of truth); `vercel.json` rewrites all routes to `index.html` for the SPA.

### 6.6 Environments

| Environment | Chain | Used for |
|---|---|---|
| Local | Hardhat network (in-process / `hardhat node`) | Contract tests, local frontend dev |
| CI | Hardhat network | Automated tests |
| Preview | Sepolia (current deployment) | Vercel previews of frontend PRs |
| Production | Sepolia | Jury demo |

### 6.7 Repository layout

```
decentralized-bounty/
├── contracts/                  Hardhat 3 project (author)
│   ├── contracts/              CHBToken · CHBTShop · BountyManager · FinalizerAdapter
│   ├── test/                   node:test + viem tests (author)
│   ├── ignition/modules/       Deployment module (Claude)
│   ├── ignition/deployments/   Committed deployment records
│   └── hardhat.config.ts
├── frontend/                   React SPA (Claude)
│   ├── src/{pages,components,hooks,data,contracts}
│   └── vercel.json
├── automation/
│   ├── cre-workflow/           Chainlink CRE cron workflow (Claude)
│   └── keeper/                 Backup GitHub Actions keeper script (Claude)
├── scripts/                    export-abi.ts (Claude)
├── docs/ARCHITECTURE.md        This document
├── .github/workflows/          ci · deploy-contracts · deploy-frontend · keeper (Claude)
└── README.md
```

One `package.json` per folder, npm, Node 24 LTS (Hardhat 3 needs Node ≥ 22)
**(Claude's call)**.

## 7. Who builds what

| Part | Author | Claude's role |
|---|---|---|
| Solidity contracts, incl. `FinalizerAdapter` | **Project author** | Review for critical security & performance issues — never writes Solidity |
| Contract tests | **Project author** | Review |
| CRE deploy-access request, CRE workflow deployment | **Project author** (needs their Chainlink account) | Step-by-step instructions |
| Ignition deployment module, ABI export script | Claude | — |
| Frontend + frontend tests | Claude | — |
| CRE workflow + backup keeper script | Claude | — |
| CI/CD workflows | Claude | — |
| README + this document | Claude | Kept up to date |

## 8. Security & performance review checklist

What the contract review will look for:

- **Fund safety:** every path out of `WaitingReviewers` / `Active` ends in `Closed` or
  `Cancelled` with all tokens distributed; sum in == sum out + burned (the invariant tests should
  assert it); no double payment (status set before transfers).
- **Reentrancy & ordering:** CEI, `nonReentrant`, SafeERC20.
- **Access control:** admin-only functions, seat checks on `scoreSubmissions`, role
  exclusions (§3), only-owner cancel only in `WaitingReviewers`, `renounceOwnership`
  disabled, adapter accepts reports only from the forwarder.
- **Input validation:** ladder length 1–5, strictly increasing, all > 0; seats ∈ {3, 5};
  deadline and review period within the protocol bounds (§4.11); stakes and fee > 0;
  score ≤ N; one score per reviewer per submission; one submission per hunter; unique
  commit SHA; submission cap; no joining after the deadline; no scores after the review
  period.
- **Arithmetic:** equal-split rounding (dust to the owner), median with an even count,
  shop rate with 18 decimals.
- **DoS / gas:** bounded loops only; `finalize` cannot be blocked by a participant;
  packed storage; strings only where needed.
- **Time:** `block.timestamp` is fine at minute/day granularity.
- **Shop:** ETH withdrawal restricted, no stuck ETH, minting restricted to the shop.

## 9. Known limits & future work

| Limit | Mitigation now | Future work |
|---|---|---|
| Admin is a single trusted key (controls the pool and the shop) | Two-step ownership transfer | Multisig (e.g. Safe), governance |
| Scores are public when cast → later reviewers can copy | Median of 3–5 reduces impact; deviation shows in reputation | Commit-reveal scoring |
| A reviewer may collude with a hunter | Median; curated pool; seat by stake | Random seat assignment (Chainlink VRF), larger panels |
| Fresh wallets have a clean history | "New" badge instead of a good score | Identity / attestation |
| Closing depends on CRE deploy access, else a centralized GitHub job | `finalize` permissionless + Finalize button + backup keeper | — |
| A PR is public before it is submitted on-chain → someone could copy it and submit first | Draft-PR flow, unique commit SHA, reviewers score copies 0 | Commit-hash pre-registration |
| PR ↔ wallet link is checked off-chain only | Verified badge, reviewers double-check | Signed attestations, GitHub App |
| Events read directly from RPC (slow with many blocks) | Chunked reads + cache | Indexer (The Graph / Ponder) |
| RPC key visible in the frontend bundle | Domain-restricted free key | Backend proxy |
| wagmi 2 line no longer updated (RainbowKit has no wagmi 3 support yet) | Pinned versions, small wagmi surface behind hooks | Move to wagmi 3 when RainbowKit supports it |
| CHBT cannot be sold back for ETH | Reusable on the platform | Buy-back in the shop |
| A bounty owner could try to fill the 20 slots from throwaway wallets so real hunters can't submit | Minimum hunter stake (10% of max reward) burned for 0-score submissions: blocking costs ~2× the reward | Larger or dynamic submission caps |
| An honest hunter whose fix fails completely (score 0) loses their stake | Stake is small (≥ 10% of max reward, set by the owner); refunded if reviewers didn't score it | — |
| Push payouts in `finalize` | Plain ERC-20 without hooks | Pull/claim pattern |

## 10. Suggested schedule

| Week | Project author (Solidity) | Claude |
|---|---|---|
| Nov 6–15 | **Request CRE deploy access (day 1).** Commit interfaces (ABI freeze). CHBToken, CHBTShop, pool, `createBounty`, `joinBounty`, `leaveBounty`, `cancelBounty` + tests | Repo scaffold, `ci.yml`, frontend skeleton, wallet connect, Shop page |
| Nov 16–22 | `submit`, `scoreSubmissions`, median, early close, `finalize` + tests | Bounty list / detail / create, GitHub verification, backup keeper, contract review #1 |
| Nov 23–29 | `FinalizerAdapter`, edge cases, events, coverage | Scoring UI, profile & reputation, CRE workflow, deploy workflows, contract review #2 |
| Nov 30–Dec 6 | Fixes from review, trigger the Sepolia deploy workflow, deploy the CRE workflow | Frontend tests, Vercel production, end-to-end demo rehearsal |
| Dec 7–12 | Freeze | Docs final pass, buffer |

## 11. Decision log

**Decided by the project author**

- Reviewers form a **global pool** managed by the contract owner (admin).
- Reviewers take seats on a bounty **by staking CHBT, first come first served**.
- **Only reviewers score**; the bounty owner has no influence on the score.
- **Every participating reviewer earns a fee**; reviewer staking/fees are in version 1.
- **Hunters stake to submit** (anti-spam) and get the stake back at closing, win or lose,
  **unless their submission's final score is 0** — then the stake is burned. Minimum hunter
  stake: 10% of the max reward.
- CHBT is sold by a **fixed-price shop for Sepolia ETH**.
- Reputation is computed from **events**, not stored in the contract.
- Training-level simplicity: prefer simple mechanisms, list robust ones as future work.
- Hardhat 3 with viem (node:test).
- ~~Chainlink Automation for automatic closing~~ — service sunset. **Chainlink CRE
  workflow as primary closer, GitHub Actions keeper as backup** (§6.4). The author has a
  Chainlink account and requests CRE deploy access.
- The GitHub repository will be **public**.

**Claude's calls** (change any of them freely)

- Median of 3 or 5; lower middle when an even number of scores was cast; no score → 0.
- Fee paid regardless of outcome; slashing only for no-shows (not for disagreeing).
- Slashed stakes go to participating reviewers, or are **burned** if nobody participated
  (never to hunters or the owner, so flooding a bounty can't be profitable).
- A 0-score hunter stake is burned only if a majority of seats scored the submission;
  at an early close every hunter is refunded.
- Protocol bounds as constructor parameters (§4.11); batched scoring.
- Early close: the first submission to reach the top tier wins. Normal close: ties go to
  the earliest submission. Rounding dust goes to the owner.
- Joining only before the deadline; reviewers may leave before seats fill; an unfilled
  bounty is cancellable by anyone right after the deadline.
- One frozen submission per hunter (PR URL + commit SHA, unique per bounty); 20 max.
- Tier descriptions live in the creation event; bounties store their creation block.
- Admin = author's wallet via `initialOwner`, not the CI key; `renounceOwnership`
  disabled; initial reviewers seeded at deployment.
- Interface freeze at the end of week 1.
- Shop mints on purchase; no buy-back.
- Removing a reviewer from the pool only affects future bounties.
- Reviewer trust formula and badge thresholds (§4.9).
- Frontend stack (§6.3.1), GitHub-based PR verification and draft-PR flow (§6.3.4).
- Node 24, npm, one package per folder.
