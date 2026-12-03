import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Info } from "./Info";

const TEXT = "You get it back when the bounty closes.";

function setup() {
  const user = userEvent.setup();
  render(
    <>
      <p>
        Lock 5 LINT as your stake <Info label="About the stake">{TEXT}</Info>
      </p>
      <button type="button">elsewhere</button>
    </>,
  );
  return { user, button: screen.getByRole("button", { name: "About the stake" }) };
}

describe("Info", () => {
  it("keeps its text hidden until its button is clicked", async () => {
    const { user, button } = setup();

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();

    await user.click(button);

    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(TEXT)).toBeVisible();
  });

  it("ties the bubble to its button for screen readers", async () => {
    const { user, button } = setup();

    await user.click(button);

    expect(button).toHaveAttribute("aria-controls", screen.getByText(TEXT).id);
  });

  it("closes on a second click", async () => {
    const { user, button } = setup();

    await user.click(button);
    await user.click(button);

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
  });

  it("closes on Escape and gives the focus back to its button", async () => {
    const { user, button } = setup();

    await user.click(button);
    await user.keyboard("{Escape}");

    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("closes on a click elsewhere, not on a click in the bubble", async () => {
    const { user, button } = setup();

    await user.click(button);
    await user.click(screen.getByText(TEXT));
    expect(screen.getByText(TEXT)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
  });
});
