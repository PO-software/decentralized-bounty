# Frontend foundation + Shop page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A React app in `frontend/` where a user connects a wallet, sees the CHBT rate and balance, buys CHBT from `Shop`, gets an Etherscan-proven success message, and finds past purchases on a Profile page.

**Architecture:** Vite + React SPA. Contract ABIs and per-chain addresses are generated from the Hardhat project by a dependency-free Node script. Pure logic (amount parsing, formatting, error messages, log paging) lives in `src/lib/` and is unit-tested; wagmi access is wrapped in a few hooks in `src/hooks/`, which component tests mock.

**Tech Stack:** React 19, TypeScript 7 (Vite template), Vite 8, wagmi 2.19.5, RainbowKit 2.2.11, viem 2, TanStack Query 5, React Router 8, Vitest 5 + React Testing Library + jsdom, oxlint, `@fontsource/jetbrains-mono`.

**Spec:** `docs/superpowers/specs/2026-11-08-shop-page-design.md` (parent: `docs/ARCHITECTURE.md` §6.3). Read both before starting.

## Global Constraints

- Claude writes no Solidity: never edit `contracts/contracts/*.sol`. The contract facts below are fixed inputs.
- Shop ABI: `buy()` payable (reverts `MinimalAmountRequired()` on 0 ETH), `RATE()` view → `uint16` (1000 = CHBT per ETH), `token()` view → address, `event TokenBought(address indexed buyer, uint256 amount)`. CHBToken: ERC-20, 18 decimals.
- Versions: `wagmi@2.19.5`, `@rainbow-me/rainbowkit@2.2.11` (RainbowKit does not support wagmi 3), `viem@^2.57`, `@tanstack/react-query@^5`, `react-router@^8`, `vitest@^5.1`, template defaults for React/Vite/TypeScript/oxlint. Verified together on 2026-11-08: typecheck, build and tests pass.
- Chains: Sepolia (11155111) always; Hardhat local (31337, `http://127.0.0.1:8545`) only when `import.meta.env.DEV`. Default read chain: Hardhat in dev builds, Sepolia in production builds.
- Public config only: `VITE_SEPOLIA_RPC_URL`, `VITE_WALLETCONNECT_PROJECT_ID`. No other secrets in the bundle.
- The rate is always read with `RATE()`, never hard-coded. The balance after a purchase is re-read from the chain. The minted amount in the success message comes from the receipt's `TokenBought` event.
- Look: dark only. JetBrains Mono everywhere. Tokens: bg `#0e1116`, panel `#151a22`, border `#232b38`, field border `#2c3646`, text `#d7dde8`, muted `#7d8796`, accent (actions, success) `#7ee2a8`, balance `#f2c46d`, success box `#122319`/`#2d6a47`/`#9ff0c1`. Lowercase menu labels and buttons. Brand text `~/code-bounty`.
- Fixed copy (spec): buttons `connect wallet`, `switch to <network name>`, `buy`; labels `your balance`, `your purchases` / `purchases`; status `confirm in your wallet…`, `transaction sent, waiting for the block`; success `You bought <chbt> CHBT for <eth> ETH` + link `See the proof on Etherscan ↗`; empty history `no purchases yet`.
- Numbers: thousands separators (`1,000`), trailing zeros trimmed, at most 4 decimals, truncated (never rounded up); `bigint` everywhere in logic.
- Etherscan links only on Sepolia: `https://sepolia.etherscan.io/tx/<hash>`. On 31337, show the hash without a link.
- Status messages sit in a `role="status"` live region; errors use `role="alert"`. Layout works at 360 px width.
- oxlint's `only-export-components`: component files export only components; hooks, constants and helpers live in their own files.
- npm, one `package.json` per folder. The export script needs Node ≥ 22.18 (native `.ts`).

## Review Focus

1. A French keyboard types `0,5`: it must mean 0.5 ETH, not "invalid" (Task 3 test `accepts a comma as decimal separator`).
2. A tiny but non-zero balance (e.g. 1 wei of ETH buys 0.000000000000001 CHBT) must show `<0.0001`, not `0` (Task 3 test `shows <0.0001 for tiny non-zero values`).
3. The user switches account or network after a purchase: the old success or error message must disappear (Task 6 test `resets to idle when the account or chain changes`).
4. A mined transaction that reverted (`receipt.status === "reverted"`) must show an error, never the success message (Task 6 test `reports a reverted receipt as an error`).
5. A hand-typed `/profile/0xnope` URL must show `That's not a valid address.` instead of crashing or querying the chain (Task 7 test `rejects an invalid address`).

