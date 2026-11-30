import { expect, it } from "vitest";

it("runs in UTC", () => {
  expect(new Date(0).getHours()).toBe(0);
});
