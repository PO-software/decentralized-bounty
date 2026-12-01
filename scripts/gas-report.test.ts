import assert from "node:assert/strict";
import { test } from "node:test";

import { type GasStats, gasReport } from "./gas-report.ts";

const stat = (min: number, avg: number, median: number, max: number, count: number) => ({ min, avg, median, max, count });

const STATS: GasStats = {
  contracts: {
    "contracts/BountyManager.sol:BountyManager": {
      contractName: "BountyManager",
      deployment: { ...stat(4679644, 4679656, 4679656, 4679668, 40), runtimeSize: 20574 },
      functions: {
        createBounty: stat(300232, 329129, 334432, 334444, 66),
        finalize: stat(33505, 43990, 42571, 59021, 71),
      },
    },
    "contracts/token/LintToken.sol:LintToken": {
      contractName: "LintToken",
      deployment: null,
      functions: { approve: stat(30163, 46800, 46963, 46987, 103) },
    },
  },
};

test("starts with a title and what the numbers are", () => {
  const report = gasReport(STATS);

  assert.match(report, /^### Gas per function\n\nMeasured on the contract tests: /);
});

test("renders one table per contract, named after it, with thousands separators", () => {
  const report = gasReport(STATS);

  assert.match(report, /#### BountyManager\n\n\| Function \| Min \| Average \| Median \| Max \| Calls \|\n\|---\|---:\|---:\|---:\|---:\|---:\|\n/);
  assert.match(report, /\| createBounty \| 300,232 \| 329,129 \| 334,432 \| 334,444 \| 66 \|\n\| finalize \| 33,505 \| 43,990 \| 42,571 \| 59,021 \| 71 \|/);
  assert.match(report, /#### LintToken\n[\s\S]*\| approve \| 30,163 \| 46,800 \| 46,963 \| 46,987 \| 103 \|/);
});

test("adds the deployment cost and the bytecode size of a contract the tests deploy", () => {
  assert.match(gasReport(STATS), /Deployment: 4,679,656 gas \(median\) · bytecode 20,574 bytes \(limit 24,576\)/);
});

test("leaves the deployment line out for a contract the tests never deploy", () => {
  const lintSection = gasReport(STATS).split("#### LintToken")[1]!;

  assert.doesNotMatch(lintSection, /Deployment:/);
});

test("says so when the tests measured nothing", () => {
  assert.equal(gasReport({ contracts: {} }), "### Gas per function\n\nNo gas measured.\n");
});
