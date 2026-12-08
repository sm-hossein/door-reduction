import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { createClassicAwningAdapter } from "../src/classicAwningAdapter.js";

const PRODUCT_KEY = "RETRACTABLE AWNING - CLASSIC";

function normalized(value) {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort()
    .filter(key => value[key] !== undefined)
    .map(key => [key, normalized(value[key])]));
  return value;
}

function stableJson(value) {
  return JSON.stringify(normalized(value));
}

function sha256File(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

const dataset = path.resolve(process.argv[2] || "");
const reportPath = path.resolve(process.argv[3] || "reports/classic-awning-adapter-validation.json");
if (!process.argv[2]) throw new Error("Usage: node scripts/validate-classic-awning-adapter.js <private-validation.jsonl> [report.json]");

const adapter = createClassicAwningAdapter();
const records = fs.readFileSync(dataset, "utf8").split(/\r?\n/).filter(Boolean).map(JSON.parse)
  .filter(record => record.engine === "mkz" && record.input?.type === PRODUCT_KEY);
let matches = 0;
let mismatches = 0;
let errors = 0;
const mismatchFields = new Set();

for (const record of records) {
  try {
    const result = await adapter.calculate(record.input);
    if (stableJson(result.legacyOutput) === stableJson(record.output)) {
      matches += 1;
    } else {
      mismatches += 1;
      const fields = new Set([...Object.keys(result.legacyOutput), ...Object.keys(record.output)]);
      for (const field of fields) {
        if (stableJson(result.legacyOutput[field]) !== stableJson(record.output[field])) mismatchFields.add(field);
      }
    }
  } catch {
    errors += 1;
  }
}

const report = {
  schemaVersion: 1,
  task: "RP1-T19",
  productDefinitionKey: PRODUCT_KEY,
  datasetSha256: sha256File(dataset),
  total: records.length,
  matches,
  mismatches,
  errors,
  mismatchFields: [...mismatchFields].sort(),
  structuredOutput: true,
  privateRowsCommitted: false
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
if (records.length === 0 || mismatches || errors) process.exitCode = 1;
