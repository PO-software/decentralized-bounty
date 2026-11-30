import { createKeeperChain } from "./chain.ts";
import { DEPLOYED_ADDRESSES, readBountyManagerAddress, readEnv } from "./config.ts";
import { runKeeper } from "./keeper.ts";

const MAX_CALLS = 20;

try {
  const { rpcUrl, privateKey } = readEnv(process.env);
  const bountyManager = readBountyManagerAddress(DEPLOYED_ADDRESSES);
  console.log(`BountyManager ${bountyManager} on Sepolia`);

  const report = await runKeeper(createKeeperChain({ rpcUrl, privateKey, bountyManager }), {
    maxCalls: MAX_CALLS,
    log: console.log,
  });

  const list = (ids: bigint[]) => `[${ids.join(", ")}]`;
  console.log(`opened ${list(report.opened)} · finalized ${list(report.finalized)} · skipped ${list(report.skipped)}`);
  if (report.capped) console.log(`stopped after ${MAX_CALLS} calls, the next run continues`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
