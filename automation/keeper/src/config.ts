import { readFileSync } from "node:fs";

import { type Address, getAddress, type Hex } from "viem";

/** The Sepolia deployment record committed by Ignition (and by the deploy workflow's PR). */
export const DEPLOYED_ADDRESSES = new URL(
  "../../../contracts/ignition/deployments/chain-11155111/deployed_addresses.json",
  import.meta.url,
);

const BOUNTY_MANAGER_KEY = "BountyManagerModule#BountyManager";

export function readEnv(env: Record<string, string | undefined>): { rpcUrl: string; privateKey: Hex } {
  const required = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  return { rpcUrl: required("SEPOLIA_RPC_URL"), privateKey: required("KEEPER_PRIVATE_KEY") as Hex };
}

export function readBountyManagerAddress(file: string | URL): Address {
  const addresses = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  const address = addresses[BOUNTY_MANAGER_KEY];
  if (!address) throw new Error(`${String(file)} has no ${BOUNTY_MANAGER_KEY}`);
  return getAddress(address);
}
