import { isDeepStrictEqual } from "node:util";

import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { createSqliteReductionProvider } from "../src/sqliteReductionProvider.js";

const corpus = "data/validation/Door.model-coverage.csv";
const database = process.env.REDUCTION_MODEL_DATABASE || process.env.DOOR_SHADOW_DATABASE || ".shadow/reduction-model.sqlite";
const baseline = createCsvDataProvider({ doorFile: corpus });
const sqlite = createSqliteReductionProvider(database);
const candidate = {
  ...sqlite,
  getDoorById: baseline.getDoorById,
  getDoorByJobNumber: baseline.getDoorByJobNumber,
  getAllDoors: baseline.getAllDoors
};
const quietContext = { log: { INFO() {}, WARNING() {}, ERROR() {} } };
const cases = baseline.getAllDoors();
const failures = [];
let compared = 0;
let sqliteOnly = 0;

function comparable(result) {
  const copy = structuredClone(result);
  for (const door of copy.doors || []) delete door.raw.ProductZohoRecordId;
  return copy;
}

for (const input of cases) {
  const doorId = String(input["Door ID"]);
  try {
    if (!baseline.getProductById(input["Product ID"])) {
      ExportDoorDataToJSON(quietContext, { tables: candidate.getStaticTables(), provider: candidate }, doorId);
      sqliteOnly += 1;
      continue;
    }
    const expected = comparable(
      ExportDoorDataToJSON(quietContext, { tables: baseline.getStaticTables(), provider: baseline }, doorId)
    );
    const actual = comparable(
      ExportDoorDataToJSON(quietContext, { tables: candidate.getStaticTables(), provider: candidate }, doorId)
    );
    if (!isDeepStrictEqual(expected, actual)) failures.push(`${input["Product ID"]}: output mismatch`);
    compared += 1;
  } catch (error) {
    failures.push(`${input["Product ID"]}: ${error.message}`);
  }
}

if (failures.length) {
  throw new Error(`Model coverage failed (${failures.length}/${cases.length}):\n${failures.join("\n")}`);
}
console.log(
  `Verified ${cases.length} missing models: ${compared} exact baseline/SQLite matches, ` +
  `${sqliteOnly} SQLite-only successful reductions.`
);
