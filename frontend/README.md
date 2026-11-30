# Frontend

React single-page app for Code Enhancement Bounty: the bounty list (phase filter), a page per
bounty (with joining as a reviewer and submitting a fix), bounty creation (with an interactive
schedule), the LINT shop, the profile (balance, what's left to claim, the LINT history; the balance also in the header) and the admin page (reviewers,
bounty rules, shop withdrawal).

Stack: Vite, React, TypeScript, wagmi 2 + viem, RainbowKit, TanStack Query, React Router,
Vitest + React Testing Library. Design: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) §6.3,
[the shop page design](../docs/superpowers/specs/2026-11-08-shop-page-design.md) and
[the bounty pages design](../docs/superpowers/specs/2026-11-10-bounty-pages-design.md) and
[the schedule design](../docs/superpowers/specs/2026-11-19-bounty-schedule-design.md).

## Prerequisites

- Node ≥ 22.18 (the export script runs TypeScript natively) and **pnpm ≥ 12.16**. npm is refused
  in `frontend/` and `contracts/` (`devEngines` in their `package.json`).
- MetaMask (or another browser wallet) for buying.

## Configuration

Copy `.env.example` to `.env.local`. Both values are **public**: they end up in the
JavaScript bundle. Leave them empty for local development.

| Variable | Needed for |
|---|---|
| `VITE_SEPOLIA_RPC_URL` | Sepolia reads (falls back to a public RPC when empty) |
| `VITE_WALLETCONNECT_PROJECT_ID` | Mobile / QR wallets. Without it only browser wallets are offered |

## Run against a local chain

Development builds also support the local Hardhat chain (31337), which is the default
there. Use three terminals:

```bash
# 1. Local chain (from contracts/). It prints 20 test accounts with their private keys.
pnpm hardhat node

# 2. Deploy, then export the ABIs and addresses to frontend/src/contracts (from the repo root).
#    The parameters file sets the admin (initial owner) of Shop and BountyManager:
#    test account #1, while account #0 only pays the deploy gas.
(cd contracts && pnpm hardhat ignition deploy --network localhost --reset --build-profile default \
  --parameters ignition/parameters/localhost.json ignition/modules/BountyManager.ts)
node scripts/export-abi.ts

# 3. The app (from frontend/), then open http://localhost:5173
pnpm install
pnpm dev
```

`--reset` is needed after **every** node restart: the node forgets its chain, while
Ignition's journal in `contracts/ignition/deployments/chain-31337` still remembers the old
deployment. That folder is git-ignored.

`--build-profile default` compiles like `pnpm hardhat build`. Without it, Ignition uses the
`production` profile, which compiles each file on its own; the struct-only files (`Bounty.sol`,
`Submission.sol`) then get build files without contracts, and the next `pnpm hardhat node`
fails with *Failed to parse build info: missing field `contracts`*. If that happens, run
`pnpm hardhat clean && pnpm hardhat build` in `contracts/`, then start the node again.

### MetaMask on the local chain

1. Add a network: RPC URL `http://127.0.0.1:8545`, chain ID `31337`, currency `ETH`.
2. Import **Account #1** from the list `pnpm hardhat node` printed. It is also the local
   admin (owner) of the shop, so it can withdraw the shop's ETH; account #0 only deployed. These keys are public test keys: never send real funds to them, and never
   import a real key into a development setup.
3. After restarting the node, clear MetaMask's activity for that account
   (Settings → Advanced → Clear activity tab data), otherwise it reuses stale nonces.

### Creating a bounty locally

Creating a bounty locks its max reward plus one fee per reviewer in the bounty manager, so the
wallet needs that much LINT: buy some in the shop first (1 ETH = 1,000 LINT). With the default
rules the fee is at least 100 LINT per reviewer, so a 10,000 LINT bounty with 3 reviewers locks
10,300 LINT (10.3 ETH).

The schedule starts at the admin's minimums (4 weeks of submissions after the 4 weeks of
reviewer registration, then 4 weeks of review). Change a phase with its length buttons or its
date picker; the page sends the two lengths, in whole days. The wallet then asks for two
confirmations: approve the amount on the token, then create the bounty (only the second one when
an earlier approval still covers it).

### Joining a bounty locally