---

### Task 1: Scaffold the frontend

**Files:**
- Create: `frontend/` from the Vite `react-ts` template; `frontend/vitest.config.ts`; `frontend/src/test/setup.ts`; `frontend/src/smoke.test.ts`; `frontend/.env.example`; `.gitignore` (repo root)
- Modify: `frontend/package.json`, `frontend/index.html`, `contracts/.gitignore`

**Interfaces:**
- Produces: npm scripts `dev`, `build` (`tsc -b && vite build`), `lint` (`oxlint`), `test` (`vitest run`), `typecheck` (`tsc -b`). Test setup with jest-dom matchers and `TZ=UTC`.

- [ ] **Step 1: Branch and commit the design docs.** `git switch -c feat/frontend-shop`, then commit `docs/superpowers/specs/2026-11-08-shop-page-design.md` and this plan (`docs: add shop frontend design and plan`). Leave `contracts/` alone: it is the author's untracked work.
- [ ] **Step 2: Scaffold.** From the repo root: `npm create vite@9.3.4 frontend -- --template react-ts --no-interactive`. Delete the template's `App.tsx`, `App.css`, `index.css` and `assets/`. Point `main.tsx` at a placeholder `<p>~/code-bounty</p>` for now.
- [ ] **Step 3: Install.** In `frontend/`: `npm i wagmi@2.19.5 @rainbow-me/rainbowkit@2.2.11 viem@^2.57 @tanstack/react-query@^5 react-router@^8 @fontsource/jetbrains-mono` and `npm i -D vitest@^5.1 jsdom @testing-library/react @testing-library/user-event @testing-library/jest-dom @testing-library/dom`.
- [ ] **Step 4: Configure tests.** `vitest.config.ts` merges `vite.config.ts` with `test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"], css: true }`. `setup.ts` sets `process.env.TZ = "UTC"`, imports `@testing-library/jest-dom/vitest`, and calls RTL's `cleanup` in `afterEach`. Add the `test` and `typecheck` scripts.
- [ ] **Step 5: Write the smoke test** `src/smoke.test.ts`: `it("runs in UTC", () => expect(new Date(0).getHours()).toBe(0))`.
- [ ] **Step 6: Run** `npm test && npm run typecheck && npm run lint && npm run build`. Expected: 1 test passes; no type errors; no lint errors; build succeeds (a chunk-size warning is fine).
- [ ] **Step 7: Hygiene.**
  - `index.html`: `lang="en"`, `<title>Code Enhancement Bounty</title>`.
  - `.env.example`: `VITE_SEPOLIA_RPC_URL=` and `VITE_WALLETCONNECT_PROJECT_ID=`, each with a one-line comment saying it is public, not a secret.
  - Root `.gitignore`: `.superpowers/`.
  - `contracts/.gitignore`: `/ignition/deployments/chain-31337`.
- [ ] **Step 8: Commit.** `git add .gitignore frontend contracts/.gitignore && git commit -m "feat(frontend): scaffold Vite React app with test setup"`.

### Task 2: Contract data export

**Files:**
- Create: `scripts/export-abi.ts`, `scripts/export-abi.test.ts`, `frontend/src/contracts/index.ts`, `frontend/src/contracts/index.test.ts`, and the generated `frontend/src/contracts/abis.ts` and `frontend/src/contracts/deployments.ts`

**Interfaces:**
- Produces (script, pure and exported for tests):
  - `readDeployment(addresses: Record<string, string>, journal: string): ChainDeployment | undefined`, where `ChainDeployment = { shop: string; chbToken: string; bountyManager: string; shopDeployBlock: bigint }`.
  - `renderAbis(abis: { shopAbi: unknown[]; chbTokenAbi: unknown[]; bountyManagerAbi: unknown[] }): string`.
  - `renderDeployments(byChain: Record<number, ChainDeployment>): string`.
  - The `main()` part runs only when executed directly.
