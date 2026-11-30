# Bounty pages (list, bounty page, create) — design

Date: 2026-11-10 · Status: draft for approval · Parent design: [ARCHITECTURE.md](../../ARCHITECTURE.md) §6.3
· Previous slice: [shop page design](2026-11-08-shop-page-design.md)

## 1. Intent

The jury must be able to see the bounties on the platform and watch one being created, live,
during the exam (2026-12-12). The author asked for "the bounty submission and their display":
here, *submission* means **creating a bounty** (hunter submissions don't exist in the contract
yet). For each bounty the author wants **"everything concerning a bounty"**.

This slice replaces the "coming soon" home page with the bounty list, and adds a page per bounty
and a create page. It is built against the contract as it is today (see §4) and leaves room for
reviewers, submissions and locked rewards, which the author adds later.

The admin page (reviewer whitelist + shop withdrawal) was built just before this design, on the
same branch; it is not part of this document.

## 2. Goals, non-goals, anti-goals

**Goals**

- A public list of all bounties, newest first, with a state filter (author's request).
- A page per bounty showing everything the contract exposes about it, plus the issue title from
  GitHub.
- A create page that only sends `createBounty` when the contract will accept it, then shows the
  new bounty.
- Works on the local Hardhat chain now and on Sepolia once deployed.

**Non-goals (this slice)**

- Reviewer seats and hunter submissions: no list, count or placeholder until the contract has
  them (author: "both reviewers and submissions will be handled later"). The bounty page is
  where they will go.
- Bounty actions (join, submit, score, cancel, finalize).
- Sorting, search, and filters other than state.
- Approving / locking LINT on creation: the contract doesn't take the reward yet (§4).
- Bounty categories and tier descriptions (not in the contract).

**Anti-goals (a failure even if it works)**

- Showing a state that contradicts the chain, e.g. "open" for a cancelled bounty.
- Sending a `createBounty` the contract rejects for a reason the form could have caught
  (bad issue URL, ladder, deadline).
- Claiming the reward is locked or paid: today nothing is transferred.
- Any wallet address in a URL (existing rule).

## 3. What the user sees

Look and shell: unchanged from the shop slice (dev-terminal theme, header tabs, RainbowKit
button). The "bounties" tab is the home page.

### 3.1 Bounty list (`/`) — layout "short list + a page per bounty", decided by the author

- **Public:** no wallet needed to browse.
- **Header line:** "bounties · N", the **state filter**, and a **"create a bounty"** button
  (always visible; the create page asks to connect a wallet if needed).
- **State filter** (author's request): `all · reviewers join · open · ended · closed ·
  cancelled`, default `all`, with the count of each state. The choice is kept in the URL
  (`/?state=open`) so a reload or a shared link keeps it.
- **One row per bounty, newest first:**
  - `#id` and the **issue title** (from GitHub; `owner/repo#number` while loading or if GitHub
    can't be reached);
  - a **state badge**;
  - `owner/repo#number` · "up to **{tier 4} LINT**" · the **timing of the current phase**:
    "reviewers join until Dec 8", "41 days left" (open), "ended Jan 19" (ended), nothing for
    closed / cancelled;
  - the whole row links to `/bounties/{id}`.
- **Empty states:** "no bounties yet · create the first one" (link); with a filter: "no
  {state} bounties" + "show all".
- **Loading / error:** "loading bounties…"; "Couldn't load the bounties. Try again later."
- **Not deployed on the read chain:** "The contracts aren't deployed on {chain} yet."

### 3.2 Bounty page (`/bounties/{id}`)

- **Header:** `#id`, issue title, state badge.
- **Under it:** link to the GitHub issue ↗ · "by" the owner's address · "created" date.
- **Rewards:** the 4 tiers as a small table (tier 1 … tier 4 · max), in LINT.
- **Timeline:** a bar in two parts — *reviewers join* (creation → creation +
  `minDelayForReviewersRegistration`) then *open* (→ deadline) — with a "now" marker, both
  dates, and the time left in the current phase. Past the deadline: "ended {date}, waiting to
  be closed" (until the contract has a close function).
- **Unknown id** (not a positive whole number, or not created): "Bounty #{id} doesn't exist."
  with a link back to the list.
- Reviewer and submission sections come later, on this page.

### 3.3 Create page (`/bounties/new`) — deadline as a date, decided by the author

Wallet-only (same "connect your wallet" prompt as the shop and profile).

- **GitHub issue URL.** Accepted shape: `https://github.com/{owner}/{repo}/issues/{number}`
  (a trailing slash, `#…` or `?…` is ignored). Once the shape is valid, the page asks GitHub:
  - found and open → "✓ {title} · open issue";
  - not found, or it is a pull request → "No issue at this address." — **blocks** creation;
  - closed → "This issue is closed." — **blocks** creation;
  - GitHub unreachable or rate-limited → a warning "Couldn't check the issue on GitHub
    (limit of 60 checks per hour). You can still create the bounty." — **doesn't block**.
- **Rewards:** 4 fields in LINT (decimals accepted, comma or dot, at most 18 decimals). Rules
  checked as the user types, with the field's own message:
  - tier 1 above 0: "Tier 1 must be above 0";
  - each tier above the previous: "Tier 3 must be above tier 2".
  The user's LINT balance is shown for information only ("you have 1,000 LINT") — it does not
  block, since nothing is taken yet.
- **Deadline:** the browser's date-and-time picker (`datetime-local`, viewer's time zone). The
  earliest selectable moment is *now + `minDelayForReviewersRegistration` +
  `minDelayForOpenBounty` + 10 minutes*; earlier choices show "The deadline must be after
  {date} (at least {N} weeks from now)." No maximum (the contract has none).
- **Timeline preview** (once the deadline is valid): today → reviewers join until {date} →
  deadline {date}.
- **Create button** enabled only when the URL, the GitHub check (unless unreachable), the 4
  tiers and the deadline are all valid, the wallet is on a supported network, and no
  transaction is pending. Wrong network: "switch to {chain}" instead, as in the shop.
- **Sending:** `createBounty(issueUrl, [t1, t2, t3, t4], delay)` with `delay = deadline − now`
  in whole seconds, computed at the click (and re-checked against the minimum then).
- **Progress:** the same messages as the admin page (shared `TxStatus`): confirm in your
  wallet → transaction sent, waiting for the block → success / error in plain words. Contract
  errors get sentences: `IssueUrlRequired`, `MalformedRewardLadder`, `DeadlineTooShort`.
- **On success:** go to the new bounty's page (`/bounties/{id}`, id read from the receipt's
  `BountyCreated` event).

