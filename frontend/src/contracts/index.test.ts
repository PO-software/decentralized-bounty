import { describe, expect, it } from "vitest";

import { deployments } from "./deployments";
import { getDeployment } from "./index";

describe("getDeployment", () => {
  // Compared with the generated file, not literal addresses: a local redeploy changes them.
  it("returns the shop, token, bounty manager and deploy blocks of the local Hardhat deployment", () => {
    const { shop, lintToken, bountyManager, shopDeployBlock, bountyManagerDeployBlock } = deployments[31337];
    expect(getDeployment(31337)).toEqual({ shop, lintToken, bountyManager, shopDeployBlock, bountyManagerDeployBlock });
  });

  it("returns undefined for a chain without a deployment", () => {
    expect(getDeployment(1)).toBeUndefined();
  });
});
