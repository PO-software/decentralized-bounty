import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type TimeTravelState, useTimeTravel } from "../../hooks/useTimeTravel";
import type { BountyPhase } from "../../lib/bountyPhase";
import { formatDateTime } from "../../lib/format";
import { PAST_BY, TimeTravel } from "./TimeTravel";

vi.mock("../../hooks/useTimeTravel", () => ({ useTimeTravel: vi.fn() }));

const DEADLINE = 1_798_000_000n;
const REVIEW_END = 1_800_000_000n;
const jumpTo = vi.fn();

function setup(phase: BountyPhase, state: TimeTravelState = { status: "idle" }) {
  vi.mocked(useTimeTravel).mockReturnValue({ state, jumpTo });
  return render(<TimeTravel deadline={DEADLINE} reviewEnd={REVIEW_END} phase={phase} />);
}

const buttonNames = () =>
  within(screen.getByRole("group", { name: "demo clock" }))
    .getAllByRole("button")
    .map((button) => button.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  jumpTo.mockResolvedValue(undefined);
});

describe("TimeTravel", () => {
  it("says it is a demo tool for the local chain", () => {
    setup("open");
    expect(screen.getByText("demo clock")).toHaveAttribute("title", "Local chain only: moves the chain's clock");
  });

  it("offers both jumps while the bounty is open", () => {
    setup("open");
    expect(buttonNames()).toEqual(["⏩ past the deadline", "⏩ past the review end"]);
  });

  it("offers only the review end while in review", () => {
    setup("review");
    expect(buttonNames()).toEqual(["⏩ past the review end"]);
  });

  it.each<BountyPhase>(["reviewers-join", "ended", "closed", "cancelled"])("shows nothing when %s", (phase) => {
    const { container } = setup(phase);
    expect(container).toBeEmptyDOMElement();
  });

  it("lands a minute past the deadline", async () => {
    setup("open");
    await userEvent.click(screen.getByRole("button", { name: "past the deadline" }));
    expect(jumpTo).toHaveBeenCalledWith(DEADLINE + 60n);
  });

  it("lands a minute past the review end", async () => {
    setup("review");
    await userEvent.click(screen.getByRole("button", { name: "past the review end" }));
    expect(jumpTo).toHaveBeenCalledWith(REVIEW_END + 60n);
  });

  it("shows where each button lands on hover", () => {
    setup("open");
    expect(screen.getByRole("button", { name: "past the deadline" })).toHaveAttribute(
      "title",
      `to ${formatDateTime(DEADLINE + PAST_BY)}`,
    );
  });

  it("disables the buttons while the clock moves", () => {
    setup("open", { status: "pending" });
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  });

  it("shows why the clock didn't move", () => {
    setup("open", { status: "error", message: "Couldn't move the clock. Is the local node running? (HTTP request failed.)" });
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't move the clock. Is the local node running?");
    expect(screen.getByRole("button", { name: "past the deadline" })).toBeEnabled();
  });
});
