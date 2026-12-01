import assert from "node:assert/strict";
import { test } from "node:test";

import { coverageReport } from "./coverage-report.ts";

const lcov = (...records: string[]) => `TN:\n${records.join("")}`;
const record = (file: string, hits: Record<number, number>) =>
  `SF:${file}\n${Object.entries(hits)
    .map(([line, count]) => `DA:${line},${count}\n`)
    .join("")}LH:0\nLF:0\nend_of_record\n`;

test("starts with a title and what the numbers are", () => {
  const report = coverageReport(lcov(record("contracts/Shop.sol", { 10: 1 })));

  assert.match(report, /^### Coverage\n\nLines of the contracts that the tests run: /);
});

test("gives each contract its lines, the share covered and none uncovered, then a total", () => {
  const report = coverageReport(
    lcov(record("contracts/BountyManager.sol", { 10: 3, 11: 1 }), record("contracts/token/Shop.sol", { 5: 2 })),
  );

  assert.match(report, /\| Contract \| Lines \| Covered \| Uncovered lines \|\n\|---\|---:\|---:\|---\|\n/);
  assert.match(report, /\| contracts\/BountyManager\.sol \| 2 \| 100% \| — \|\n\| contracts\/token\/Shop\.sol \| 1 \| 100% \| — \|/);
  assert.match(report, /\| \*\*Total\*\* \| \*\*3\*\* \| \*\*100%\*\* \| \|/);
});

test("lists the lines never run, with runs of lines as ranges, and a share to one decimal (3 of 7 lines run)", () => {
  const report = coverageReport(lcov(record("contracts/Shop.sol", { 1: 1, 2: 0, 3: 0, 4: 0, 5: 1, 7: 0, 8: 1 })));

  assert.match(report, /\| contracts\/Shop\.sol \| 7 \| 42\.9% \| 2–4, 7 \|/);
  assert.match(report, /\| \*\*Total\*\* \| \*\*7\*\* \| \*\*42\.9%\*\* \| \|/);
});

test("adds up the hits of a contract reported twice, by line", () => {
  const report = coverageReport(
    lcov(record("contracts/Shop.sol", { 1: 0, 2: 1 }), record("contracts/Shop.sol", { 1: 2, 2: 0 })),
  );

  assert.match(report, /\| contracts\/Shop\.sol \| 2 \| 100% \| — \|/);
});

test("says so when there is no coverage data", () => {
  assert.equal(coverageReport(""), "### Coverage\n\nNo coverage data.\n");
});
