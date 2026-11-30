import { describe, expect, it } from "vitest";

import { validateLadder } from "./ladder";

const LINT = 10n ** 18n;

describe("validateLadder", () => {
  it("accepts four strictly increasing tiers, in LINT units", () => {
    expect(validateLadder(["100", "200", "300", "400"])).toEqual({
      ok: true,
      tiers: [100n * LINT, 200n * LINT, 300n * LINT, 400n * LINT],
    });
  });

  it("accepts decimals with a comma or a dot", () => {
    expect(validateLadder(["0,5", "1", "1.5", "2"])).toEqual({
      ok: true,
      tiers: [LINT / 2n, LINT, (3n * LINT) / 2n, 2n * LINT],
    });
  });

  it("asks for a first tier above 0", () => {
    expect(validateLadder(["0", "200", "300", "400"])).toEqual({
      ok: false,
      errors: ["Tier 1 must be above 0", undefined, undefined, undefined],
    });
  });

  it("asks each tier to be above the previous one", () => {
    expect(validateLadder(["100", "100", "300", "400"])).toEqual({
      ok: false,
      errors: [undefined, "Tier 2 must be above tier 1", undefined, undefined],
    });
    expect(validateLadder(["100", "200", "150", "400"])).toEqual({
      ok: false,
      errors: [undefined, undefined, "Tier 3 must be above tier 2", undefined],
    });
  });

  it("treats a zero after tier 1 as not above the previous tier", () => {
    expect(validateLadder(["100", "200", "300", "0"])).toEqual({
      ok: false,
      errors: [undefined, undefined, undefined, "Tier 4 must be above tier 3"],
    });
  });

  it("isn't valid while fields are empty, without a message on them", () => {
    expect(validateLadder(["100", "", "", ""])).toEqual({
      ok: false,
      errors: [undefined, undefined, undefined, undefined],
    });
  });

  it("explains a value that isn't a number", () => {
    expect(validateLadder(["abc", "200", "300", "400"])).toEqual({
      ok: false,
      errors: ["Enter a number, like 0.5", undefined, undefined, undefined],
    });
  });

  it("explains a value with more than 18 decimals", () => {
    const tooPrecise = "1." + "0".repeat(18) + "1";

    expect(validateLadder(["100", "200", "300", tooPrecise])).toEqual({
      ok: false,
      errors: [undefined, undefined, undefined, "LINT has at most 18 decimals"],
    });
  });
});
