// Turns the contract tests' coverage (the lcov file `hardhat test --coverage` writes) into a
// Markdown table for the CI run's summary: lines per contract, the share the tests run, and the
// lines they never run.
//
// Usage, from contracts/, after `pnpm hardhat test --coverage`:
//   node ../scripts/coverage-report.ts coverage/lcov.info
//
// Dependency-free on purpose: Node >= 22.18 runs this TypeScript file natively.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** "100%" when every line runs, else one decimal ("57.1%"). */
const share = (covered: number, total: number) =>
  covered === total ? "100%" : `${((100 * covered) / total).toFixed(1)}%`;

/** Sorted line numbers as ranges: 2, 3, 4, 7 → "2–4, 7". */
function ranges(lines: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i]!;
    while (i + 1 < lines.length && lines[i + 1] === lines[i]! + 1) i++;
    parts.push(start === lines[i] ? `${start}` : `${start}–${lines[i]}`);
  }
  return parts.join(", ");
}

export function coverageReport(lcov: string): string {
  // Hits per line, per contract; a contract reported twice adds up by line.
  const files = new Map<string, Map<number, number>>();
  let current: Map<number, number> | undefined;
  for (const line of lcov.split("\n")) {
    if (line.startsWith("SF:")) {
      const name = line.slice(3).trim();
      current = files.get(name) ?? new Map();
      files.set(name, current);
    } else if (line.startsWith("DA:") && current) {
      const [number, hits] = line.slice(3).split(",").map(Number);
      current.set(number!, (current.get(number!) ?? 0) + hits!);
    } else if (line.startsWith("end_of_record")) {
      current = undefined;
    }
  }

  const title = "### Coverage\n\n";
  if (files.size === 0) return `${title}No coverage data.\n`;

  let allLines = 0;
  let allCovered = 0;
  const rows = [...files].map(([name, hits]) => {
    const uncovered = [...hits].filter(([, count]) => count === 0).map(([number]) => number).sort((a, b) => a - b);
    const total = hits.size;
    const covered = total - uncovered.length;
    allLines += total;
    allCovered += covered;
    return `| ${name} | ${total} | ${share(covered, total)} | ${uncovered.length ? ranges(uncovered) : "—"} |`;
  });

  return (
    `${title}Lines of the contracts that the tests run: Hardhat's line coverage, the same Line % as ` +
    "the terminal's table. The full report (HTML) is the run's `contracts-coverage` artifact.\n\n" +
    ["| Contract | Lines | Covered | Uncovered lines |", "|---|---:|---:|---|", ...rows].join("\n") +
    `\n| **Total** | **${allLines}** | **${share(allCovered, allLines)}** | |\n`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: node scripts/coverage-report.ts <lcov.info>");
  process.stdout.write(coverageReport(readFileSync(file, "utf8")));
}
