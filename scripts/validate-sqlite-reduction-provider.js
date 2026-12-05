import assert from "node:assert/strict";

import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { createSqliteReductionProvider } from "../src/sqliteReductionProvider.js";

const quietContext = () => ({ log: { INFO() {}, WARNING() {}, ERROR() {} } });
const baseProvider = createCsvDataProvider();
const sqliteProvider = createSqliteReductionProvider();
const baselineTables = baseProvider.getStaticTables();
const sqliteTables = sqliteProvider.getStaticTables();
const comparable = result => {
  const copy = JSON.parse(JSON.stringify(result));
  for (const door of copy.doors || []) delete door.raw.ProductZohoRecordId;
  return copy;
};

for (const doorId of ["15681", "15692", "15691"]) {
  const current = ExportDoorDataToJSON(quietContext(), { tables: baselineTables, provider: baseProvider }, doorId);
  const local = ExportDoorDataToJSON(quietContext(), { tables: sqliteTables, provider: sqliteProvider }, doorId);
  assert.deepEqual(comparable(local), comparable(current), `Local composed model differs for Door ${doorId}`);
  console.log(`MATCH Door ${doorId}`);
}

assert.equal(sqliteProvider.hasLocalProductDefinition("Tube-S"), true);
console.log(`LOCAL SECONDARY Tube-S run=${sqliteProvider.localCatalogRunId}`);