- Produces (frontend):
  - `abis.ts` exports `shopAbi`, `chbTokenAbi`, `bountyManagerAbi` (each `as const`).
  - `deployments.ts` exports `deployments`.
  - `index.ts` exports `type Deployment = { shop: Address; chbToken: Address; shopDeployBlock: bigint }` and `getDeployment(chainId: number): Deployment | undefined`.

Inputs the script reads:
- ABIs: `contracts/artifacts/contracts/{Shop,CHBToken,BountyManager}.sol/<Name>.json` → `.abi`.
- Each `contracts/ignition/deployments/chain-<id>/`:
  - `deployed_addresses.json`: keys end in `#Shop`, `#CHBToken`, `#BountyManager`. Match by suffix so a module rename doesn't break it.
  - `journal.jsonl`: one JSON object per line. The shop's deploy block is `receipt.blockNumber` on the line with `type === "TRANSACTION_CONFIRM"` and a `futureId` ending in `#Shop`.
- A chain folder missing any of these is skipped with a warning.
- Output files start with `// Generated by scripts/export-abi.ts. Do not edit.` and must pass oxlint/tsc.
- `deployments.ts` is `export const deployments = { 31337: { … } } as const;`, so addresses keep their `0x…` literal types.

- [ ] **Step 1: Write failing script tests** (`node:test`, `node:assert/strict`) with inline fixtures:

```ts
test("reads addresses by suffix and the shop deploy block from the journal", () => {
  const journal = [
    { type: "TRANSACTION_CONFIRM", futureId: "M#BountyManager", receipt: { blockNumber: 1 } },
    { type: "TRANSACTION_CONFIRM", futureId: "M#Shop", receipt: { blockNumber: 2 } },
  ].map((l) => JSON.stringify(l)).join("\n");
  assert.deepEqual(
    readDeployment({ "M#Shop": "0xS", "M#CHBToken": "0xT", "M#BountyManager": "0xB" }, journal),
    { shop: "0xS", chbToken: "0xT", bountyManager: "0xB", shopDeployBlock: 2n },
  );
});
test("returns undefined when the shop is missing", () => { /* no "#Shop" key → undefined */ });
test("renders deploy blocks as bigint literals", () => {
  assert.match(renderDeployments({ 31337: { shop: "0xS", chbToken: "0xT", bountyManager: "0xB", shopDeployBlock: 2n } }), /shopDeployBlock: 2n/);
});
test("renders ABIs as const", () => {
  assert.match(renderAbis({ shopAbi: [], chbTokenAbi: [], bountyManagerAbi: [] }), /export const shopAbi = \[\] as const;/);
});
```

- [ ] **Step 2: Run** `node --test scripts/`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `scripts/export-abi.ts`** using only `node:fs`, `node:path` and `node:url`. Paths are resolved from the script's location. Use `JSON.stringify(abi, null, 2)` for the ABIs.
- [ ] **Step 4: Run** `node --test scripts/`. Expected: 4 pass.
- [ ] **Step 5: Generate real files.**
  - In `contracts/`: `npx hardhat build`, start `npx hardhat node` in the background, run `npx hardhat ignition deploy --network localhost --reset ignition/modules/BountyManager.ts`.
  - From the root: `node scripts/export-abi.ts`.
  - Expected: `deployments.ts` contains chain `31337` with shop `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` and `shopDeployBlock: 2n`.
  - Stop the node.
- [ ] **Step 6: Write the failing frontend test** `src/contracts/index.test.ts`: `getDeployment(31337)` returns the shop address above with `shopDeployBlock === 2n`; `getDeployment(1)` is `undefined`.
- [ ] **Step 7: Implement `getDeployment`** in `src/contracts/index.ts` as a typed lookup on `deployments`.
- [ ] **Step 8: Run** `npm test && npm run typecheck && npm run lint` in `frontend/`. Expected: pass.
- [ ] **Step 9: Commit** `feat: export contract ABIs and deployments to the frontend`.

### Task 3: Amounts and number formatting

**Files:**
- Create: `frontend/src/lib/amount.ts`, `frontend/src/lib/amount.test.ts`, `frontend/src/lib/format.ts`, `frontend/src/lib/format.test.ts`

