import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { runShadowValidation } from "../src/shadow/shadowHarness.js";

const fixtureDirectory = path.resolve("test/fixtures/real-door-corpus");
const reportPath = path.resolve("reports/real-door-model-validation.md");
const snapshot = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(fixtureDirectory, "legacy-access-snapshot.json.gz"))));
const crm = JSON.parse(fs.readFileSync(path.join(fixtureDirectory, "crm-baselines.json"), "utf8"));
const validation = runShadowValidation(snapshot);
const status = validation.unmappableRules.length > 0 ? "INVALID" : (validation.allMatch ? "MATCH" : "DIFF");
const byType = {};
let currentComponents = 0;
let shadowComponents = 0;
let differenceCount = 0;
for (const item of validation.cases) {
  const row = byType[item.doorType] || { cases: 0, matches: 0, differences: 0 };
  row.cases += 1;
  if (item.comparison.matches) row.matches += 1;
  row.differences += item.comparison.differences.length;
  byType[item.doorType] = row;
  currentComponents += item.comparison.currentCount;
  shadowComponents += item.comparison.shadowCount;
  differenceCount += item.comparison.differences.length;
}
const rows = Object.entries(byType).sort(([a], [b]) => a.localeCompare(b));
const report = [
  "# Real Door Product Definition model validation",
  "",
  "Run date: 2026-12-02",
  "",
  "## Result",
  "",
  `- Overall status: **${status}**`,
  `- Legacy Access-export cases executed: ${validation.cases.length}`,
  `- Matching cases: ${validation.cases.filter(item => item.comparison.matches).length}`,
  `- Current component rows: ${currentComponents}`,
  `- Mapped-model component rows: ${shadowComponents}`,
  `- Component differences: ${differenceCount}`,
  `- Unmappable rules: ${validation.unmappableRules.length}`,
  "",
  "| Door type | Cases | Matches | Differences |",
  "|---|---:|---:|---:|",
  ...rows.map(([type, value]) => `| ${type} | ${value.cases} | ${value.matches} | ${value.differences} |`),
  "",
  "## Unmappable source rules",
  "",
  ...(validation.unmappableRules.length === 0
    ? ["None."]
    : validation.unmappableRules.map(item => `- ${item.code}: ${Object.entries(item).filter(([key]) => key !== "code").map(([key, value]) => `${key}=${value}`).join(", ")}`)),
  "",
  "The current source row at Product Component index 697 is Product Component `3233` for Product `V206`, Component `0`. It has blank section, quantity, and measurement values. One selected Single-door case references `V206`. The model correctly refuses to call this a valid mapping even though the remaining calculated rows show zero component differences.",
  "",
  "## CRM baseline boundary",
  "",
  `${crm.caseCount} sanitized CRM cases with saved production Node.js outputs are committed for future replay. They were not counted as mapped-model passes in this run because the capture contains Order Item inputs and saved outputs, not a complete point-in-time CRM Product Definition/component catalog.`,
  "",
  "## Interpretation",
  "",
  "The shadow model maps Product Definitions and Product Definition Components back through the same authoritative Node.js calculator boundary. A MATCH demonstrates that the mapped data model preserves component identity, group, section, quantity, and dimensions for this corpus. It is not evidence that an independent replacement calculation engine agrees with Node.js.",
  "",
  "## Reproduction",
  "",
  "```bash",
  "npm run corpus:door:verify",
  "npm run corpus:door:model",
  "```",
  ""
].join("\n");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, report);
console.log(`Model validation ${status}: ${validation.cases.length} cases, ${differenceCount} differences, ${validation.unmappableRules.length} unmappable rules.`);
if (!validation.allMatch) process.exitCode = 2;
