# Frontend foundation + Shop page — design

Date: 2026-11-08 · Status: draft for approval · Parent design: [ARCHITECTURE.md](../../ARCHITECTURE.md) §6.3

## 1. Intent

First slice of the React frontend. It must let the author show the jury, live, that LINT is
bought on-chain: **the rate, my LINT balance, and my new balance after buying** (author's
words). It also lays the foundation every later page reuses: app shell, wallet connection,
chain and contract configuration, test setup.

## 2. Goals, non-goals, anti-goals

**Goals**

- A Shop page where a connected user sees the rate and their LINT balance, types an ETH
  amount, sees the LINT they will get, buys, and then sees a clear success message with the
  Etherscan proof and their updated balance.
- A first Profile page that lists the user's past purchases.
- A foundation the bounty, admin and profile features plug into without rework.
- Works against a local Hardhat node now and against Sepolia once the contracts are deployed.

**Non-goals (this slice)**

- Bounty pages (list, create, detail): the "bounties" menu entry shows a "coming soon" page.
- Admin page (withdraw, reviewer pool), reputation, GitHub checks.
- CI workflows and Vercel deployment: next slice.
- Selling LINT back (not in the product).

**Anti-goals (a failure even if it works)**

- Showing a balance computed in the browser as if it were confirmed: the balance after a
  purchase is always read back from the chain.
- Sending a transaction before the user has seen the exact LINT amount they will receive.
- Any secret in the bundle. Only public config (RPC URL with a domain-restricted key,
  WalletConnect project ID) goes in `VITE_*` variables.

## 3. What the user sees

### 3.1 Look — decided by the author: "dev terminal" (style 2)

Dark background, monospace type everywhere, code-editor colors: mint green for actions
and success, amber for balances, muted grey for labels. Lowercase menu labels. Brand text
`~/code-bounty`. Dark theme only.

### 3.2 App shell