**Interfaces:**
- Produces:
  - `type AmountResult = { ok: true; wei: bigint } | { ok: false; reason: "empty" | "invalid" | "zero" | "too-many-decimals" }`.
  - `parseEthInput(input: string): AmountResult`.
  - `previewChbt(wei: bigint, rate: bigint): bigint`, which is `wei * rate` (both 18 decimals).
  - `formatToken(value: bigint, decimals = 18): string`.
  - `shortAddress(address: string): string` gives `0x7a3…91c` (first 5 characters, `…`, last 3).
  - `formatDateTime(seconds: bigint): string` gives e.g. `Nov 8, 14:32` (en-US, 24 h, local time zone).

- [ ] **Step 1: Write failing tests.**

```ts
describe("parseEthInput", () => {
  it("parses decimals", () => expect(parseEthInput("0.5")).toEqual({ ok: true, wei: 500000000000000000n }));
  it("trims spaces", () => expect(parseEthInput("  1 ")).toEqual({ ok: true, wei: 10n ** 18n }));
  it("accepts a comma as decimal separator", () => expect(parseEthInput("0,5")).toEqual({ ok: true, wei: 500000000000000000n }));
  it("accepts a leading dot", () => expect(parseEthInput(".25")).toEqual({ ok: true, wei: 250000000000000000n }));
  it.each([["", "empty"], ["   ", "empty"], ["abc", "invalid"], [".", "invalid"], ["-1", "invalid"], ["1e3", "invalid"], ["1.2.3", "invalid"], ["0", "zero"], ["0.000", "zero"], ["0." + "0".repeat(18) + "1", "too-many-decimals"]])(
    "rejects %j as %s", (input, reason) => expect(parseEthInput(input)).toEqual({ ok: false, reason }));
});
describe("previewChbt", () => {
  it("multiplies by the rate", () => expect(previewChbt(500000000000000000n, 1000n)).toBe(500n * 10n ** 18n));
});
describe("formatToken", () => {
  it.each([[0n, "0"], [10n ** 18n * 1000n, "1,000"], [2400000000000000000n, "2.4"], [1234567800000000000000n, "1,234.5678"], [123456789n * 10n ** 10n, "1.2345"]])(
    "formats %s as %s", (v, s) => expect(formatToken(v)).toBe(s));
  it("truncates instead of rounding up", () => expect(formatToken(99999n * 10n ** 13n)).toBe("0.9999"));
  it("shows <0.0001 for tiny non-zero values", () => expect(formatToken(1000n)).toBe("<0.0001"));
});
it("shortens addresses", () => expect(shortAddress("0x7a3B000000000000000000000000000000091c")).toBe("0x7a3…91c"));
it("formats block timestamps", () => expect(formatDateTime(1794149520n)).toBe("Nov 8, 14:52")); // 2026-11-08T14:52Z, tests run in UTC
```

- [ ] **Step 2: Run** `npx vitest run src/lib`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement.**
  - `parseEthInput`: trim; replace `,` with `.`; accept only `^\d*\.?\d*$` with at least one digit; more than 18 fractional digits gives `too-many-decimals`; otherwise use viem `parseEther`.
  - `formatToken`: built on `formatUnits`, truncating the fraction to 4 digits; group the integer part with `toLocaleString("en-US")` on the `bigint`.
  - `formatDateTime`: `Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })` on `Number(seconds) * 1000`. Node 26 prints exactly `Nov 8, 14:52` for the fixture.
