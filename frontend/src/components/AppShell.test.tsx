import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { routes } from "../router";

vi.mock("@rainbow-me/rainbowkit", () => ({
  ConnectButton: () => <button type="button">wallet</button>,
}));
// The shell is under test, not the pages (which need a wallet connection).
vi.mock("../pages/ShopPage", () => ({ ShopPage: () => <p>shop page</p> }));

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("AppShell", () => {
  it("shows the brand", () => {
    renderAt("/shop");
    expect(screen.getByText("~/code-bounty")).toBeInTheDocument();
  });

  it("links to bounties, shop and profile", () => {
    renderAt("/shop");
    expect(screen.getByRole("link", { name: "bounties" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "shop" })).toHaveAttribute("href", "/shop");
    expect(screen.getByRole("link", { name: "profile" })).toHaveAttribute("href", "/profile");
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
