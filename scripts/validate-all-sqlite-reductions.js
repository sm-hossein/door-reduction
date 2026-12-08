import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { spawn } from "node:child_process";

import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { createSqliteReductionProvider } from "../src/sqliteReductionProvider.js";

const database = process.env.REDUCTION_MODEL_DATABASE || process.env.DOOR_SHADOW_DATABASE || ".shadow/reduction-model.sqlite";
const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];
const quietContext = () => ({ log: { INFO() {}, WARNING() {}, ERROR() {} } });
const comparable = result => {
  const copy = structuredClone(result);
  for (const door of copy.doors || []) delete door.raw.ProductZohoRecordId;
  return copy;
};
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function cachedCsvProvider(doorFile) {
  const source = createCsvDataProvider({ doorFile });
  const doors = source.getAllDoors();
  const doorsById = new Map(doors.map(door => [String(door["Door ID"]), door]));
  const products = new Map();
  const specifications = new Map();
  const components = new Map();
  return {
    getStaticTables: source.getStaticTables,
    getAllDoors: () => doors,
    getDoorById: id => doorsById.get(String(id)) || null,
    getProductById(id) {
      const key = String(id);
      if (!products.has(key)) products.set(key, source.getProductById(key));
      return products.get(key);
    },
    getProductComponentsByProductId(id) {
      const key = String(id);
      if (!specifications.has(key)) specifications.set(key, source.getProductComponentsByProductId(key));
      return specifications.get(key);
    },
    getComponentsByIds(ids) {
      const missing = ids.filter(id => !components.has(String(id)));
      for (const component of source.getComponentsByIds(missing)) {
        components.set(String(component["Component ID"]), component);
      }
      return ids.map(id => components.get(String(id))).filter(Boolean);
    }
  };
}

async function writeLine(stream, item) {
  if (!stream.write(`${JSON.stringify(item)}\n`)) {
    await new Promise(resolve => stream.once("drain", resolve));
  }
}

const doorArgument = process.argv.indexOf("--doors");
const doorFile = doorArgument >= 0 ? process.argv[doorArgument + 1] : "data/Door.csv";
if (!doorFile) throw new Error("--doors requires a CSV path");
const baselineProvider = cachedCsvProvider(doorFile);
const candidateProvider = createSqliteReductionProvider(database);
const baselineTables = baselineProvider.getStaticTables();
const candidateTables = candidateProvider.getStaticTables();
const doors = baselineProvider.getAllDoors();

const storage = spawn(pythonCommand, [
  ...pythonArgs,
  "scripts/store_full_reduction_comparison.py",
  "--database", database
], { stdio: ["pipe", "pipe", "inherit"] });
let storageOutput = "";
storage.stdout.on("data", chunk => { storageOutput += chunk; });
await writeLine(storage.stdin, {
  sourceCatalogRunId: candidateProvider.localCatalogRunId,
  createdAt: new Date().toISOString()
});

for (let index = 0; index < doors.length; index += 1) {
  const doorId = String(doors[index]["Door ID"]);
  let baseline = null;
  let candidate = null;
  let baselineError = null;
  let candidateError = null;
  try {
    baseline = comparable(ExportDoorDataToJSON(quietContext(), { tables: baselineTables, provider: baselineProvider }, doorId));
  } catch (caught) {
    baselineError = String(caught.stack || caught.message || caught);
  }
  try {
    candidate = comparable(ExportDoorDataToJSON(quietContext(), { tables: candidateTables, provider: candidateProvider }, doorId));
  } catch (caught) {
    candidateError = String(caught.stack || caught.message || caught);
  }
  const baselineMessage = baselineError?.split("\n", 1)[0] || null;
  const candidateMessage = candidateError?.split("\n", 1)[0] || null;
  const verdict = baselineError && candidateError
    ? baselineMessage === candidateMessage ? "BOTH_ERROR_SAME" : "BOTH_ERROR_DIFFERENT"
    : baselineError ? "BASELINE_ERROR"
    : candidateError ? "CANDIDATE_ERROR"
    : isDeepStrictEqual(baseline, candidate) ? "MATCH" : "MISMATCH";
  await writeLine(storage.stdin, {
    inputIndex: index,
    doorId,
    verdict,
    baselineHash: baseline && digest(baseline),
    candidateHash: candidate && digest(candidate),
    baseline,
    candidate,
    error: [baselineError && `baseline: ${baselineError}`, candidateError && `candidate: ${candidateError}`]
      .filter(Boolean).join("\n") || null
  });
  if ((index + 1) % 1000 === 0 || index + 1 === doors.length) {
    console.log(`Compared ${index + 1}/${doors.length}`);
  }
}

storage.stdin.end();
const exitCode = await new Promise((resolve, reject) => {
  storage.on("error", reject);
  storage.on("close", resolve);
});
if (exitCode !== 0) throw new Error(`Result storage failed with exit code ${exitCode}`);
console.log(storageOutput.trim());
