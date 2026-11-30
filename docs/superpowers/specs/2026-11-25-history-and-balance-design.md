# Wallet history on the profile, LINT balance in the header: design

Talked through with the author on 2026-11-25 ("list all transactions: purchased, spent and
claimed", "display the LINT amount in the header bar close to the wallet", "go with A").
Waiting for the author's approval.

## Why

The profile only lists purchases, so a wallet can't see where its LINT went (bounties created,
stakes) or what came back (claims). And the balance is only on the profile, while every action
that moves LINT happens on other pages.

## Goals

- The profile's "Purchases" becomes **History**: every purchase, every LINT the wallet spent in
  the app, every claim, newest first, each with its date, what it was (naming its bounty) and a
  proof link.
- The header shows the connected wallet's LINT balance next to the wallet buttons.

## Non-goals

- LINT sent between wallets outside the app (e.g. from MetaMask): not listed (§9 known limit).
- Approvals (they move no LINT) and gas.
- Filters, paging, export.

## Anti-goals

- A row whose amount differs from what the contract moved.

## What people see

```
~/code-bounty  Bounties  Shop  Profile          [ 750 LINT ]  [🟡 ▾]  [0x976…aa9 ▾]
```

```
History
  date          what                                          LINT      proof
  Feb 17 14:04  claimed · bounty #1, reward + stake          +2,550    Etherscan ↗
  Feb 17 14:02  claimed · bounty #3, owner refund           +10,000    Etherscan ↗
  Nov 25 14:04  stake · bounty #2, submission #1 · burned       −50    Etherscan ↗
  Nov 25 14:03  created bounty #3 · reward + fees locked    −10,300    Etherscan ↗
  Nov 25 14:03  bought · paid 0.1 ETH                          +100    Etherscan ↗
```

## Behaviour

### The rows (approach A: the app's own events, filtered by the wallet)

| Kind | Event (indexed by the wallet) | LINT | "what" |
|---|---|---|---|
| bought | `TokenPurchased(buyer)` on the shop | +amount | "bought · paid X ETH" (amount ÷ rate, as today) |
| created | `BountyCreated(owner)` | − (max reward + fee × seats), from the stored bounty | "created bounty #n · reward + fees locked" |
| stake | `SubmissionPreRegistered(hunter)` | − the bounty's stored hunter stake | "stake · bounty #n, submission #m", plus " · burned" when burned |
| claimed | `SubmissionClaimed(hunter)`, `ReviewerBountyClaimed(reviewer)`, `OwnerBountyClaimed(owner)` | +claimedAmount | "claimed · bounty #n, " + "reward + stake" (the winning submission) / "stake back" / "reviewer fee" / "owner refund" |

- Bounty numbers link to their page. Proof: the Etherscan link, or the short hash on a local
  chain (as today).
- Newest first: by block, then by position in the block.
- Burned: only for a stake on a closed bounty with no claim of it, asked with the claim's dry run
  (`checkShare` says `burned`), so the burn rule stays in the contract.
- States as today: loading, error, and empty ("no transactions yet · buy LINT in the shop").
- A confirmed claim refreshes the history too.

### The header balance

- Shown with a connected wallet on a supported network where the contracts are deployed, once
  the balance is known: "750 LINT", linking to `/profile`.
- It reads the same balance query as the profile, so both show the same number. Every confirmed
  transaction in the app (buy, create, join, lock, claim, close) reads the balances again.

## Approaches considered

- **A. The app's own events (picked by the author).** Every row names its bounty; simplest.
  LINT moved between wallets outside the app isn't listed.
- **B. LINT's transfer records, labelled with A's events.** Always adds up to the balance, at
  the cost of two more reads and the matching code, for a case the app never creates.

## Left to the builder (Claude's calls)

- The badge sits left of RainbowKit's buttons, styled like them, and links to the profile; the
  profile keeps its own balance line.
- "History" replaces the "Purchases" heading; the table's columns are date, what, LINT, proof.
- Refreshing balances after every confirmed transaction lives in the shared transaction hook
  (`useTx`), so each action needn't remember it.
- Names, sentences and file layout.
