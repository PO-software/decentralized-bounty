# Code Enhancement Bounty

**Get paid for fixing code — and paid more for fixing it better.**

A decentralized application on Ethereum (Sepolia) where project owners post bounties for
code improvements (performance, security, gas optimization, code quality…). Anyone can
submit a pull request; independent reviewers score it against a **reward ladder**; the
smart contract pays the best fix automatically. Rewards are paid in **CHBT** (Code
enHancement Bounty Token), an ERC-20 token sold at a fixed price for Sepolia ETH.

> Degree project for a Solidity / dApp development training course — hand-in December 2026.
> Full analysis and architecture: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## How it works

```mermaid
flowchart LR
    A["1 · Owner opens a GitHub issue<br/>and locks a CHBT reward ladder"] --> B["2 · Reviewers from the pool<br/>take seats by staking CHBT"]
    B --> C["3 · Hunters stake a little CHBT<br/>and submit their PR"]
    C --> D["4 · Reviewers score each PR<br/>final score = median"]
    D -->|"top tier reached"| E["💰 Hunter paid immediately"]
    D -->|"deadline + review period"| F["⏱️ Automatic closing:<br/>best PR paid its tier,<br/>rest refunded to owner"]
```

**Example.** The main screen of an app loads in 10 s. The owner creates a bounty:

| Score | Result | Reward |
|---|---|---|
| 4 | loading < 1 s | **100 CHBT (max)** |
| 3 | 1 s ≤ loading < 2 s | 50 CHBT |
| 2 | 2 s ≤ loading < 3 s | 25 CHBT |
| 1 | 3 s ≤ loading < 5 s | 10 CHBT |

A first hunter's PR gets a median score of 2: they are the current leader. A second
hunter's PR reaches 4: they are paid 100 CHBT at once and the bounty closes. Had nobody
reached tier 4, the leader would have received 25 CHBT after the deadline and the owner
75 CHBT back. Had nobody reached tier 1, the owner would have been fully refunded.

## Roles

| Role | Does |
|---|---|
| **Admin** | Manages the global reviewer pool and the CHBT shop |
| **Bounty owner** | Buys CHBT, creates bounties linked to GitHub issues |
| **Reviewer** | Stakes CHBT to take a seat on a bounty, scores PRs, earns a fee (loses the stake if they don't do the job) |
| **Hunter** | Stakes a little CHBT and submits a PR; earns the reward of the tier reached. The stake is refunded at closing, unless the PR scores 0 (then it is burned) |

Reviewer reputation (no-shows, distance from the median) is computed from on-chain
events and shown in the app.

## Architecture at a glance

```mermaid
flowchart LR
    User["Browser + wallet"] --> FE["React frontend<br/>(Vercel)"]
    FE --> SC["Smart contracts on Sepolia<br/>CHBToken · CHBTShop · BountyManager · FinalizerAdapter"]
    FE --> GH["GitHub API<br/>(issue & PR checks)"]
    CRE["Chainlink CRE<br/>closing workflow"] -->|finalize expired bounties| SC
    CI["GitHub Actions<br/>CI · deploy · backup keeper"] --> SC
    CI --> FE
```

| Layer | Technology |
|---|---|
| Smart contracts | Solidity, OpenZeppelin, Hardhat 3 (viem, node:test, Ignition) |
| Frontend | React, TypeScript, Vite, wagmi, viem, RainbowKit, Vitest |
| Automatic closing | Permissionless `finalize`, triggered by a Chainlink CRE workflow (GitHub Actions keeper as backup) |
| CI/CD | GitHub Actions (tests, coverage, Slither, Sepolia deploy, Vercel deploy) |
| Hosting | Sepolia (contracts), Vercel (frontend) |

## Repository layout

```
contracts/   Hardhat 3 project: Solidity contracts, tests, Ignition modules
frontend/    React single-page app (Vite, wagmi, RainbowKit)
automation/  Chainlink CRE workflow + backup keeper that close expired bounties
scripts/     export-abi.ts: contract ABIs + deployments → frontend/src/contracts
docs/        Analysis & architecture
.github/     CI/CD workflows
```

## Status

🚧 In progress — design in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

- **Frontend:** app shell, wallet connection, CHBT shop and purchase history on the
  profile page. Run it locally with [frontend/README.md](frontend/README.md).
- **Next:** bounty pages, CI/CD, Sepolia deployment.

## License

[MIT](LICENSE)
