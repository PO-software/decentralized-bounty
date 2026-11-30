import "@rainbow-me/rainbowkit/styles.css";

import { darkTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { WagmiProvider } from "wagmi";

import { config } from "./wagmi";

const queryClient = new QueryClient();

const baseTheme = darkTheme({
  accentColor: "#7ee2a8",
  accentColorForeground: "#0e1116",
  borderRadius: "small",
});
const theme = {
  ...baseTheme,
  fonts: { ...baseTheme.fonts, body: '"JetBrains Mono", ui-monospace, monospace' },
};

export function Providers({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        {/* No initialChain: RainbowKit would switch the wallet to it on every connect,
            even from Sepolia. Without it, a wallet already on a supported chain stays
            there, and any other wallet is asked to switch to Sepolia (appChains[0]). */}
        <RainbowKitProvider theme={theme}>
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