- [ ] **Step 4: Run** `npx vitest run src/lib`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(frontend): ETH input parsing and token formatting`.

### Task 4: Providers, theme and app shell

**Files:**
- Create:
  - `frontend/src/wagmi.ts`, `frontend/src/chains.ts`;
  - `frontend/src/styles/tokens.css`, `frontend/src/styles/global.css`;
  - `frontend/src/components/AppShell.tsx`, `frontend/src/components/AppShell.module.css`, `frontend/src/components/AppShell.test.tsx`;
  - `frontend/src/pages/ComingSoonPage.tsx`;
  - `frontend/src/router.tsx`, `frontend/src/Providers.tsx`.
- Modify: `frontend/src/main.tsx`

**Interfaces:**
- Produces:
  - `chains.ts`: `appChains` (`[sepolia, hardhat]` in dev, `[sepolia]` otherwise), `DEFAULT_CHAIN` (hardhat in dev, sepolia otherwise), `isAppChain(chainId: number | undefined): boolean`.
  - `wagmi.ts`: `config` from RainbowKit `getDefaultConfig({ appName: "Code Enhancement Bounty", projectId, chains: appChains, transports })` and the `declare module "wagmi" { interface Register { config: typeof config } }` augmentation.
  - `router.tsx`: `routes` (a `RouteObject[]`, exported for tests) and `router = createBrowserRouter(routes)`.
    - `/` → ComingSoonPage
    - `/shop` → ShopPage (a placeholder until Task 5)
    - `/profile` and `/profile/:address` → placeholders until Task 7
    - `*` → redirect to `/`
  - `Providers.tsx`: Wagmi → QueryClient → RainbowKit (`darkTheme({ accentColor: "#7ee2a8", accentColorForeground: "#0e1116", borderRadius: "small" })`, with `fonts.body` set to JetBrains Mono).

- [ ] **Step 1: Write the failing test** `AppShell.test.tsx`. Mock `@rainbow-me/rainbowkit` so that `ConnectButton` renders `<button>wallet</button>`. Render `routes` with `createMemoryRouter(routes, { initialEntries: ["/shop"] })`.
  - It shows the brand `~/code-bounty`.
  - It shows the links `bounties`, `shop` and `profile`, with hrefs `/`, `/shop` and `/profile`.
  - The `shop` link has `aria-current="page"`.
  - It shows the wallet button.
  - Navigating to `/nowhere` lands on the coming-soon page, whose text contains `coming soon`.
- [ ] **Step 2: Run** `npx vitest run src/components`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The files above, with `AppShell` rendering the top bar and an `<Outlet />`.
  - `tokens.css` defines the Global Constraints colors as CSS variables.
  - `global.css` imports `@fontsource/jetbrains-mono/400.css` and `700.css`, and sets the body background and font.
  - `main.tsx` renders `<Providers><RouterProvider router={router} /></Providers>`.
  - WalletConnect rule: `projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || "local-dev"`. If `npm run dev` then logs repeated WalletConnect errors while connecting MetaMask, switch to `connectorsForWallets` with only `injectedWallet` when the variable is empty.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run lint && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `feat(frontend): providers, dark terminal theme and app shell`.

### Task 5: Shop page, read side

**Files:**
- Create:
  - `frontend/src/hooks/useReadChain.ts`, `frontend/src/hooks/useShopReads.ts`;
  - `frontend/src/pages/ShopPage.tsx`, `frontend/src/pages/ShopPage.module.css`, `frontend/src/pages/ShopPage.test.tsx`.
- Modify: `frontend/src/router.tsx`

**Interfaces:**
- Consumes: `getDeployment`, `Deployment` (Task 2); `parseEthInput`, `previewChbt`, `formatToken` (Task 3); `DEFAULT_CHAIN`, `isAppChain` (Task 4); `shopAbi`, `chbTokenAbi`.
- Produces:
  - `useReadChain(): { chainId: number; chainName: string; account?: Address; isConnected: boolean; isWrongNetwork: boolean; deployment?: Deployment; defaultChainName: string; switchToDefault: () => void }`.
    - `chainId` is the wallet's chain when `isAppChain`, otherwise `DEFAULT_CHAIN.id`.
    - `isWrongNetwork` means connected and the chain is not an app chain.
  - `useShopReads(read: ReturnType<typeof useReadChain>): { rate?: bigint; chbtBalance?: bigint; ethBalance?: bigint; refetchBalances: () => Promise<void> }`.
    - `rate` comes from `RATE()`, converted to `bigint`, with `staleTime: Infinity`.
    - The balances are read only when an account is connected.

- [ ] **Step 1: Write failing tests** in `ShopPage.test.tsx`.
  - Mock `../hooks/useReadChain`, `../hooks/useShopReads`, `../hooks/useBuyChbt` (an idle state with a `vi.fn()` `buy`, ahead of Task 6) and `@rainbow-me/rainbowkit` (`useConnectModal` returns `{ openConnectModal }`).
  - A `setup(overrides)` helper merges defaults: connected, chain 11155111 `Sepolia`, a deployment, `rate 1000n`, `chbtBalance 250n * 10n**18n`, `ethBalance 24n * 10n**17n`.
  - Tests:
    - `not connected`: `your balance` shows `—`, the text `1 ETH = 1,000 CHBT` is visible, and clicking `connect wallet` calls `openConnectModal`.
    - `wrong network`: an alert mentions `Sepolia`, and clicking `switch to Sepolia` calls `switchToDefault`.
    - `not deployed`: `deployment: undefined` shows `The shop isn't deployed on Sepolia yet.` and no textbox.
    - `ready`: shows `250 CHBT` and `you have 2.4 ETH`; typing `0.5` in the `ETH amount` textbox shows `0.5 ETH → 500 CHBT`; `buy` is enabled.
    - `validation`:
      - `abc` → `Enter a number, like 0.5`;
      - `0` → `Enter an amount above 0`;
      - `3` → `Not enough ETH (you have 2.4)`;
      - 19 decimals → `ETH has at most 18 decimals`;
      - empty → no message.
      - In every case `buy` is disabled.
