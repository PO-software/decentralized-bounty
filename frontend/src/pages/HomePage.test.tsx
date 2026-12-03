import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePrivileged } from "../hooks/usePrivileged";
import { type ReadChain, useReadChain } from "../hooks/useReadChain";
import { HomePage } from "./HomePage";

vi.mock("../hooks/useReadChain", () => ({ useReadChain: vi.fn() }));
vi.mock("../hooks/usePrivileged", () => ({ usePrivileged: vi.fn() }));

const hardhat: ReadChain = {
  chainId: 31337,
  chainName: "Hardhat",
  account: undefined,
  isConnected: false,
  isWrongNetwork: false,
  deployment: undefined,
  defaultChainName: "Hardhat",
  switchToDefault: () => {},
};

function setup(privileged?: "admin" | "reviewer") {
  vi.mocked(useReadChain).mockReturnValue(hardhat);
  vi.mocked(usePrivileged).mockReturnValue({ role: privileged, isLoading: false });
  render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <HomePage /> }])} />);
}

describe("HomePage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("says what the app does", () => {
    setup();

    expect(screen.getByRole("heading", { level: 1, name: "Get paid for fixing code." })).toBeInTheDocument();
    expect(screen.getByText("The better the fix, the bigger the reward.")).toBeInTheDocument();
  });

  it("shows a reward ladder with no example, from tier 1 to tier 4", () => {
    setup();

    expect(screen.getByText("Reward ladder")).toBeInTheDocument();
    const ladder = screen.getByRole("list", { name: "The higher the tier, the bigger the reward" });
    expect(within(ladder).getAllByRole("listitem").map((rung) => rung.textContent)).toEqual([
      "tier 1",
      "tier 2",
      "tier 3",
      "tier 4",
    ]);
  });

  it("explains a bounty in four steps, with the status the list shows during each", () => {
    setup();

    const how = screen.getByRole("region", { name: "How it works" });
    const steps = within(how).getAllByRole("heading", { level: 3 });
    expect(steps.map((step) => step.textContent)).toEqual([
      "1. Lock a reward",
      "2. Reviewers take a seat",
      "3. Hunters send a fix",
      "4. The best fix wins",
    ]);
    expect(within(how).getByText("reviewers join")).toBeInTheDocument();
    expect(within(how).getByText("open")).toBeInTheDocument();
    expect(within(how).getByText("in review")).toBeInTheDocument();
  });

  it("links to the bounties, the create page and the shop", () => {
    setup();

    expect(screen.getByRole("link", { name: "See the bounties" })).toHaveAttribute("href", "/bounties");
    expect(screen.getByRole("link", { name: "Create a bounty" })).toHaveAttribute("href", "/bounties/new");
    expect(screen.getByRole("link", { name: "shop" })).toHaveAttribute("href", "/shop");
  });

  it.each(["admin", "reviewer"] as const)("offers no create link to the %s, whom the contract refuses", (role) => {
    setup(role);

    expect(screen.queryByRole("link", { name: "Create a bounty" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the bounties" })).toBeInTheDocument();
  });
});
