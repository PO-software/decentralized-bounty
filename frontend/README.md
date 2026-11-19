# Frontend

React single-page app for Code Enhancement Bounty: the bounty list (state filter), a page per
bounty (with joining as a reviewer and submitting a fix), bounty creation, the LINT shop, the profile (balance and
purchases) and the admin page (reviewers, bounty rules, shop withdrawal).

Stack: Vite, React, TypeScript, wagmi 2 + viem, RainbowKit, TanStack Query, React Router,
Vitest + React Testing Library. Design: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) §6.3,
[the shop page design](../docs/superpowers/specs/2026-11-08-shop-page-design.md) and
[the bounty pages design](../docs/superpowers/specs/2026-11-10-bounty-pages-design.md).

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
wallet needs that much LINT: buy some in the shop first (1 ETH = 1,000 LINT). The wallet then
asks for two confirmations: approve the amount on the token, then create the bounty (only the
second one when an earlier approval still covers it).

### Joining a bounty locally

A wallet can take a reviewer seat once the admin (account #1) has added it on the admin page,
while the bounty is in *reviewers join*. Joining locks the bounty's reviewer stake (50 LINT by
default), so buy LINT in the shop first. The wallet asks for two confirmations, like creating a
bounty: approve the stake, then join. The bounty's owner can't take a seat. When the last seat
is taken, the bounty opens right away.

### Submitting a fix locally

Once every reviewer seat is taken, the bounty is open and a hunter (not its owner, not one of
its reviewers) can submit a pull request on the bounty's repository. The app checks it on
GitHub: it must reference the issue and hold the hunter's wallet address in its description.
A local bounty on a made-up issue can't pass that check; use a real repository where you can
open a pull request. Submitting locks the bounty's hunter stake (50 LINT by default): approve,
then submit.

### Seeing the bounty phases locally

A bounty stays in *reviewers join* until its last seat is taken or the registration end stored
in it when it was created (creation + `minDelayForReviewersRegistration`, 4 weeks by default),
then is *open* until its deadline. The admin can change the delay later; existing bounties keep their dates. To jump
ahead on the local chain, move its
clock and mine a block; the open pages pick it up within a minute (or reload):

```bash
curl -s -H 'content-type: application/json' 127.0.0.1:8545 \
  -d '{"jsonrpc":"2.0","id":1,"method":"evm_increaseTime","params":[2422800]}'   # 4 weeks + 1 hour
curl -s -H 'content-type: application/json' 127.0.0.1:8545 \
  -d '{"jsonrpc":"2.0","id":2,"method":"evm_mine","params":[]}'
```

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
  lib/         pure logic: amounts, reward ladders, deadlines, bounty phases, issue and pull
               request URLs, the GitHub checks (issue, pull request), formatting, errors,
               explorer links, event reads (purchases, reviewers, bounties, submissions)
  hooks/       wagmi / TanStack Query access: useReadChain, useShopReads, useBuyTokens,
               useTokenBalance, usePurchases, useTx, useAdmin, useAdminActions, useReviewers,
               useBounties, useBountyRules, useBountyReviewers, useChainNow, useIssue,
               useLintApproval, useCreateBounty, useJoinBounty, useSubmissions, usePull,
               useSubmitFix
  pages/       BountyListPage (/), BountyPage (/bounties/:id), CreateBountyPage (/bounties/new),
               ShopPage, ProfilePage, AdminPage
  components/  AppShell (top bar + routes outlet), RequireWallet, TxStatus, PhaseBadge,
               IssueTitle, BountyTimeline, ReviewerSeats (who joined + the join action),
               Submissions (the list, checked on GitHub + the submit form)
  styles/      design tokens + global styles (dark "dev terminal" look)
```
