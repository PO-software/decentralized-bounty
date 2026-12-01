// Turns the gas statistics of the contract tests into Markdown tables, one per contract, for the
// CI run's summary.
//
// Usage, from contracts/, after `pnpm hardhat test --gas-stats-json <file>`:
//   node ../scripts/gas-report.ts <file>
//
// Dependency-free on purpose: Node >= 22.18 runs this TypeScript file natively.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Stat = { min: number; max: number; avg: number; median: number; count: number };

/** The shape Hardhat writes with `--gas-stats-json` (the fields used here). */
export type GasStats = {
  contracts: Record<
    string,
    {
      contractName: string;
      /** Missing or null for a contract the tests never deploy themselves. */
      deployment?: (Stat & { runtimeSize: number }) | null;
      functions: Record<string, Stat>;
    }
  >;
};

/** The most bytecode a contract can have on Ethereum (EIP-170). */
const SIZE_LIMIT = 24_576;

const n = (value: number) => value.toLocaleString("en-US");

export function gasReport(stats: GasStats): string {
  const title = "### Gas per function\n\n";
  const contracts = Object.values(stats.contracts);
  if (contracts.length === 0) return `${title}No gas measured.\n`;

  const sections = contracts.map(({ contractName, deployment, functions }) => {
    const rows = Object.entries(functions).map(
      ([name, s]) => `| ${name} | ${n(s.min)} | ${n(s.avg)} | ${n(s.median)} | ${n(s.max)} | ${n(s.count)} |`,
    );
    const table = ["| Function | Min | Average | Median | Max | Calls |", "|---|---:|---:|---:|---:|---:|", ...rows].join("\n");
    const deployed = deployment
      ? `\n\nDeployment: ${n(deployment.median)} gas (median) · bytecode ${n(deployment.runtimeSize)} bytes (limit ${n(SIZE_LIMIT)})`
      : "";
    return `#### ${contractName}\n\n${table}${deployed}\n`;
  });

  return (
    `${title}Measured on the contract tests: min, average, median and max over every call the tests make ` +
    "(read-only functions too, as calls).\n\n" +
    sections.join("\n")
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: node scripts/gas-report.ts <gas-stats.json>");
  process.stdout.write(gasReport(JSON.parse(readFileSync(file, "utf8")) as GasStats));
}