## 4. Constraints (facts)

**Contract today** (`BountyManager`, author's code, 2026-11-10):

- `createBounty(string issueUrl, uint256[4] rewardLadder, uint256 delay)` — anyone; requires a
  non-empty URL (`IssueUrlRequired`), `0 < t1 < t2 < t3 < t4` (`MalformedRewardLadder`),
  `delay ≥ minDelayForReviewersRegistration + minDelayForOpenBounty` (`DeadlineTooShort`).
  Stores `deadline = block.timestamp + delay`. **Takes no LINT.**
- `event BountyCreated(address indexed owner, uint256 indexed id, string issueUrl)`.
- `bountyCount()` (public); ids run `1..bountyCount`.
- `getBounty(id)` returns `{ state, bestScore, currentWinner, owner, rewardLadder[4], deadline }`;
  reverts `BountyNotFound` for 0 or an unknown id.
- `BountyState { ReviewersRegistration, Open, Closed, Cancelled }`. Nothing changes `state`
  after creation yet.
- `minDelayForReviewersRegistration` and `minDelayForOpenBounty`: public `uint24`, **4 weeks
  each, fixed in the code** → a bounty lasts at least 8 weeks.
- The issue URL and the creation time are **not** in storage: only in `BountyCreated` (and its
  block).
- **Rule decided by the author:** reviewer registration ends at *creation time +
  `minDelayForReviewersRegistration`*.

**Frontend already in place:** `useReadChain`, `getDeployment` (with `bountyManager` and
`bountyManagerDeployBlock`), chunked event reads (`blockRanges`, `LOG_CHUNK_SIZE`, fresh block
number with `cacheTime: 0`), `useTx` + `TxStatus`, `describeTxError`, `RequireWallet`,
`parseEthInput` (decimal input → 18-decimal units), `formatToken`, `formatDateTime`.

**GitHub REST API:** `GET https://api.github.com/repos/{owner}/{repo}/issues/{number}` works
without a token for public repos, **60 requests per hour per IP**. It also returns pull
requests (they carry a `pull_request` field) and closed issues (`state: "closed"`).

## 5. Claude's calls (change any of them)

- **Displayed state** (badge, filter): `Closed` / `Cancelled` from the contract win; otherwise
  the clock decides — before *creation + registration delay* → **reviewers join** (unless the
  contract says `Open`), before the deadline → **open**, after → **ended**. The stored `state`
  alone would show every bounty as "reviewers join" forever today.
- **"Now"** is the later of the browser's clock and the latest block's timestamp, refreshed
  every minute so countdowns and states move. The browser clock covers an idle local chain
  (its last block can be hours old); the block timestamp covers a local chain fast-forwarded
  for a demo (`evm_increaseTime`). The create page uses the same "now" for the minimum
  deadline and for `delay = deadline − now`, so the stored deadline matches the chosen date.
- **Private repositories** answer 404 to an unauthenticated request, so their issues count as
  "No issue at this address" and block creation: hunters couldn't see them either.
- **Reading the list:** `bountyCount`, then `getBounty(1..n)` in one multicall
  (`useReadContracts`), plus all `BountyCreated` events from `bountyManagerDeployBlock` in
  chunks (issue URL + creation block), plus one `getBlock` per creation block for its
  timestamp. The bounty page reuses the same data (cached), so opening it from the list is
  instant.
- **Issue titles:** fetched per issue with TanStack Query, cached for the session (no
  refetch), one request per bounty shown. No token.
- **Issue URL parsing** lives in one pure function used by the create page (validation) and the
  list (display `owner/repo#n`).
- **Token amounts** reuse `parseEthInput` (renamed to a token-neutral name) and `formatToken`.
- **10-minute margin** on the earliest deadline, so the transaction can't fall short of the
  minimum between the click and the block.
- **Routes:** `/` (list), `/bounties/new` (wallet-only), `/bounties/:id` (public). `new` is
  matched before `:id`.
- **No "approve" step and no balance check** until the contract locks rewards; the balance is
  only shown.
- **Errors:** `describeTxError` gains the three `createBounty` errors and `BountyNotFound`.

## 6. Left to the builder

- Component and hook split, file names, CSS details within the existing theme.
- Exact wording of minor labels and empty states.
- How the filter is drawn (chips or a select), as long as it is keyboard- and screen-reader-
  usable and shows the counts.

## 7. Prerequisites the author handles (Solidity)

- **Durations (decided by the author, 2026-11-10):** reviewers can register for at least 4
  weeks, then hunters have at least 4 weeks to submit, so a deadline is at least 8 weeks away.
  Fixed in the contract by design. For the exam (Dec 12), a bounty created on the final Sepolia
  deployment by about Nov 14 is open to submissions on the day; the deadline can't be reached
  in real time before January, so the later phases are shown on a local chain fast-forwarded in
  time (frontend README). The frontend reads both minimums from the contract.
- **Locked rewards, reviewers, submissions, state changes:** later. Each adds a section or a
  step to these pages (approve + lock on create; seats and submissions on the bounty page).