- [ ] **Step 2: Run** `npx vitest run src/pages/ShopPage.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** both hooks and `ShopPage`. Use `useReadContract` for `RATE`/`balanceOf` and `useBalance` for ETH, all with `chainId` from `useReadChain`. Route `/shop` to `ShopPage`.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(frontend): shop page shows rate, balance and purchase preview`.

### Task 6: Buying

**Files:**
- Create:
  - `frontend/src/lib/errors.ts`, `frontend/src/lib/errors.test.ts`;
  - `frontend/src/lib/explorer.ts`, `frontend/src/lib/explorer.test.ts`;
  - `frontend/src/hooks/useBuyChbt.ts`, `frontend/src/hooks/useBuyChbt.test.tsx`.
- Modify: `frontend/src/pages/ShopPage.tsx`, `frontend/src/pages/ShopPage.test.tsx`

**Interfaces:**
- Consumes: `useReadChain`, `useShopReads().refetchBalances` (Task 5), `shopAbi`.
- Produces:
  - `describeTxError(error: unknown): string`.
  - `txUrl(chainId: number, hash: Hash): string | undefined`.
  - `type BuyState = { status: "idle" } | { status: "wallet" } | { status: "mining"; hash: Hash } | { status: "success"; hash: Hash; minted: bigint; paid: bigint } | { status: "error"; message: string; hash?: Hash }`.
  - `useBuyChbt(read, onConfirmed: () => void): { state: BuyState; buy: (wei: bigint) => Promise<void>; reset: () => void }`.
    - The flow is `writeContractAsync({ address: shop, abi: shopAbi, functionName: "buy", value: wei, chainId })`, then `waitForTransactionReceipt(config, { hash, chainId })` from `wagmi/actions`.
    - `minted` is the sum of `parseEventLogs({ abi: shopAbi, logs, eventName: "TokenBought" })` amounts whose buyer is the account.
    - `onConfirmed` is called once on success.

- [ ] **Step 1: Write failing `lib` tests.**
  - `describeTxError`:
    - `new UserRejectedRequestError(new Error("x"))` → `You rejected the transaction in your wallet. Nothing was spent.`
    - An `InsufficientFundsError` wrapped in a `BaseError` cause → `Not enough ETH to pay for this purchase and its gas.`
    - A `ContractFunctionRevertedError` with `data.errorName === "MinimalAmountRequired"` → `Enter an amount above 0.` Build it with `new ContractFunctionRevertedError({ abi: shopAbi, functionName: "buy", data: encodeErrorResult({ abi: [{ type: "error", name: "MinimalAmountRequired", inputs: [] }], errorName: "MinimalAmountRequired" }) })`. That error isn't in the exported ABI, so pass an ABI that contains it.
    - Any other `BaseError` → its `shortMessage`.
    - A non-error value → `Something went wrong. Please try again.`
  - `txUrl(11155111, "0xabc")` → `https://sepolia.etherscan.io/tx/0xabc`; `txUrl(31337, "0xabc")` → `undefined`.
