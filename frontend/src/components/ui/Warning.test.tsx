import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Warning } from "./Warning";

describe("Warning", () => {
  it("is a note holding its text, so screen readers announce it apart from the rest", () => {
    render(<Warning>This commit is final.</Warning>);

    expect(screen.getByRole("note")).toHaveTextContent("This commit is final.");
  });

  it("keeps its id, for a field it describes", () => {
    render(<Warning id="issue-duplicate">Couldn't check.</Warning>);

    expect(screen.getByRole("note")).toHaveAttribute("id", "issue-duplicate");
  });
});
