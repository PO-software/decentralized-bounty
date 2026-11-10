import { act, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePurchases, type PurchasesResult } from "../hooks/usePurchases";
import { useReadChain, type ReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { useTokenBalance } from "../hooks/useTokenBalance";
import { ProfilePage } from "./ProfilePage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useShopReads", () => ({ useShopReads: vi.fn() }));
vi.mock("../hooks/usePurchases", () => ({ usePurchases: vi.fn() }));
vi.mock("../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const HASH = `0x${"ab".repeat(32)}` as const;

const connectedOnSepolia: ReadChain = {
  chainId: 11155111,
  chainName: "Sepolia",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    bountyManager: "0x5FbDB2315678afecb367f032d93F642f64180aa3", shopDeployBlock: 2n, bountyManagerDeployBlock: 1n,
  },
  defaultChainName: "Sepolia",
  switchToDefault: () => {},
};

function setup(overrides: { read?: Partial<ReadChain>; purchases?: Partial<PurchasesResult>; balance?: bigint } = {}) {
  // A tiny store, so a wallet switch re-renders the page like wagmi's store does.
  let current: ReadChain = { ...connectedOnSepolia, ...overrides.read };
  const listeners = new Set<() => void>();
  vi.mocked(useReadChain).mockImplementation(() =>
    useSyncExternalStore(
      (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      () => current,
    ),
  );
  vi.mocked(useTokenBalance).mockReturnValue("balance" in overrides ? overrides.balance : 750n * 10n ** 18n);
  vi.mocked(useShopReads).mockReturnValue({ rate: 1000n, symbol: "LINT", refetchBalances: async () => {} });
  vi.mocked(usePurchases).mockReturnValue({ purchases: [], isLoading: false, isError: false, ...overrides.purchases });
  const router = createMemoryRouter(
    [
      { path: "/profile", element: <ProfilePage /> },
      { path: "/shop", element: <p>shop page</p> },
    ],
    { initialEntries: ["/profile"] },
  );
  render(<RouterProvider router={router} />);
  /** Simulates the wallet switching account. */
  const switchAccount = (account: string) => {
    current = { ...current, account: account as `0x${string}` };
    act(() => listeners.forEach((listener) => listener()));
  };
  return Object.assign(router, { switchAccount });
}

describe("ProfilePage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the connected wallet's purchases, without the address in the URL", () => {
    const router = setup();

    expect(screen.getByRole("heading", { name: "your purchases" })).toBeInTheDocument();
    expect(screen.getByText(USER1)).toBeInTheDocument();
    expect(usePurchases).toHaveBeenCalledWith(expect.anything(), USER1, 1000n);
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("follows the wallet when it switches (or reconnects with another) account", () => {
    const router = setup();

    router.switchAccount(USER2);

    expect(screen.getByText(USER2)).toBeInTheDocument();
    expect(screen.queryByText(USER1)).not.toBeInTheDocument();
    expect(usePurchases).toHaveBeenLastCalledWith(expect.anything(), USER2, 1000n);
    expect(useTokenBalance).toHaveBeenLastCalledWith(expect.anything(), USER2);
  });

  it("shows loading", () => {
    setup({ purchases: { purchases: undefined, isLoading: true } });

    expect(screen.getByText("loading purchases…")).toBeInTheDocument();
  });

  it("shows an error", () => {
    setup({ purchases: { purchases: undefined, isError: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the purchases.");
  });

  it("shows an empty history with a link to the shop", () => {
    setup();

    expect(screen.getByText("no purchases yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /shop/ })).toHaveAttribute("href", "/shop");
  });

  it("lists purchases with date, amounts and proof link", () => {
    setup({
      purchases: {
        purchases: [
          { txHash: HASH, blockNumber: 3n, timestamp: 1794149520n, tokens: 500n * 10n ** 18n, eth: 5n * 10n ** 17n },
        ],
      },
    });

    const row = screen.getAllByRole("row")[1];
    expect(row).toHaveTextContent("Nov 8, 14:52");
    expect(row).toHaveTextContent("0.5 ETH");
    expect(row).toHaveTextContent("+500 LINT");
    expect(screen.getByRole("link", { name: /etherscan/i })).toHaveAttribute(
      "href",
      `https://sepolia.etherscan.io/tx/${HASH}`,
    );
  });

  it("shows the connected wallet's token balance", () => {
    setup();

    expect(screen.getByText("balance")).toBeInTheDocument();
    expect(screen.getByText("750 LINT")).toBeInTheDocument();
    expect(useTokenBalance).toHaveBeenCalledWith(expect.anything(), USER1);
  });

  it("shows — while the balance is unknown", () => {
    setup({ balance: undefined });

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("says when the shop isn't deployed on the chain", () => {
    setup({ read: { deployment: undefined } });

    expect(screen.getByText("The shop isn't deployed on Sepolia yet.")).toBeInTheDocument();
  });
});