- [ ] **Step 2: Write failing hook tests** (`renderHook`).
  - Mock `wagmi` (`useWriteContract` returns `{ writeContractAsync }`, `useConfig`) and `wagmi/actions` (`waitForTransactionReceipt`).
  - Build the `TokenBought` log with `encodeEventTopics({ abi: shopAbi, eventName: "TokenBought", args: { buyer } })` and `data: encodeAbiParameters([{ type: "uint256" }], [500n * 10n**18n])`.
  - Tests:
    - `goes wallet → mining → success`: buy `5n * 10n**17n`; the state passes through `wallet` and `{ status: "mining", hash }`, then ends `{ status: "success", hash, minted: 500n * 10n**18n, paid: 5n * 10n**17n }`; `onConfirmed` is called once.
    - `reports a rejection`: `writeContractAsync` rejects with `UserRejectedRequestError` → `error` with the rejection copy.
    - `reports a reverted receipt as an error`: the receipt has `status: "reverted"` → `{ status: "error", message: "The transaction failed on-chain. Nothing was bought.", hash }`; `onConfirmed` is not called.
    - `resets to idle when the account or chain changes`: after success, rerendering with another account returns `idle`.
- [ ] **Step 3: Write failing ShopPage tests**, mocking `useBuyChbt` states:
  - `wallet`: `getByRole("status")` has the text `confirm in your wallet…`, `buy` disabled.
  - `mining` on Sepolia: `transaction sent, waiting for the block` plus a link to the tx.
  - `success` on Sepolia: `You bought 500 CHBT for 0.5 ETH`, and the link `See the proof on Etherscan ↗` points to `txUrl(...)`.
  - `success` on 31337: the hash is shown and there is no link.
  - `error`: the message is in `role="alert"`.
  - Typing `0.5` and clicking `buy` calls `buy(500000000000000000n)`.
  - After a `success` state, the textbox is empty.
- [ ] **Step 4: Run** `npx vitest run src/lib src/hooks src/pages`. Expected: FAIL.
- [ ] **Step 5: Implement** `errors.ts` (walk the error chain with `BaseError.walk`), `explorer.ts`, `useBuyChbt`, and the ShopPage states. Pass `refetchBalances` as `onConfirmed`, and clear the field when the state becomes `success`.
- [ ] **Step 6: Run** `npm test && npm run typecheck && npm run lint`. Expected: pass.
- [ ] **Step 7: Commit** `feat(frontend): buy CHBT with wallet, block and error states`.

### Task 7: Profile purchases

**Files:**
- Create:
  - `frontend/src/lib/purchases.ts`, `frontend/src/lib/purchases.test.ts`;
  - `frontend/src/hooks/usePurchases.ts`;
  - `frontend/src/pages/ProfilePage.tsx`, `frontend/src/pages/ProfilePage.module.css`, `frontend/src/pages/ProfilePage.test.tsx`;
  - `frontend/src/pages/ProfileIndexPage.tsx`.
- Modify: `frontend/src/router.tsx`

**Interfaces:**
- Consumes: `useReadChain` (Task 5), `formatToken`, `formatDateTime` (Task 3), `txUrl` (Task 6), `shopAbi`, `Deployment`.
- Produces:
  - `blockRanges(from: bigint, to: bigint, size: bigint): { fromBlock: bigint; toBlock: bigint }[]`.
  - `type Purchase = { txHash: Hash; blockNumber: bigint; timestamp: bigint; chbt: bigint; eth: bigint }`.
  - `fetchPurchases(client: Pick<PublicClient, "getBlockNumber" | "getContractEvents" | "getBlock">, p: { shop: Address; buyer: Address; fromBlock: bigint; rate: bigint; chunkSize?: bigint }): Promise<Purchase[]>`.
    - `chunkSize` defaults to `LOG_CHUNK_SIZE = 10_000n`.
    - Results are sorted newest first.
    - `getBlock` is called once per distinct block.
    - `eth = chbt / rate`.
  - `usePurchases(read, buyer?: Address, rate?: bigint)`: a TanStack `useQuery` keyed `["purchases", chainId, buyer]`, enabled when `deployment`, `buyer` and `rate` are set.

