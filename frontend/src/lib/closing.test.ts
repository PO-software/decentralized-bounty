import { describe, expect, it } from "vitest";

import { closingStep } from "./closing";

const DATES = { registrationEnd: 1_000n, deadline: 2_000n, reviewEnd: 3_000n };

describe("closingStep", () => {
  it("ends the submissions of an open bounty once its deadline has passed, not at the deadline itself", () => {
    expect(closingStep({ state: 1, ...DATES }, 2_001n)).toBe("openReview");
    expect(closingStep({ state: 1, ...DATES }, 2_000n)).toBeUndefined();
  });

  it("closes a bounty in review once its review end has passed", () => {
    expect(closingStep({ state: 2, ...DATES }, 3_001n)).toBe("finalize");
    expect(closingStep({ state: 2, ...DATES }, 2_500n)).toBeUndefined();
  });

  it("closes (cancels) a bounty still waiting for reviewers once its registration end has passed", () => {
    expect(closingStep({ state: 0, ...DATES }, 1_001n)).toBe("finalize");
    expect(closingStep({ state: 0, ...DATES }, 1_000n)).toBeUndefined();
  });

  it("has nothing left to do for a closed or cancelled bounty", () => {
    expect(closingStep({ state: 3, ...DATES }, 9_999n)).toBeUndefined();
    expect(closingStep({ state: 4, ...DATES }, 9_999n)).toBeUndefined();
  });
});
