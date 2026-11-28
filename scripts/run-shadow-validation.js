import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { captureSnapshot, runShadowValidation } from "../src/shadow/shadowHarness.js";

const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.replace(/^--/, "").split("=");
  return [key, rest.join("=") || true];
}));
const doorIds = String(args.doors || "15681,15692").split(",").map(value => value.trim()).filter(Boolean);
const database = path.resolve(String(args.database || ".shadow/door-shadow.sqlite"));
const reportPath = path.resolve(String(args.report || ".shadow/latest-report.json"));

const snapshot = captureSnapshot(createCsvDataProvider(), doorIds);
const validation = runShadowValidation(snapshot);
const payload = { snapshot, ...validation };
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(payload, null, 2));

const stored = spawnSync("python", ["scripts/shadow_store.py", "--database", database], {
  input: JSON.stringify(payload), encoding: "utf8"
});
if (stored.status !== 0) throw new Error(stored.stderr || "Failed to save shadow run");

console.log(`Shadow run ${stored.stdout.trim()} saved to ${database}`);
for (const item of validation.cases) {
  console.log(`${item.doorId} (${item.doorType}): ${item.comparison.matches ? "MATCH" : "DIFF"} — ${item.comparison.currentCount}/${item.comparison.shadowCount} components`);
}
console.log(`Report: ${reportPath}`);
process.exitCode = validation.allMatch ? 0 : 2;
