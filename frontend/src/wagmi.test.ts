import { describe, expect, it } from "vitest";

import { buildConfig } from "./wagmi";

describe("buildConfig", () => {
  it("offers only browser wallets when no WalletConnect project ID is set", () => {
    const types = buildConfig(undefined).connectors.map((connector) => connector.type);

    expect(types).not.toContain("walletConnect");
    expect(types).toContain("injected");
  });
});
