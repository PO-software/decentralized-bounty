# CI/CD design

Date: 2026-11-30 · Status: approved by the author · Branch: `feat/ci-cd` (from `chore/pnpm`)

The pipeline described in [ARCHITECTURE.md §6.5](../../ARCHITECTURE.md), built as GitHub
Actions workflows. This document records what the author decided and the calls Claude made
on top of §6.5; §6.5 stays the reference for the overall picture.

## Intent

CI/CD is part of the training project's deliverables (Claude's share, see the division of
labour in ARCHITECTURE.md §7). It must:

- check every change automatically (contracts and frontend), so a broken commit is visible
  before review;
- deploy the contracts to Sepolia only on purpose, with the author's approval, and get the
  new addresses into the frontend through a reviewed PR;
- deploy the frontend to Vercel (preview per PR, production from `main`);
- keep a backup closer that does not depend on KeeperHub.

## Goals

1. `ci.yml`: on pull requests and pushes, run what changed:
   - contracts: install, build, tests with coverage;
   - Slither static analysis, failing on high-severity findings;
   - frontend: lint, type-check, tests, build.
2. `deploy-contracts.yml`: manual run, gated by the `sepolia` GitHub Environment (required
   reviewer: the author). Ignition deploy + Etherscan verify, ABI/address export to the
   frontend, then a PR with the deployment files.
3. `deploy-frontend.yml`: Vercel CLI; a preview for each PR from a branch of this repo (URL
   commented on the PR), production on push to `main`.
4. `keeper.yml`: every 15 minutes + manual run; a small script calls `openReview` then
   `finalize` while `nextReviewable()` / `nextFinalizable()` return an id.

## Non-goals

- No automatic contract deploy on push (each deploy means new addresses and empty state).
- No KeeperHub configuration in CI: the workflow lives in the author's KeeperHub account.
- No end-to-end browser tests, no coverage minimum, no gating on medium/low Slither findings.

## Anti-goals (failure even if it "works")

- A secret reachable from a fork's code (`pull_request_target` is never used; fork PRs get
  no preview deploy).
- One click wiping the live deployment by accident.
- The keeper's schedule using up the free Actions minutes while the repo is still private.

## Constraints

- **pnpm only** (`devEngines` refuses npm; `npx` is replaced by `pnpm exec` / `pnpm dlx`).
  Each folder has its own `package.json` and lockfile (`contracts/`, `frontend/`, and the
  new `automation/keeper/`); there is no root workspace.
- Node 24 LTS in CI (Hardhat 3 needs ≥ 22; `scripts/export-abi.ts` runs as native
  TypeScript, which needs ≥ 22.18). pnpm 12.16.1 (the `devEngines` minimum).
- Hardhat reads its config variables (`SEPOLIA_RPC_URL`, `SEPOLIA_PRIVATE_KEY`,
  `ETHERSCAN_API_KEY`) from the keystore locally and from environment variables in CI.
- **The repository is private today.** ARCHITECTURE.md decided to make it public. Until
  then, on a free GitHub account, environment approval rules are unavailable and a
  15-minute schedule would exhaust the 2,000 free minutes. Everything is built now; the
  approval gate and the keeper only take effect once the repo is public.
- Scheduled workflows run only from the default branch (`main`), which is behind
  `chore/pnpm`: the keeper starts once this work reaches `main`.

## Approaches considered

- **Contract deploy, always `--reset`** (first proposal): simple, but one accidental run
  replaces the live contracts (new addresses, all bounties gone) and a half-finished deploy
  cannot be resumed. Rejected by the author.
