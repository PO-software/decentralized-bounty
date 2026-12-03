import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useAdmin } from "../../hooks/useAdmin";
import { type ReadChain, useReadChain } from "../../hooks/useReadChain";
import { useTokenBalance } from "../../hooks/useTokenBalance";
import { routes } from "../../router";

const mocks = vi.hoisted(() => ({ openConnectModal: vi.fn() }));

vi.mock("wagmi", () => ({ useAccount: vi.fn(), useSwitchChain: () => ({ switchChain: vi.fn() }) }));
vi.mock("../../hooks/useAdmin", () => ({ useAdmin: vi.fn() }));
vi.mock("../../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../../hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));
vi.mock("@rainbow-me/rainbowkit", () => ({
  ConnectButton: () => <button type="button">wallet</button>,
  useConnectModal: () => ({ openConnectModal: mocks.openConnectModal }),
}));
// The shell is under test, not the pages (which need a wallet connection).
vi.mock("../../pages/ShopPage", () => ({ ShopPage: () => <p>shop page</p> }));
vi.mock("../../pages/ProfilePage", () => ({ ProfilePage: () => <p>profile page</p> }));
vi.mock("../../pages/AdminPage", () => ({ AdminPage: () => <p>admin page</p> }));
vi.mock("../../pages/HomePage", () => ({ HomePage: () => <p>home page</p> }));
vi.mock("../../pages/BountyListPage", () => ({ BountyListPage: () => <p>bounty list</p> }));
vi.mock("../../pages/BountyPage", () => ({ BountyPage: () => <p>bounty page</p> }));
vi.mock("../../pages/CreateBountyPage", () => ({ CreateBountyPage: () => <p>create bounty page</p> }));

const USER1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const USER2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const LINT = 10n ** 18n;

const hardhat: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: USER1,
  isConnected: true,
  isWrongNetwork: false,
  deployment: {
    shop: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    lintToken: "0xa16E02E87b7454126E5E10d957A927A7F5B5d2be",
    bountyManager: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    shopDeployBlock: 1n,
    bountyManagerDeployBlock: 2n,
  },
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
};

