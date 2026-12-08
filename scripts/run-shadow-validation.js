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
const database = path.resolve(String(args.database || ".shadow/reduction-model.sqlite"));
const reportPath = path.resolve(String(args.report || ".shadow/latest-report.txt"));

const snapshot = args.snapshot
  ? JSON.parse(fs.readFileSync(path.resolve(String(args.snapshot)), "utf8"))
  : captureSnapshot(createCsvDataProvider(), doorIds);
const proposedModel = args.model
  ? JSON.parse(fs.readFileSync(path.resolve(String(args.model)), "utf8"))
  : undefined;
const validation = runShadowValidation(snapshot, proposedModel);
const payload = { snapshot, ...validation, generatedAt: new Date().toISOString() };
fs.mkdirSync(path.dirname(reportPath), { recursive: true });

const validationStatus = item => validation.unmappableRules.length > 0
  ? "INVALID"
  : (item.comparison.matches ? "MATCH" : "DIFF");
const reportLines = ["Door Reduction shadow validation", ""];
for (const item of validation.cases) {
  reportLines.push(`Door ${item.doorId} (${item.doorType}): ${validationStatus(item)}`);
  reportLines.push(`  Components: ${item.comparison.currentCount} current / ${item.comparison.shadowCount} shadow`);
  for (const difference of item.comparison.differences) {
    const current = difference.current
      ? `current quantity ${difference.current.quantity}, dimensions ${difference.current.dimensions.join(" x ") || "none"}`
      : "missing from current";
    const shadow = difference.shadow
      ? `shadow quantity ${difference.shadow.quantity}, dimensions ${difference.shadow.dimensions.join(" x ") || "none"}`
      : "missing from shadow";
    reportLines.push(`  - ${difference.kind}: component ${difference.componentId}, section ${difference.section}; ${current} -> ${shadow}`);
  }
}
reportLines.push("");
reportLines.push(validation.unmappableRules.length === 0 ? "Unmappable rules: none" : "Unmappable rules:");
for (const finding of validation.unmappableRules) {
  const details = Object.entries(finding)
    .filter(([key]) => key !== "code")
    .map(([key, value]) => `${key}=${value}`)
    .join(", ");
  reportLines.push(`  - ${finding.code}${details ? `: ${details}` : ""}`);
}
fs.writeFileSync(reportPath, reportLines.join("\n") + "\n");

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];
const stored = spawnSync(pythonCommand, [...pythonArgs, "scripts/shadow_store.py", "--database", database], {
  input: JSON.stringify(payload), encoding: "utf8"
});
if (stored.status !== 0) throw new Error(stored.stderr || "Failed to save shadow run");

console.log(`Shadow run ${stored.stdout.trim()} saved to ${database}`);
for (const item of validation.cases) {
  console.log(`${item.doorId} (${item.doorType}): ${validationStatus(item)} — ${item.comparison.currentCount}/${item.comparison.shadowCount} components`);
}
console.log(`Report: ${reportPath}`);
process.exitCode = validation.allMatch ? 0 : 2;
