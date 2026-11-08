import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useChbtBalance } from "../hooks/useChbtBalance";
import { usePurchases, type PurchasesResult } from "../hooks/usePurchases";
import { useReadChain, type ReadChain } from "../hooks/useReadChain";
import { useShopReads } from "../hooks/useShopReads";
import { ProfileIndexPage } from "./ProfileIndexPage";
import { ProfilePage } from "./ProfilePage";

const mocks = vi.hoisted(() => ({ openConnectModal: vi.fn() }));

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/useShopReads", () => ({ useShopReads: vi.fn() }));
vi.mock("../hooks/usePurchases", () => ({ usePurchases: vi.fn() }));
vi.mock("../hooks/useChbtBalance", () => ({ useChbtBalance: vi.fn() }));
vi.mock("@rainbow-me/rainbowkit", () => ({
  useConnectModal: () => ({ openConnectModal: mocks.openConnectModal }),
}));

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
    chbToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
    shopDeployBlock: 2n,
  },
  defaultChainName: "Sepolia",
  switchToDefault: () => {},
};

function setup(
  path: string,
  overrides: { read?: Partial<ReadChain>; purchases?: Partial<PurchasesResult>; balance?: bigint } = {},
) {
  vi.mocked(useReadChain).mockReturnValue({ ...connectedOnSepolia, ...overrides.read });
  vi.mocked(useChbtBalance).mockReturnValue("balance" in overrides ? overrides.balance : 750n * 10n ** 18n);
  vi.mocked(useShopReads).mockReturnValue({ rate: 1000n, refetchBalances: async () => {} });
  vi.mocked(usePurchases).mockReturnValue({ purchases: [], isLoading: false, isError: false, ...overrides.purchases });
  const router = createMemoryRouter(
    [
      { path: "/profile", element: <ProfileIndexPage /> },
      { path: "/profile/:address", element: <ProfilePage /> },
      { path: "/shop", element: <p>shop page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("ProfilePage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects an invalid address", () => {
    setup("/profile/0xnope");

    expect(screen.getByText("That's not a valid address.")).toBeInTheDocument();
    expect(vi.mocked(usePurchases).mock.calls.every(([, buyer]) => buyer === undefined)).toBe(true);
  });

  it("titles your own profile 'your purchases', whatever the address case", () => {
    setup(`/profile/${USER1.toLowerCase()}`);

    expect(screen.getByRole("heading", { name: "your purchases" })).toBeInTheDocument();
  });

  it("titles someone else's profile 'purchases'", () => {
    setup(`/profile/${USER2}`);

    expect(screen.getByRole("heading", { name: "purchases" })).toBeInTheDocument();
    expect(usePurchases).toHaveBeenCalledWith(expect.anything(), USER2, 1000n);
  });

  it("shows loading", () => {
    setup(`/profile/${USER1}`, { purchases: { purchases: undefined, isLoading: true } });

    expect(screen.getByText("loading purchases…")).toBeInTheDocument();
  });

  it("shows an error", () => {
    setup(`/profile/${USER1}`, { purchases: { purchases: undefined, isError: true } });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the purchases.");
  });

  it("shows an empty history with a link to the shop", () => {
    setup(`/profile/${USER1}`);

    expect(screen.getByText("no purchases yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /shop/ })).toHaveAttribute("href", "/shop");
  });

  it("lists purchases with date, amounts and proof link", () => {
    setup(`/profile/${USER1}`, {
      purchases: {
        purchases: [
          { txHash: HASH, blockNumber: 3n, timestamp: 1794149520n, chbt: 500n * 10n ** 18n, eth: 5n * 10n ** 17n },
        ],
      },
    });

    const row = screen.getAllByRole("row")[1];
    expect(row).toHaveTextContent("Nov 8, 14:52");
    expect(row).toHaveTextContent("0.5 ETH");
    expect(row).toHaveTextContent("+500 CHBT");
    expect(screen.getByRole("link", { name: /etherscan/i })).toHaveAttribute(
      "href",
      `https://sepolia.etherscan.io/tx/${HASH}`,
    );
  });

  it("shows the CHBT balance of the profile's address", () => {
    setup(`/profile/${USER2}`);

    expect(screen.getByText("balance")).toBeInTheDocument();
    expect(screen.getByText("750 CHBT")).toBeInTheDocument();
    expect(useChbtBalance).toHaveBeenCalledWith(expect.anything(), USER2);
  });

  it("shows — while the balance is unknown", () => {
    setup(`/profile/${USER1}`, { balance: undefined });

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("doesn't read a balance for an invalid address", () => {
    setup("/profile/0xnope");

    expect(vi.mocked(useChbtBalance).mock.calls.every(([, owner]) => owner === undefined)).toBe(true);
  });

  it("says when the shop isn't deployed on the chain", () => {
    setup(`/profile/${USER1}`, { read: { deployment: undefined } });

    expect(screen.getByText("The shop isn't deployed on Sepolia yet.")).toBeInTheDocument();
  });
});

describe("ProfileIndexPage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks to connect when no wallet is connected", async () => {
    setup("/profile", { read: { isConnected: false, account: undefined } });

    expect(screen.getByText("Connect your wallet to see your profile.")).toBeInTheDocument();
    screen.getByRole("button", { name: "connect wallet" }).click();
    expect(mocks.openConnectModal).toHaveBeenCalledOnce();
  });

  it("goes to the connected wallet's profile", async () => {
    const router = setup("/profile");

    expect(await screen.findByRole("heading", { name: "your purchases" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/profile/${USER1}`);
  });
});
