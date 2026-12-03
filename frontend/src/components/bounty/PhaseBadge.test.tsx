import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PhaseBadge } from "./PhaseBadge";

describe("PhaseBadge", () => {
  it.each([
    ["reviewers-join", "reviewers join"],
    ["open", "open"],
    ["review", "in review"],
    ["ended", "ended"],
    ["closed", "closed"],
    ["cancelled", "cancelled"],
  ] as const)("names the %s phase and carries it, for its colors", (phase, label) => {
    render(<PhaseBadge phase={phase} />);

    expect(screen.getByText(label)).toHaveAttribute("data-phase", phase);
  });
});
