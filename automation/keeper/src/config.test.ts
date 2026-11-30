import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { isAddress } from "viem";

import { DEPLOYED_ADDRESSES, readBountyManagerAddress, readEnv } from "./config.ts";

const RPC_URL = "https://rpc.example";
const KEY = `0x${"11".repeat(32)}`;
const BOUNTY_MANAGER = "0xA94917cA86a97673de018D4967CC4E13e62e191c";

function tempJson(content: unknown): string {
  const file = join(mkdtempSync(join(tmpdir(), "keeper-")), "deployed_addresses.json");
  writeFileSync(file, JSON.stringify(content));
  return file;
}

describe("readEnv", () => {
  it("reads the RPC URL and the keeper key", () => {
    assert.deepEqual(readEnv({ SEPOLIA_RPC_URL: RPC_URL, KEEPER_PRIVATE_KEY: KEY }), { rpcUrl: RPC_URL, privateKey: KEY });
  });

  it("names the missing variable", () => {
    assert.throws(() => readEnv({ SEPOLIA_RPC_URL: RPC_URL }), /KEEPER_PRIVATE_KEY is not set/);
    assert.throws(() => readEnv({ KEEPER_PRIVATE_KEY: KEY }), /SEPOLIA_RPC_URL is not set/);
    assert.throws(() => readEnv({ SEPOLIA_RPC_URL: " ", KEEPER_PRIVATE_KEY: KEY }), /SEPOLIA_RPC_URL is not set/);
  });
});

describe("readBountyManagerAddress", () => {
  it("reads the BountyManager address from an Ignition deployed_addresses.json", () => {
    const file = tempJson({ "BountyManagerModule#Shop": "0x831d1ca8e03789f98bE644af54c1E58352fBa4bD", "BountyManagerModule#BountyManager": BOUNTY_MANAGER });

    assert.equal(readBountyManagerAddress(file), BOUNTY_MANAGER);
  });

  it("fails clearly when the file has no BountyManager", () => {
    assert.throws(() => readBountyManagerAddress(tempJson({})), /BountyManagerModule#BountyManager/);
  });

  it("points at the committed Sepolia deployment", () => {
    assert.ok(isAddress(readBountyManagerAddress(DEPLOYED_ADDRESSES)));
  });
});