Top bar: brand · `bounties` · `shop` · `profile` · wallet button (connect / address /
wrong network). `profile` links to `/profile`, which always shows the **connected** wallet:
the address is never put in the URL (author's decision, 2026-11-08), so the page follows
account switches and reconnections. Old `/profile/<address>` links redirect to `/profile`.

`shop` and `profile` are wallet-only (author's decision, 2026-11-08): their menu entries
appear only once a wallet is connected, and opening their URLs without a wallet (bookmark,
disconnect) shows a "Connect your wallet to use this page." prompt instead of the page.

### 3.3 Shop page (`/shop`) — layout C, decided by the author

One card: **your balance** (big, LINT) · the **rate** (`1 ETH = 1,000 LINT`) and the ETH the
wallet holds · one line with the ETH amount field, the live preview (`0.5 ETH → 500 LINT`)
and the action button. No purchase history on this page (author's decision).

| State | What the card shows | Button |
|---|---|---|
| Wallet not connected | Not shown: the route shows the connect prompt (§3.2). The page keeps a fallback (balance `—`, rate, `connect wallet`) | — |
| Wrong network | Balance `—`, warning naming the expected network | `switch to <network>` |
| Shop not deployed on this network | Message, no form | — |
| Ready | Balance, rate, ETH held, field + preview | `buy` (disabled until the amount is valid) |
| Waiting for the wallet | Spinner: "confirm in your wallet…" | disabled |
| Waiting for the block | Spinner: "transaction sent, waiting for the block", tx link | disabled |
| Done | **Success message** "You bought 500 LINT for 0.5 ETH" + "See the proof on Etherscan ↗"; balance refreshed from the chain. No receipt table (author's decision) | `buy` again, field cleared |
| Error | Plain-language message; balance unchanged | `buy` |

Errors in plain words: rejected in the wallet ("nothing was spent"), not enough ETH
(shows what the wallet holds), amount empty / 0 / not a number / more than 18 decimals,
and a generic fallback that shows the decoded reason. The minted amount in the success
message comes from the `TokenPurchased` event in the receipt, not from the preview.

Status messages are announced to screen readers (live region). The page works at phone
width.

### 3.4 Profile page (`/profile`) — balance and purchases for now

Under the address: the **LINT balance** of that address (author's request, 2026-11-08;
`—` while unknown). Section "your purchases" (always the connected wallet's): one row per
`TokenPurchased` event for that buyer, newest first: date · ETH paid · LINT received · tx
link. Empty state: "no purchases yet" with a link to the shop. Bounty sections come later.

## 4. Constraints (facts)

- **Contracts today** (`contracts/contracts/`): `Shop.buy()` payable, reverts
  `MinimalAmountRequired()` on 0 ETH; `Shop.token()` returns the LintToken address;
  `event TokenPurchased(address indexed buyer, uint256 amount)` (amount = LINT, 18
  decimals; renamed from `TokenBought` on 2026-11-09); the rate is a **public** constant
  read with `Shop.RATE()` (`uint16`, 1000 = LINT per ETH, both 18 decimals). LintToken is a
  burnable ERC-20 with 18 decimals. ETH paid = `amount / rate`.
- **Not on Sepolia yet.** Deploying waits for the author's ownership changes
  (`Ownable2Step` + `initialOwner`, disabled `renounceOwnership`). Until then the demo runs
  on a local Hardhat node.
- **Local chain:** `npx hardhat node` serves chain 31337 on `http://localhost:8545`;
  Hardhat 3 predefines the `localhost` network, so
  `npx hardhat ignition deploy --network localhost ignition/modules/BountyManager.ts`
  deploys Shop + LintToken + BountyManager there.
- **Stack** (ARCHITECTURE §6.3.1): Vite + React + TypeScript, wagmi + viem, RainbowKit,
  TanStack Query, React Router, Vitest + React Testing Library.
- **Library versions:** RainbowKit's latest (2.2.11, July 2026) still requires wagmi 2
  (`^2.9.0`), while wagmi's latest is 3.x. The frontend therefore uses **wagmi 2.19 +
  RainbowKit 2.2** (Claude's call: keeps the prebuilt wallet modal and wrong-network
  handling; the cost is a wagmi line that no longer gets updates — acceptable for a Sepolia
  demo, listed as a known limit).
- **RainbowKit needs a WalletConnect (Reown) project ID** for mobile/QR wallets; the
  injected MetaMask path works without one in local dev. The author creates the ID.
- **Free RPC providers cap `eth_getLogs` block ranges**, so purchase history is read in
  chunks from the shop's deployment block.
- Repo conventions: one `package.json` per folder, npm, Node 24 in CI. Claude writes no
  Solidity.

## 5. Claude's calls (change any of them)

- **Code layout** follows ARCHITECTURE §6.3.3: `frontend/src/{pages,components,hooks,lib,contracts}`.
  Pure logic (amount parsing/validation, LINT preview, formatting, error → message, log
  chunking) lives in `lib/` with no React, so it is unit-tested directly.
- **Contract data for the frontend** comes from a script, `scripts/export-abi.ts` (repo
  root, as in ARCHITECTURE §6.7): it reads the Hardhat artifacts and the Ignition
  deployment folders and writes `frontend/src/contracts/` — ABIs `as const` (for viem type
  inference) and, per chain id, the Shop and LintToken addresses plus the shop's deployment
  block. A chain with no entry = "shop not deployed on this network". Local-chain
  deployment folders (`chain-31337`) stay git-ignored; the script is re-run after each
  local deploy.
- **Chains:** Sepolia always; the local Hardhat chain (31337) only in development builds.
  Reads use the wallet's chain when it is supported, otherwise the default chain (local in
  development builds, Sepolia in production), so the Profile page works without a wallet.
- **The export script** is a dependency-free Node script (Node ≥ 22.18 runs `.ts` natively),
  run with `node scripts/export-abi.ts`; no extra `package.json` needed.
- **Rate in the frontend:** read from the contract (`RATE()`), never hard-coded (author's
  decision: the author made it public). It is a constant, so it is read once and cached.
- **Styling:** plain CSS with design tokens as CSS variables + CSS modules; no CSS
  framework. JetBrains Mono self-hosted via `@fontsource` (no runtime call to Google).
  RainbowKit's dark theme tinted with the same accent.
- **Number display:** thousands separators, trailing zeros trimmed, at most 4 decimals
  shown; exact values (bigint) everywhere in the logic.
- **"Not enough ETH"** when the amount is above the wallet's ETH balance; the gas margin is
  left to the wallet's own warning.
- **Etherscan link** only on Sepolia (`https://sepolia.etherscan.io/tx/<hash>`); on the local
  chain the tx hash is shown without a link.
- **Testing:** test-first. `lib/` unit tests; component tests with React Testing Library
  where the wagmi-facing hooks are mocked; no real chain in frontend tests (the contract
  behaviour is already covered by the contract tests).
- **Dev docs:** `frontend/README.md` explains local setup (node, deploy, export, MetaMask
  network 31337 + a Hardhat test account, `npm run dev`). Root `.gitignore` gets
  `.superpowers/`.

## 6. Left to the builder

Exact component split, hook names, CSS token values within the chosen look, log chunk
size per RPC provider, the "coming soon" page wording, and the exact copy of error
messages within the tone above.

## 7. Prerequisites the author handles

- Create a WalletConnect (Reown) project ID before the Sepolia/Vercel slice (not needed for
  local MetaMask testing).
- The ownership changes in `Shop` before the first Sepolia deployment.
