import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { useAdmin } from "../hooks/useAdmin";
import { routes } from "../router";

const mocks = vi.hoisted(() => ({ openConnectModal: vi.fn() }));

vi.mock("wagmi", () => ({ useAccount: vi.fn(), useSwitchChain: () => ({ switchChain: vi.fn() }) }));
vi.mock("../hooks/useAdmin", () => ({ useAdmin: vi.fn() }));
vi.mock("@rainbow-me/rainbowkit", () => ({
  ConnectButton: () => <button type="button">wallet</button>,
  useConnectModal: () => ({ openConnectModal: mocks.openConnectModal }),
}));
// The shell is under test, not the pages (which need a wallet connection).
vi.mock("../pages/ShopPage", () => ({ ShopPage: () => <p>shop page</p> }));
vi.mock("../pages/ProfilePage", () => ({ ProfilePage: () => <p>profile page</p> }));
vi.mock("../pages/AdminPage", () => ({ AdminPage: () => <p>admin page</p> }));
vi.mock("../pages/BountyListPage", () => ({ BountyListPage: () => <p>bounty list</p> }));
vi.mock("../pages/BountyPage", () => ({ BountyPage: () => <p>bounty page</p> }));
vi.mock("../pages/CreateBountyPage", () => ({ CreateBountyPage: () => <p>create bounty page</p> }));

function setConnected(isConnected: boolean, { isAdmin = false } = {}) {
  vi.mocked(useAccount).mockReturnValue({ isConnected } as ReturnType<typeof useAccount>);
  vi.mocked(useAdmin).mockReturnValue({ isLoading: false, isAdmin, ownsShop: isAdmin, ownsBountyManager: isAdmin });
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
    expect(screen.getByText("~/code-bounty")).toBeInTheDocument();
  });

  it("links to bounties, shop and profile when a wallet is connected", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "Bounties" })).toHaveAttribute("href", "/");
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

  it("shows the wallet button", () => {
    renderAt("/shop");
    expect(screen.getByRole("button", { name: "wallet" })).toBeInTheDocument();
  });

  it("shows the bounty list at /, even without a wallet", () => {
    setConnected(false);
    renderAt("/");
    expect(screen.getByText("bounty list")).toBeInTheDocument();
  });

  it("opens a bounty's page without a wallet", () => {
    setConnected(false);
    renderAt("/bounties/3");
    expect(screen.getByText("bounty page")).toBeInTheDocument();
  });

  it("sends unknown paths to the bounty list", async () => {
    const router = renderAt("/nowhere");
    expect(await screen.findByText("bounty list")).toBeInTheDocument();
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