- **Contract deploy, "fresh deployment" checkbox (chosen, author 2026-11-30):** a boolean
  input, off by default.
  - Off: Ignition reads the committed record in `ignition/deployments/chain-11155111/`. It
    deploys the first time and otherwise does nothing. (Final review, 2026-11-30: verification
    runs as a separate, non-blocking step, and if any step fails after contracts went on-chain
    the record is kept as a run artifact to commit — a CI runner's record is otherwise lost.) If a contract or `sepolia.json` changed, Ignition stops with a
    "modified" error; the job then says to re-run with the box ticked.
  - On: `--reset`, a full new deployment. The previous record stays in git history.
- **Frontend deploys through Vercel's Git integration** instead of the CLI: less YAML, but
  two deploy paths and no single place where checks gate a deploy. §6.5 already chose the
  CLI with Git auto-deploy off; kept.

## Decided design

### `ci.yml`

- Triggers: `pull_request` and `push` (all branches). A `changes` job detects which of
  `contracts/**`, `frontend/**`, `automation/**`, `scripts/**`, `.github/workflows/**`
  changed; the other jobs run only when their part (or the workflow files) changed.
- `contracts`: `pnpm install --frozen-lockfile`, `pnpm hardhat build`,
  `pnpm hardhat test --coverage` (Hardhat 3 built-in); the coverage report is uploaded as
  an artifact.
- `slither`: Slither + crytic-compile ≥ 0.4.0 (Hardhat 3 support), run through
  `pnpm exec` with `--npx-disable` (npm is refused), failing on high severity only.
- `frontend`: `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `test`, `build`.
- `keeper`: type-check / unit tests of `automation/keeper/` when it changes.
- Concurrency: one run per ref, older runs cancelled.

### `deploy-contracts.yml`

- `workflow_dispatch` with input `fresh` (boolean, default `false`, label "Fresh deployment
  (new addresses)").
- Job uses the `sepolia` environment (secrets `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`,
  `ETHERSCAN_API_KEY`). `DEPLOYER_PRIVATE_KEY` is passed to Hardhat as `SEPOLIA_PRIVATE_KEY`,
  so `hardhat.config.ts` is unchanged.
- `hardhat ignition deploy ignition/modules/BountyManager.ts --network sepolia
  --parameters ignition/parameters/sepolia.json --verify` (+ `--reset` when `fresh`).
- `node scripts/export-abi.ts`, then a PR "Update Sepolia deployment" containing
  `contracts/ignition/deployments/chain-11155111/` and `frontend/src/contracts/`. The PR
  body gives the new `BountyManager` address and reminds the author to point the KeeperHub
  workflow at it. No PR when nothing changed.
- The durations deployed are whatever `sepolia.json` says (today: the 5-minute test
  values); changing them is a normal PR to that file.

### `deploy-frontend.yml`

- `pull_request` from a branch of this repo → preview; `push` to `main` → production.
  PRs from forks are skipped (no secrets).
- Vercel CLI: `vercel pull` · `vercel build` · `vercel deploy --prebuilt` (`--prod` on
  `main`), with `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`. The preview URL is
  commented on the PR.
- `frontend/vercel.json`: rewrite every route to `index.html` (SPA) and turn off Vercel's
  Git auto-deploy, so the pipeline is the only deploy path.
- Public frontend config (`VITE_SEPOLIA_RPC_URL`, `VITE_WALLETCONNECT_PROJECT_ID`) lives in
  the Vercel project's environment variables.

### `keeper.yml` and `automation/keeper/`

- `schedule: */15 * * * *` + `workflow_dispatch`.
- **Schedule switch (Claude's call):** scheduled runs are skipped unless the repository
  variable `KEEPER_SCHEDULE` is `on`, so the schedule costs no minutes while the repo is
  private; the author sets it once the repo is public. A manual run is never skipped. (A
  variable rather than `github.event.repository.private`: the `schedule` event's payload is
  not documented to carry the repository object.)
- `automation/keeper/`: its own `package.json` (viem only), a TypeScript script run by
  Node natively. It reads the `BountyManager` address from the committed
  `contracts/ignition/deployments/chain-11155111/deployed_addresses.json`, and
  `SEPOLIA_RPC_URL` + `KEEPER_PRIVATE_KEY` from secrets. It loops: `openReview(id)` while
  `nextReviewable()` ≠ 0, then `finalize(id)` while `nextFinalizable()` ≠ 0, with a cap on
  iterations. A call that reverts because KeeperHub closed the bounty first is logged and
  the loop re-reads; any other error fails the job.
- The keeper key has no special power (both calls are permissionless).

### Common rules

- Third-party actions pinned to a commit SHA (version in a comment).
- Least-privilege `permissions:` per workflow (`contents: read` by default; `contents:
  write` + `pull-requests: write` only where a PR is opened or commented).
- No secret in files; `.env*` stays git-ignored.

### Docs

- ARCHITECTURE.md §6.5: the checkbox, the private-repo guard, the secret mapping.
- README: a CI badge and a short "CI/CD" section; the author's setup checklist (below).

## The author's setup steps (outside the code)

1. Make the repository public (before the keeper and the approval gate can work).
2. GitHub → Settings → Environments: create `sepolia`, required reviewer = the author; add
   `SEPOLIA_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ETHERSCAN_API_KEY`.
3. GitHub → Settings → Actions → General: allow GitHub Actions to create pull requests.
4. Keeper wallet: a new key with a little Sepolia ETH; repo secrets `KEEPER_PRIVATE_KEY`
   and `SEPOLIA_RPC_URL`.
5. Vercel: create the project (root directory `frontend`), an access token, and the env
   vars `VITE_SEPOLIA_RPC_URL` (a key restricted to the app's domain) and
   `VITE_WALLETCONNECT_PROJECT_ID`; repo secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
   `VERCEL_PROJECT_ID`.
6. Once the repo is public: repository variable `KEEPER_SCHEDULE` = `on`.

## Left to the builder

- Exact action versions/SHAs, the path-filter mechanism, caching.
- How Ignition behaves non-interactively in CI (confirmation prompt) and the exact
  "modified deployment" error to detect for the "tick the box" message.
- Whether Slither runs from pip or a pinned container; how its Hardhat 3 support is
  checked locally first.
- The keeper's iteration cap and log format.
