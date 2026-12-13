# decentralized-bounty

[![CI](https://github.com/PO-software/decentralized-bounty/actions/workflows/ci.yml/badge.svg)](https://github.com/PO-software/decentralized-bounty/actions/workflows/ci.yml)

**Get paid for fixing code — and paid more for fixing it better.**

A decentralized application on Ethereum (Sepolia) where project owners post bounties for
code improvements (performance, security, gas optimization, code quality…). Anyone can
submit a pull request; independent reviewers score it against a **reward ladder**; the
smart contract pays the best fix automatically. Rewards are paid in **LINT** (Lint Token), an ERC-20
token sold at a fixed price for Sepolia ETH.

**▶ Live app: [decentralized-bounty.vercel.app](https://decentralized-bounty.vercel.app)**, on
Sepolia. Bounties can be browsed without a wallet; to take part, connect one holding a little
Sepolia ETH and buy LINT in the shop.

> Degree project for a Solidity / dApp development training course — hand-in December 2026.
> Full analysis and architecture: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## How it works

```mermaid
flowchart LR
    A["1 · Owner opens a GitHub issue<br/>and locks a LINT reward ladder"] --> B["2 · Reviewers from the pool<br/>take the free seats"]
    B --> C["3 · Hunters stake a little LINT<br/>and submit their PR"]
    C --> D["4 · Reviewers score each PR<br/>tier = what more than half the seats back"]
    D -->|"deadline + review period"| F["⏱️ Automatic closing:<br/>best PR wins its tier,<br/>everyone claims their share"]
```

**Example.** The main screen of an app loads in 10 s. The owner creates a bounty:

| Score | Result | Reward |
|---|---|---|
| 4 | loading < 1 s | **10,000 LINT (max)** |
| 3 | 1 s ≤ loading < 2 s | 5,000 LINT |
| 2 | 2 s ≤ loading < 3 s | 2,500 LINT |
| 1 | 3 s ≤ loading < 5 s | 1,000 LINT |

Three reviewers take a seat, each for a 100 LINT fee. A first hunter's PR reaches tier 2 (at
least two of the three seats score it 2 or more), a second hunter's PR reaches 4. After the review period the bounty closes: the second
hunter claims 10,000 LINT, both hunters their stake back, each reviewer their fee. Had nobody
reached tier 4, the first hunter would have claimed 2,500 LINT and the owner 7,500 LINT back.
Had nobody reached tier 1, the owner would have got the whole 10,000 LINT back. Had nobody
locked a commit by the deadline, the bounty would have been cancelled and the owner would have
got all 10,300 LINT back, fees included.

A bounty runs in three phases, each at least 4 weeks by default: reviewers join, hunters
submit until the deadline, then reviewers finish scoring.

## Roles

| Role | Does |
|---|---|
| **Admin** | Manages the global reviewer pool and the LINT shop (withdraws its ETH, can pause sales); can't be a reviewer, create bounties or submit fixes |
| **Bounty owner** | Buys LINT, creates bounties linked to GitHub issues (any wallet outside the admin's and the reviewer pool) |
| **Reviewer** | Vetted by the admin; takes a seat on a bounty (no LINT locked), scores PRs, earns a fee; can't create bounties or submit fixes while in the pool |
| **Hunter** | Stakes a little LINT and submits a PR; the best PR earns the reward of its tier. The stake comes back at closing, unless more than half of the seats score the PR 0 or the PR is never sent (then it is burned) |

## Architecture at a glance

```mermaid
flowchart LR
    User["Browser + wallet"] --> FE["React frontend<br/>(Vercel)"]
    FE --> SC["Smart contracts on Sepolia<br/>LintToken · Shop · BountyManager"]
    FE --> GH["GitHub API<br/>(issue & PR checks)"]
    KH["KeeperHub<br/>closing workflow"] -->|end submissions, close due bounties| SC
    CI["GitHub Actions<br/>CI · deploy"] --> SC
    CI --> FE
```

| Layer | Technology |
|---|---|
| Smart contracts | Solidity, OpenZeppelin, Hardhat 3 (viem, node:test, Ignition) |
| Frontend | React, TypeScript, Vite, wagmi, viem, RainbowKit, Vitest |
| Automatic closing | Permissionless `openReview` and `finalize`, called by a KeeperHub workflow (or anyone, from the app) |
| CI/CD | GitHub Actions (tests, coverage, gas report, Slither, Sepolia deploy, Vercel deploy) |
| Hosting | Sepolia (contracts), Vercel (frontend) |

## Repository layout

```
contracts/   Hardhat 3 project: Solidity contracts, tests, Ignition modules
frontend/    React single-page app (Vite, wagmi, RainbowKit)
scripts/     export-abi.ts: contract ABIs + deployments → frontend/src/contracts;
             gas-report.ts, coverage-report.ts: the tests' gas per function and coverage
             → the CI run's summary
automation/  keeperhub/: the KeeperHub workflow that closes bounties, and its setup notes
docs/        Analysis & architecture
.github/     CI/CD workflows
```

## CI/CD

| Workflow | When | What |
|---|---|---|
| [CI](.github/workflows/ci.yml) | Every push and pull request | The checks: contracts (build, tests, coverage and gas per function in the run's summary), Slither, frontend (lint, types, tests, build), `scripts/` tests; only the parts that changed. Nothing is deployed |
| [CI](.github/workflows/ci.yml), by hand on `main` (Actions → CI → Run workflow) | When you choose | Every check, then, if **Deploy the contracts too** is ticked, a fresh Ignition deploy on Sepolia after your approval (verified on the block explorers; the new addresses committed to `main` by the run), then the frontend's production deploy on Vercel. No previews |

Details in [ARCHITECTURE.md §6.5](docs/ARCHITECTURE.md). One-time setup by the repository owner:

1. Make the repository public (the approval gate needs it on a free account).
2. Settings → Environments: create `sepolia` with yourself as required reviewer, and add the
   secrets `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY` (the account of the first deploy),
   `ETHERSCAN_API_KEY`.
3. Vercel: a project with root directory `frontend`, its environment variables
   `VITE_SEPOLIA_RPC_URL` (a key restricted to the app's domain) and
   `VITE_WALLETCONNECT_PROJECT_ID`, and an access token; repository secrets `VERCEL_TOKEN`,
   `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

## Status

🚧 In progress — design in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (§10 tracks where
things stand).

- **Contracts:** LINT and its shop; the reviewer pool and the bounty rules (admin); creating a
  bounty, taking a reviewer seat, submitting a fix in two steps (lock the commit, then send the
  pull request), scoring it (the tier more than half of the seats back, with the winner kept at
  each score), the closing (`openReview`, `finalize`, with the result and the burned stakes;
  a bounty whose seats never filled, or that got no commit by its deadline, is cancelled and
  its owner takes everything back), a cap of submissions per bounty, and the claims of the hunters, reviewers and owner. The admin
  and the pool's reviewers can't create bounties or submit fixes, the admin can pause LINT
  sales, and neither contract can lose its admin. 308 tests (100% of lines), NatSpec on every
  contract. See [contracts/README.md](contracts/README.md).
- **Frontend:** a home page that introduces the app, the bounty list, a page per bounty (join as a reviewer, submit a fix, checked
  on GitHub, score it as a seated reviewer with every score shown live, close it once due, see
  the result and claim your share), bounty creation with an
  interactive schedule, the LINT shop, the profile (what's left to claim, the LINT history) and the
  admin page (reviewers, bounty rules, the shop's ETH and pause). Actions a wallet's role rules
  out are hidden, with the reason. Run it locally with [frontend/README.md](frontend/README.md).
- **Closing:** a KeeperHub workflow (its definition in
  [automation/keeperhub/](automation/keeperhub/)), and the app's close button.
- **CI/CD:** one workflow: the checks on every push and pull request; deploys by hand from
  `main` (the contracts on Sepolia if ticked, then the frontend, live at
  https://decentralized-bounty.vercel.app).
- **Dropped** (known limits, ARCHITECTURE §9): reviewer reputation, leaving a seat,
  cancelling by the owner, batched scoring and upper bounds on the durations.
- **Next:** testing the KeeperHub workflow's whole path on Sepolia (open the review, then
  close); its cancel path is checked, and it runs on the current deployment.

## License

[MIT](LICENSE)
