# One workflow: checks by themselves, deploys by hand

**Date:** 2026-12-01 · **Status:** approved by the author · **Replaces:** the two-workflow
layout of `2026-11-30-ci-cd-design.md` (`ci.yml` + `deploy-contracts.yml`).

## Why

The author found two workflows confusing. One workflow should run the automatic checks, then
offer a manual step that deploys the contracts (when chosen) and the frontend.

## Approaches

1. **Run button with a tick box (picked).** Pushes and pull requests run the checks only. A
   manual run of `ci.yml` on `main` runs every check, then deploys the contracts if
   "Deploy the contracts too" is ticked (after the `sepolia` environment's approval), then the
   frontend.
2. **Same, but the frontend still deploys by itself after each merge.** Rejected: the author
   wants deploys to happen only by hand.
3. **Approval buttons at the end of every run on `main`.** Rejected: approval can't take
   options, unapproved runs stay "waiting" for up to 30 days, and skipping the contracts makes
   the contracts → frontend order awkward.

## Design

- `deploy-contracts.yml` is deleted; its steps move into a `deploy-contracts` job in `ci.yml`.
- The box always means a **fresh** deploy (`--reset`): unchanged contracts would deploy
  nothing, and changed ones can't be updated in place (Claude's call).
- The run commits the Ignition record and `frontend/src/contracts` to `main` itself (`main`
  isn't protected; a push with the run's token starts no new run), rebasing if `main` moved
  during the approval. There is no deployment pull request any more.
- `deploy-frontend` runs on every manual run on `main`, after `deploy-contracts` (skipped when
  unticked), from the deployment commit or else the run's own commit.
- Concurrency: checks cancel older checks of the same branch; a manual run has a queue of its
  own that nothing cancels, so a push can't stop a deploy halfway (Claude's call).
- The run's summary gives the new `BountyManager` address, with reminders: point KeeperHub at
  it, and add the reviewers again.
- On failure after contracts went on-chain, the Ignition record is kept as an artifact, as
  before.
