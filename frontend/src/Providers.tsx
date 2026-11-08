import "@rainbow-me/rainbowkit/styles.css";

import { darkTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { WagmiProvider } from "wagmi";

import { DEFAULT_CHAIN } from "./chains";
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
        <RainbowKitProvider theme={theme} initialChain={DEFAULT_CHAIN}>
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
