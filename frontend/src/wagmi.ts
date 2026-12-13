import { connectorsForWallets, getDefaultConfig } from "@rainbow-me/rainbowkit";
import { injectedWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { hardhat, sepolia } from "wagmi/chains";

import { appChains, LOCAL_RPC_URL } from "./chains";

const appName = "decentralized-bounty";

const transports = {
  [sepolia.id]: http(import.meta.env.VITE_SEPOLIA_RPC_URL || undefined),
  [hardhat.id]: http(LOCAL_RPC_URL),
};

/**
 * With a WalletConnect (Reown) project ID: RainbowKit's full wallet list.
 * Without one (local dev): browser wallets only, because WalletConnect would
 * call its servers on every page load and fail with an invalid ID.
 */
export function buildConfig(projectId: string | undefined) {
  if (projectId) {
    return getDefaultConfig({ appName, projectId, chains: appChains, transports });
  }
  return createConfig({
    chains: appChains,
    transports,
    connectors: connectorsForWallets([{ groupName: "Installed", wallets: [injectedWallet] }], {
      appName,
      projectId: "unused-without-walletconnect",
    }),
  });
}

export const config = buildConfig(import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || undefined);

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
