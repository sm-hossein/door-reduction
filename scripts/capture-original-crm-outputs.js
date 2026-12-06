import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { createOriginalCrmSqliteProvider } from "../src/originalCrmSqliteProvider.js";
import { createSqliteReductionProvider } from "../src/sqliteReductionProvider.js";
import { getGitProvenance } from "./baseline-provenance.js";

const baselineDatabase = process.env.DOOR_ORIGINAL_BASELINE_DATABASE || ".shadow/door-original-baseline.sqlite";
const composedDatabase = process.env.DOOR_SHADOW_DATABASE || ".shadow/door-shadow.sqlite";
const inputFile = process.argv[2] || "data/validation/Door.model-coverage.csv";
const reportFile = process.argv[3] || "reports/original-crm-baseline-validation.json";
const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];
const digest = value => createHash("sha256").update(
  typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)
).digest("hex");
const comparable = result => {
  const copy = structuredClone(result);
  for (const door of copy.doors || []) delete door.raw.ProductZohoRecordId;
  return copy;
};
const quiet = { log: { INFO() {}, WARNING() {}, ERROR() {} } };
const provenance = getGitProvenance({
  trackedPaths: [
    "src/calcDoorOutput.js", "src/originalCrmSqliteProvider.js", "src/sqliteReductionProvider.js",
    "scripts/baseline-provenance.js", "scripts/build_original_crm_baseline.py",
    "scripts/capture-original-crm-outputs.js", "scripts/export_original_crm_baseline.py",
    "scripts/import_crm_catalog.py", "scripts/store_original_outputs.py"
  ]
});

const inputs = createCsvDataProvider({ doorFile: inputFile });
const originalCatalog = createOriginalCrmSqliteProvider(baselineDatabase);
const composedCatalog = createSqliteReductionProvider(composedDatabase);
const withInputs = provider => ({
  ...provider,
  getDoorById: inputs.getDoorById,
  getDoorByJobNumber: inputs.getDoorByJobNumber,
  getAllDoors: inputs.getAllDoors
});
const original = withInputs(originalCatalog);
const composed = withInputs(composedCatalog);
const rows = [];
const verdicts = {};

for (const [inputIndex, input] of inputs.getAllDoors().entries()) {
  const doorId = String(input["Door ID"]);
  let originalOutput = null;
  let composedOutput = null;
  let originalError = null;
  let composedError = null;
  try { originalOutput = comparable(ExportDoorDataToJSON(quiet, { tables: original.getStaticTables(), provider: original }, doorId)); }
  catch (error) { originalError = String(error.stack || error.message || error); }
  try { composedOutput = comparable(ExportDoorDataToJSON(quiet, { tables: composed.getStaticTables(), provider: composed }, doorId)); }
  catch (error) { composedError = String(error.stack || error.message || error); }
  const verdict = originalError && composedError ? "BOTH_ERROR"
    : originalError ? "ORIGINAL_ERROR"
    : composedError ? "COMPOSED_ERROR"
    : isDeepStrictEqual(originalOutput, composedOutput) ? "MATCH" : "MISMATCH";
  const originalSpecificationCount = original.getProductComponentsByProductId(input["Product ID"]).length;
  const composedSpecificationCount = composed.getProductComponentsByProductId(input["Product ID"]).length;
  const classification = verdict === "MISMATCH" && originalSpecificationCount > 0 && composedSpecificationCount === 0
    ? "COMPOSED_MODEL_MISSING_PRODUCT_COMPONENTS"
    : verdict;
  verdicts[verdict] = (verdicts[verdict] || 0) + 1;
  rows.push({
    inputIndex, caseId: doorId, productId: String(input["Product ID"]),
    inputSha256: digest(input), outputSha256: originalOutput && digest(originalOutput),
    output: originalOutput, error: originalError,
    composedOutputSha256: composedOutput && digest(composedOutput), composedError, verdict,
    classification, originalSpecificationCount, composedSpecificationCount
  });
}

const engineCommit = provenance.commit;
const inputCorpusSha256 = digest(fs.readFileSync(inputFile));
const storage = spawnSync(pythonCommand, [
  ...pythonArgs, "scripts/store_original_outputs.py", "--database", baselineDatabase
], {
  input: JSON.stringify({
    snapshotId: originalCatalog.snapshotId, engineCommit, inputCorpusSha256,
    rows: rows.map(({
      composedOutputSha256, composedError, verdict, classification,
      originalSpecificationCount, composedSpecificationCount, ...row
    }) => row)
  }),
  encoding: "utf8"
});
if (storage.status !== 0) throw new Error(storage.stderr.trim() || "Unable to store original outputs");
const stored = JSON.parse(storage.stdout);
const report = {
  formatVersion: 1,
  baselineDatabase: "local-gitignored",
  catalogSnapshotId: originalCatalog.snapshotId,
  composedCatalogRunId: composedCatalog.localCatalogRunId,
  crmExportSha256: originalCatalog.sourceSha256,
  engineCommit,
  input: inputFile,
  inputCorpusSha256,
  captureId: stored.captureId,
  caseCount: rows.length,
  verdicts,
  cases: rows.map(row => ({
    caseId: row.caseId, productId: row.productId, inputSha256: row.inputSha256,
    originalOutputSha256: row.outputSha256, composedOutputSha256: row.composedOutputSha256,
    verdict: row.verdict, classification: row.classification,
    originalSpecificationCount: row.originalSpecificationCount,
    composedSpecificationCount: row.composedSpecificationCount,
    originalError: row.originalError?.split("\n", 1)[0] || null,
    composedError: row.composedError?.split("\n", 1)[0] || null
  }))
};
fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ captureId: stored.captureId, caseCount: rows.length, verdicts }, null, 2));
