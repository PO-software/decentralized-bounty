import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Info } from "./Info";
import { Section } from "./Section";

describe("Section", () => {
  it("is a box named after its title, holding its content", () => {
    render(
      <Section title="Rewards">
        <p>1,000 LINT</p>
      </Section>,
    );

    const region = screen.getByRole("region", { name: "Rewards" });
    expect(within(region).getByRole("heading", { level: 2, name: "Rewards" })).toBeInTheDocument();
    expect(within(region).getByText("1,000 LINT")).toBeInTheDocument();
  });

  it("puts an info button next to its title, out of its name", () => {
    render(
      <Section title="Bounty rules" info={<Info label="About the bounty rules">Only new bounties follow a change.</Info>}>
        <p>max seats</p>
      </Section>,
    );

    const region = screen.getByRole("region", { name: "Bounty rules" });
    expect(within(region).getByRole("button", { name: "About the bounty rules" })).toBeInTheDocument();
  });
});
