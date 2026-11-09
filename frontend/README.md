# Frontend

React single-page app for Code Enhancement Bounty: wallet connection, the LINT shop and the
purchase history on the profile page.

Stack: Vite, React, TypeScript, wagmi 2 + viem, RainbowKit, TanStack Query, React Router,
Vitest + React Testing Library. Design: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) §6.3
and [the shop page design](../docs/superpowers/specs/2026-11-08-shop-page-design.md).

## Prerequisites

- Node ≥ 22.18 (the export script runs TypeScript natively) and npm.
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
npx hardhat node

# 2. Deploy, then export the ABIs and addresses to frontend/src/contracts (from the repo root).
#    The parameters file sets the admin (initial owner) of Shop and BountyManager:
#    test account #1, while account #0 only pays the deploy gas.
(cd contracts && npx hardhat ignition deploy --network localhost --reset \
  --parameters ignition/parameters/localhost.json ignition/modules/BountyManager.ts)
node scripts/export-abi.ts

# 3. The app (from frontend/), then open http://localhost:5173/shop
npm install
npm run dev
```

`--reset` is needed after **every** node restart: the node forgets its chain, while
Ignition's journal in `contracts/ignition/deployments/chain-31337` still remembers the old
deployment. That folder is git-ignored.

### MetaMask on the local chain

1. Add a network: RPC URL `http://127.0.0.1:8545`, chain ID `31337`, currency `ETH`.
2. Import **Account #1** from the list `npx hardhat node` printed. It is also the local
   admin (owner) of the shop, so it can withdraw the shop's ETH; account #0 only deployed. These keys are public test keys: never send real funds to them, and never
   import a real key into a development setup.
3. After restarting the node, clear MetaMask's activity for that account
   (Settings → Advanced → Clear activity tab data), otherwise it reuses stale nonces.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm test` | Vitest (jsdom) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | oxlint |
| `npm run build` | Typecheck + production build into `dist/` (Sepolia only) |

From the repo root, `node --test scripts/` runs the export script's tests.

## Layout

```
src/
  contracts/   generated ABIs + per-chain addresses (scripts/export-abi.ts), getDeployment()
  lib/         pure logic: amount parsing, formatting, errors, explorer links, purchase logs
  hooks/       wagmi access: useReadChain, useShopReads, useBuyTokens, useTokenBalance, usePurchases
  pages/       ShopPage, ProfilePage (the connected wallet's), ComingSoonPage
  components/  AppShell (top bar + routes outlet)
  styles/      design tokens + global styles (dark "dev terminal" look)
```