A wallet can take a reviewer seat once the admin (account #1) has added it on the admin page,
while the bounty is in *reviewers join*: the contract refuses reviewers after the registration
end. Joining locks no LINT, so it is a single confirmation in the wallet. The bounty's owner
can't take a seat. When the last seat is taken, the bounty opens right away.

### Submitting a fix locally

Once every reviewer seat is taken, the bounty is open and a hunter (not its owner, not one of
its reviewers) submits a fix in two steps, both before the deadline:

1. **Lock the commit.** Commit the fix but don't push it yet, and paste its hash
   (`git rev-parse HEAD`). The app sends only a hash of the commit and the wallet, and locks the
   bounty's hunter stake (50 LINT by default): approve, then lock. The receipt gives the
   submission's id.
2. **Send the pull request.** Push, open the pull request on the bounty's repository and paste
   its address. The app checks it on GitHub (it must reference the issue and hold the hunter's
   wallet address in its description), then simulates `submit` to make sure its latest commit is
   the locked one. One transaction, no stake.

Step 2 comes back after a reload or on another device: it is rebuilt from the events. The
browser remembers the locked commit, to name it and to send it when GitHub can't be reached.
A local bounty on a made-up issue can't pass the GitHub check; use a real repository where you
can open a pull request.

### Scoring a submission locally

Connect one of the bounty's seated reviewers. Under each sent pull request it hasn't scored, the
bounty page shows a picker from the moment the pull request is sent until the review end: pick a
score from 0 to 4 (each choice shows its reward; 0 burns the hunter's stake if most seats agree),
then **Score #n: s — final** sends `review`. A score can't be changed. Every row shows its
scoring to everyone, live: `scored 2/3 · 4, 3 · tier 3 · leading`, where the tier is the highest
one that more than half of the seats scored at or above.

### Seeing the bounty phases locally

Each bounty stores three dates when it is created; the admin can change the rules later, but
existing bounties keep their dates. With the default rules:

| Phase | Until | |
|---|---|---|
| *reviewers join* | the last seat is taken, or the registration end (creation + 4 weeks) | a bounty still missing reviewers at the registration end shows as *ended*: it can't open any more |
| *open* | the deadline (registration end + the submission period, ≥ 4 weeks) | hunters submit |
| *in review* | the review end (deadline + the review period, ≥ 4 weeks) | reviewers finish scoring |
| *ended* | it is closed (or cancelled, for a bounty whose seats never filled) | anyone can close it from its page, or KeeperHub does |

To jump ahead on the local chain, move its clock and mine a block; the open pages pick it up
within a minute (or reload):

```bash
curl -s -H 'content-type: application/json' 127.0.0.1:8545 \
  -d '{"jsonrpc":"2.0","id":1,"method":"evm_increaseTime","params":[2422800]}'   # 4 weeks + 1 hour
curl -s -H 'content-type: application/json' 127.0.0.1:8545 \
  -d '{"jsonrpc":"2.0","id":2,"method":"evm_mine","params":[]}'
```

Run it once to pass the registration end, twice to pass a 4-week deadline, three times to pass a
4-week review.

### Closing a bounty and claiming locally

Once a bounty is due, its page offers the next step to any connected wallet: **End
submissions** after the deadline (`openReview`), then **Close this bounty** after the review end
(`finalize`; for a bounty whose seats never filled, closing cancels it). KeeperHub does the same
automatically once it is set up.

A closed or cancelled bounty shows its result, and the connected wallet's share with a **Claim**
button: the winner's reward and stake, another hunter's stake, a reviewer's fee, or what comes
back to the owner. The app asks the contract first with a dry run, so it only offers a claim the
contract would pay; a burned stake or a share already claimed says so instead. The profile's
**To claim** list gathers every share left to claim across bounties.

The app's "now" is the later of the browser clock and the latest block, so phases follow the
fast-forwarded chain. Issue titles come from GitHub's public API (60 requests per hour per IP,
no token); when it can't be reached, the app shows `owner/repo#number` instead.

## Scripts

| Command | Does |
|---|---|
| `pnpm dev` | Dev server with hot reload |
| `pnpm test` | Vitest (jsdom) |
| `pnpm typecheck` | `tsc -b` |
| `pnpm lint` | oxlint |
| `pnpm build` | Typecheck + production build into `dist/` (Sepolia only) |

From the repo root, `node --test scripts/` runs the export script's tests.

## Layout

```
src/
  contracts/   generated ABIs + per-chain addresses (scripts/export-abi.ts), getDeployment()
  lib/         pure logic: amounts, reward ladders, bounty rules, the schedule (lengths, bar,
               date pickers), bounty phases, issue and pull request URLs, the GitHub checks
               (issue, pull request), formatting, errors, explorer links, event reads
               (purchases, reviewers, bounties, submissions, the wallet's history), the
               commitment hash, copies, the remembered locked commit, the simulated submit,
               the scores (the contract's tier and burn rules), the claims (amounts, dry runs)
               and the closing step
  hooks/       wagmi / TanStack Query access: useReadChain, useEvents (the shared event
               scan), useShopReads, useBuyTokens,
               useTokenBalance, useHistory, useTx, useAdmin, useAdminActions, useReviewers,
               useBounties, useBountyRules, useBountyReviewers, useChainNow, useIssue,
               useLintApproval, useCreateBounty, useJoinBounty, useSubmissions, usePull,
               useSubmitFix (lock, then send), useCommitCheck (simulated submit), useScore,
               useShare, useMyShares, useClaim, useCloseBounty
  pages/       BountyListPage (/), BountyPage (/bounties/:id), CreateBountyPage (/bounties/new),
               ShopPage, ProfilePage, AdminPage
  components/  AppShell (top bar + routes outlet), RequireWallet, TxStatus, PhaseBadge,
               IssueTitle, BountyTimeline (a bounty's phases), BountySchedule (the create
               page's timeline, length buttons and date pickers), ReviewerSeats (who joined +
               the join action), Submissions (the list by id, checked on GitHub, copies
               flagged), Scoring (a submission's score line and the reviewer's score picker),
               SubmitFix (step 1: lock the commit, step 2: send the pull request),
               BountyOutcome (the next closing step, the result and your share), ClaimButton
  styles/      design tokens + global styles (dark "dev terminal" look)
```
