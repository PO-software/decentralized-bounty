import { describe, expect, it } from "vitest";

import { mostScoredZero, tierOf } from "./scoring";

describe("tierOf", () => {
  it.each([
    [[4, 3], 3, 3],
    [[4], 3, 0],
    [[4, 4, 3], 3, 4],
    [[1, 2, 0], 3, 1],
    [[4, 4, 0], 5, 0], // ARCHITECTURE §9: 3 of 5 seats scoring 4, 4, 0 back no tier
    [[], 3, 0],
  ])("tierOf(%j, %i seats) is %i", (scores, seats, tier) => {
    expect(tierOf(scores, seats)).toBe(tier);
  });
});

describe("mostScoredZero", () => {
  it.each([
    [[0, 0], 3, true],
    [[0, 4], 3, false],
    [[0, 0], 5, false],
    [[0, 0, 0], 5, true],
  ])("mostScoredZero(%j, %i seats) is %s", (scores, seats, burned) => {
    expect(mostScoredZero(scores, seats)).toBe(burned);
  });
});
