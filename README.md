# Code Enhancement Bounty

[![CI](https://github.com/PO-software/decentralized-bounty/actions/workflows/ci.yml/badge.svg)](https://github.com/PO-software/decentralized-bounty/actions/workflows/ci.yml)

**Get paid for fixing code — and paid more for fixing it better.**

A decentralized application on Ethereum (Sepolia) where project owners post bounties for
code improvements (performance, security, gas optimization, code quality…). Anyone can
submit a pull request; independent reviewers score it against a **reward ladder**; the
smart contract pays the best fix automatically. Rewards are paid in **LINT** (Lint Token), an ERC-20
token sold at a fixed price for Sepolia ETH.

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
Had nobody reached tier 1, the owner would have got the whole 10,000 LINT back.

A bounty runs in three phases, each at least 4 weeks by default: reviewers join, hunters
submit until the deadline, then reviewers finish scoring.

## Roles

| Role | Does |
|---|---|
| **Admin** | Manages the global reviewer pool and the LINT shop |
| **Bounty owner** | Buys LINT, creates bounties linked to GitHub issues |
| **Reviewer** | Vetted by the admin; takes a seat on a bounty (no LINT locked), scores PRs, earns a fee |
| **Hunter** | Stakes a little LINT and submits a PR; the best PR earns the reward of its tier. The stake comes back at closing, unless more than half of the seats score the PR 0 or the PR is never sent (then it is burned) |

Reviewer reputation (submissions missed, distance from the final tier) is computed from on-chain
events and shown in the app.

## Architecture at a glance

```mermaid
flowchart LR
    User["Browser + wallet"] --> FE["React frontend<br/>(Vercel)"]
    FE --> SC["Smart contracts on Sepolia<br/>LintToken · Shop · BountyManager"]
    FE --> GH["GitHub API<br/>(issue & PR checks)"]
    KH["KeeperHub<br/>closing workflow"] -->|finalize expired bounties| SC
    CI["GitHub Actions<br/>CI · deploy · backup keeper"] --> SC
    CI --> FE
```

| Layer | Technology |
|---|---|
| Smart contracts | Solidity, OpenZeppelin, Hardhat 3 (viem, node:test, Ignition) |
| Frontend | React, TypeScript, Vite, wagmi, viem, RainbowKit, Vitest |
| Automatic closing | Permissionless `finalize`, triggered by a KeeperHub workflow (GitHub Actions keeper as backup) |
| CI/CD | GitHub Actions (tests, coverage, Slither, Sepolia deploy, Vercel deploy) |
| Hosting | Sepolia (contracts), Vercel (frontend) |

## Repository layout

```
contracts/   Hardhat 3 project: Solidity contracts, tests, Ignition modules
frontend/    React single-page app (Vite, wagmi, RainbowKit)
scripts/     export-abi.ts: contract ABIs + deployments → frontend/src/contracts
docs/        Analysis & architecture, design notes
automation/  keeper/: backup keeper that closes due bounties (KeeperHub is the primary closer)
.github/     CI/CD workflows
```

## CI/CD

| Workflow | When | What |
|---|---|---|
| [CI](.github/workflows/ci.yml) | Every push and pull request | Contracts (build, tests, coverage), Slither, frontend (lint, types, tests, build), backup keeper (types, tests), `scripts/` tests; only the parts that changed |
| [Deploy contracts](.github/workflows/deploy-contracts.yml) | By hand, after approval | Ignition deploy on Sepolia, verification on the block explorers (a failure there only warns), then a PR with the new addresses. Tick **Fresh deployment** to redeploy everything |
| [Deploy frontend](.github/workflows/deploy-frontend.yml) | Pull requests / push to `main` | Vercel preview (URL commented on the PR) / production |
| [Backup keeper](.github/workflows/keeper.yml) | Every 15 min (when switched on) + by hand | Closes due bounties if KeeperHub hasn't |

Details in [ARCHITECTURE.md §6.5](docs/ARCHITECTURE.md). One-time setup by the repository owner:

1. Make the repository public (the approval gate and the keeper's schedule need it on a free
   account).
2. Settings → Environments: create `sepolia` with yourself as required reviewer, and add the
   secrets `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`.
3. Settings → Actions → General: allow GitHub Actions to create pull requests.
4. A keeper wallet with a little Sepolia ETH: repository secrets `KEEPER_PRIVATE_KEY` and
   `SEPOLIA_RPC_URL`.
5. Vercel: a project with root directory `frontend`, its environment variables
   `VITE_SEPOLIA_RPC_URL` (a key restricted to the app's domain) and
   `VITE_WALLETCONNECT_PROJECT_ID`, and an access token; repository secrets `VERCEL_TOKEN`,
   `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.
6. Once the repository is public: repository variable `KEEPER_SCHEDULE` = `on`.

## Status

🚧 In progress — design in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (§10 tracks where
things stand).

- **Contracts:** LINT and its shop; the reviewer pool and the bounty rules (admin); creating a
  bounty, taking a reviewer seat, submitting a fix in two steps (lock the commit, then send the
  pull request), scoring it (the tier more than half of the seats back, with the winner kept at
  each score), the closing (`openReview`, `finalize`, with the result and the burned stakes),
  a cap of submissions per bounty, and the claims of the hunters, reviewers and owner. 276
  tests. See [contracts/README.md](contracts/README.md).
- **Frontend:** the bounty list, a page per bounty (join as a reviewer, submit a fix, checked
  on GitHub, close it once due, see the result and claim your share), bounty creation with an
  interactive schedule, the LINT shop, the profile (what's left to claim, the LINT history) and the
  admin page. Run it locally with [frontend/README.md](frontend/README.md).
- **Closing:** a KeeperHub workflow (tested on Sepolia) and a backup keeper in GitHub Actions.
- **CI/CD:** the workflows above; the GitHub and Vercel setup is still to do.
- **Next:** the scoring page, leaving and cancelling, reputation, the Vercel deployment.

## License

[MIT](LICENSE)
