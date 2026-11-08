import { describe, expect, it } from "vitest";

import { getDeployment } from "./index";

describe("getDeployment", () => {
  it("returns the local Hardhat deployment", () => {
    expect(getDeployment(31337)).toEqual({
      shop: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
      lintToken: "0xCafac3dD18aC6c6e92c921884f9E4176737C052c",
      shopDeployBlock: 2n,
    });
  });

  it("returns undefined for a chain without a deployment", () => {
    expect(getDeployment(1)).toBeUndefined();
  });
});
