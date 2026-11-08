import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAccount } from "wagmi";

import { routes } from "../router";

const mocks = vi.hoisted(() => ({ openConnectModal: vi.fn() }));

vi.mock("wagmi", () => ({ useAccount: vi.fn() }));
vi.mock("@rainbow-me/rainbowkit", () => ({
  ConnectButton: () => <button type="button">wallet</button>,
  useConnectModal: () => ({ openConnectModal: mocks.openConnectModal }),
}));
// The shell is under test, not the pages (which need a wallet connection).
vi.mock("../pages/ShopPage", () => ({ ShopPage: () => <p>shop page</p> }));
vi.mock("../pages/ProfilePage", () => ({ ProfilePage: () => <p>profile page</p> }));

function setConnected(isConnected: boolean) {
  vi.mocked(useAccount).mockReturnValue({ isConnected } as ReturnType<typeof useAccount>);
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
    expect(screen.getByRole("link", { name: "bounties" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "shop" })).toHaveAttribute("href", "/shop");
    expect(screen.getByRole("link", { name: "profile" })).toHaveAttribute("href", "/profile");
  });

  it("hides shop and profile when no wallet is connected", () => {
    setConnected(false);
    renderAt("/");
    expect(screen.getByRole("link", { name: "bounties" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "shop" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "profile" })).not.toBeInTheDocument();
  });

  it("marks the current page", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "shop" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "bounties" })).not.toHaveAttribute("aria-current");
  });

  it("shows the wallet button", () => {
    renderAt("/shop");
    expect(screen.getByRole("button", { name: "wallet" })).toBeInTheDocument();
  });

  it("sends unknown paths to the coming-soon bounties page", async () => {
    const router = renderAt("/nowhere");
    expect(await screen.findByText(/coming soon/i)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });
});

describe("wallet-only pages", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["/shop", "/profile"])(
    "%s asks to connect instead of showing the page when no wallet is connected",
    async (path) => {
      setConnected(false);
      renderAt(path);

      expect(screen.getByText("Connect your wallet to use this page.")).toBeInTheDocument();
      expect(screen.queryByText(/shop page|profile page/)).not.toBeInTheDocument();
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

  it("shows the page once a wallet is connected", () => {
    setConnected(true);
    renderAt("/shop");

    expect(screen.getByText("shop page")).toBeInTheDocument();
  });
});