function setConnected(isConnected: boolean, { isAdmin = false, read = {} as Partial<ReadChain> } = {}) {
  vi.mocked(useAccount).mockReturnValue({ isConnected } as ReturnType<typeof useAccount>);
  vi.mocked(useAdmin).mockReturnValue({ isLoading: false, isAdmin, ownsShop: isAdmin, ownsBountyManager: isAdmin });
  vi.mocked(useReadChain).mockReturnValue({
    ...hardhat,
    ...(isConnected ? {} : { account: undefined, isConnected: false }),
    ...read,
  });
  // USER1 holds 750 LINT, USER2 20.
  vi.mocked(useTokenBalance).mockImplementation((_read, owner) =>
    owner === USER1 ? 750n * LINT : owner === USER2 ? 20n * LINT : undefined,
  );
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("AppShell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setConnected(true);
  });

  it("shows the brand", () => {
    renderAt("/shop");
    expect(screen.getByText("~/decentralized-bounty")).toBeInTheDocument();
  });

  it("links to bounties, shop and profile when a wallet is connected", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "Bounties" })).toHaveAttribute("href", "/bounties");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "/shop");
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/profile");
  });

  it("adds the admin tab for the admin wallet only", () => {
    setConnected(true, { isAdmin: true });
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin");
  });

  it("hides the admin tab from any other wallet", () => {
    setConnected(true, { isAdmin: false });
    renderAt("/shop");
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("hides shop and profile when no wallet is connected", () => {
    setConnected(false);
    renderAt("/");
    expect(screen.getByRole("link", { name: "Bounties" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shop" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Profile" })).not.toBeInTheDocument();
  });

  it("marks the current page", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "Shop" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Bounties" })).not.toHaveAttribute("aria-current");
  });

  it("marks Bounties on the list and on a bounty's page, not on the home page", () => {
    for (const [path, current] of [
      ["/bounties", true],
      ["/bounties/3", true],
      ["/", false],
    ] as const) {
      const { unmount } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
      const link = screen.getByRole("link", { name: "Bounties" });
      if (current) expect(link).toHaveAttribute("aria-current", "page");
      else expect(link).not.toHaveAttribute("aria-current");
      unmount();
    }
  });

  it("links the brand to the home page", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "~/decentralized-bounty" })).toHaveAttribute("href", "/");
  });

  it("shows the wallet's LINT balance next to the wallet, linking to the profile", () => {
    renderAt("/");

    expect(screen.getByRole("link", { name: "750 LINT" })).toHaveAttribute("href", "/profile");
    expect(useTokenBalance).toHaveBeenCalledWith(expect.anything(), USER1);
  });

  it("follows the wallet when it switches", () => {
    setConnected(true, { read: { account: USER2 } });
    renderAt("/");

    expect(screen.getByRole("link", { name: "20 LINT" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "750 LINT" })).not.toBeInTheDocument();
  });

  it("shows no balance without a wallet, on the wrong network, or where the contracts aren't deployed", () => {
    for (const setup of [
      () => setConnected(false),
      () => setConnected(true, { read: { isWrongNetwork: true } }),
      () => setConnected(true, { read: { deployment: undefined } }),
    ]) {
      setup();
      const { unmount } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ["/"] })} />);
      expect(screen.queryByRole("link", { name: /LINT$/ })).not.toBeInTheDocument();
      unmount();
    }
  });

  it("shows no balance while it is unknown", () => {
    setConnected(true, { read: { account: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" } });
    renderAt("/");

    expect(screen.queryByRole("link", { name: /LINT$/ })).not.toBeInTheDocument();
  });

  it("shows the wallet button", () => {
    renderAt("/shop");
    expect(screen.getByRole("button", { name: "wallet" })).toBeInTheDocument();
  });

  it("shows the home page at /, even without a wallet", () => {
    setConnected(false);
    renderAt("/");
    expect(screen.getByText("home page")).toBeInTheDocument();
  });

  it("shows the bounty list at /bounties, even without a wallet", () => {
    setConnected(false);
    renderAt("/bounties");
    expect(screen.getByText("bounty list")).toBeInTheDocument();
  });

  it("opens a bounty's page without a wallet", () => {
    setConnected(false);
    renderAt("/bounties/3");
    expect(screen.getByText("bounty page")).toBeInTheDocument();
  });

  it("sends unknown paths to the home page", async () => {
    const router = renderAt("/nowhere");
    expect(await screen.findByText("home page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });
});

describe("wallet-only pages", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["/shop", "/profile", "/admin", "/bounties/new"])(
    "%s asks to connect instead of showing the page when no wallet is connected",
    async (path) => {
      setConnected(false);
      renderAt(path);

      expect(screen.getByText("Connect your wallet to use this page.")).toBeInTheDocument();
      expect(screen.queryByText(/shop page|profile page|admin page|create bounty page/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "connect wallet" }));
      expect(mocks.openConnectModal).toHaveBeenCalledOnce();
    },
  );

  it("sends old profile links with an address in the URL to /profile", async () => {
    setConnected(true);
    const router = renderAt("/profile/0x70997970C51812dc3A010C7d01b50e0d17dc79C8");

    expect(await screen.findByText("profile page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("shows the create page at /bounties/new, not a bounty called 'new'", () => {
    setConnected(true);
    renderAt("/bounties/new");

    expect(screen.getByText("create bounty page")).toBeInTheDocument();
    expect(screen.queryByText("bounty page")).not.toBeInTheDocument();
  });

  it("shows the admin page at /admin once a wallet is connected", () => {
    setConnected(true, { isAdmin: true });
    renderAt("/admin");

    expect(screen.getByText("admin page")).toBeInTheDocument();
  });

  it("shows the page once a wallet is connected", () => {
    setConnected(true);
    renderAt("/shop");

    expect(screen.getByText("shop page")).toBeInTheDocument();
  });
});