- [ ] **Step 1: Write failing tests** in `purchases.test.ts`.
  - `blockRanges(0n, 25_000n, 10_000n)` → `[{0n, 9_999n}, {10_000n, 19_999n}, {20_000n, 25_000n}]`.
  - `blockRanges(5n, 4n, 10n)` → `[]`.
  - `fetchPurchases` with a fake client: latest block `25_000n`; events in blocks 3 and 20_001; `rate 1000n`.
    - `getContractEvents` is called 3 times with `args: { buyer }` and `eventName: "TokenBought"`.
    - The result is two purchases, newest first, with `eth === chbt / 1000n` and the fake timestamps.
- [ ] **Step 2: Write failing ProfilePage tests.**
  - Mock `../hooks/useReadChain` and `../hooks/usePurchases`, and render through `createMemoryRouter` at `/profile/<address>`.
  - Tests:
    - `rejects an invalid address`: `/profile/0xnope` → `That's not a valid address.`; `usePurchases` is not called with that buyer.
    - Own address (case-insensitive) → heading `your purchases`; another address → `purchases`.
    - Loading → `loading purchases…`.
    - Empty → `no purchases yet` plus a link to `/shop`.
    - A row shows the date, `0.5 ETH`, `+500 CHBT`, and a tx link on Sepolia.
    - Not deployed → `The shop isn't deployed on Sepolia yet.`
  - `ProfileIndexPage`:
    - With no wallet → `Connect your wallet to see your profile.` and a `connect wallet` button.
    - With a wallet → redirects to `/profile/<address>`.
- [ ] **Step 3: Run** `npx vitest run src/lib/purchases.test.ts src/pages/ProfilePage.test.tsx`. Expected: FAIL.
- [ ] **Step 4: Implement.** Route `/profile` to `ProfileIndexPage` and `/profile/:address` to `ProfilePage`. Validate the address with viem `isAddress`. The rate comes from `useShopReads`.
- [ ] **Step 5: Run** `npm test && npm run typecheck && npm run lint && npm run build`. Expected: pass.
- [ ] **Step 6: Commit** `feat(frontend): profile page lists CHBT purchases from events`.

### Task 8: Local run, docs and end-to-end check

**Files:**
- Create: `frontend/README.md`
- Modify:
  - `README.md` (repository layout and status lines only);
  - `docs/ARCHITECTURE.md`: in §6.3.1, the wagmi 2.19 + RainbowKit 2.2 versions; in §9 Known limits, a row "wagmi 2 line no longer updated (RainbowKit has no wagmi 3 support yet)", with the mitigation "pinned versions, small wagmi surface behind hooks" and the future option "move to wagmi 3 when RainbowKit supports it".

- [ ] **Step 1: Write `frontend/README.md`.** It covers: prerequisites (Node ≥ 22.18, MetaMask); the `.env` from `.env.example`; and the local loop.
  - In `contracts/`: `npx hardhat node`, then in another terminal `npx hardhat ignition deploy --network localhost --reset ignition/modules/BountyManager.ts`.
  - From the root: `node scripts/export-abi.ts`.
  - In `frontend/`: `npm run dev`.
  - In MetaMask: add the network `http://127.0.0.1:8545`, chain ID 31337, currency ETH, and import Hardhat test account #1 from the node's printed list. Use a test key only, never a real one.
  - Mention that `--reset` is needed after every node restart, because the node forgets its chain while Ignition's journal remembers it.
- [ ] **Step 2: Run it.** Do the local loop above, then open `http://localhost:5173/shop` with Playwright, with no wallet connected.
  - Expected: `1 ETH = 1,000 CHBT` is read from the local chain, `your balance` shows `—`, and there are no console errors other than WalletConnect noise covered by Task 4's rule.
  - Resize to 360 × 740 and check `document.documentElement.scrollWidth <= 360` (no horizontal scroll).
  - Take a screenshot into the scratchpad. Stop the node and the dev server.
- [ ] **Step 3: Run the full gate** in `frontend/`: `npm test && npm run typecheck && npm run lint && npm run build`, plus `node --test scripts/` at the root. Expected: all pass.
- [ ] **Step 4: Commit** `docs(frontend): local development guide`.
- [ ] **Step 5: Hand off to the author** a manual MetaMask test of the buy flow: buy 0.5 ETH, see the message, see the balance go from 0 to 500, then see the purchase on `/profile`.
