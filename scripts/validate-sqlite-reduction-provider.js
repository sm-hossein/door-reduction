import assert from "node:assert/strict";

import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { createSqliteReductionProvider } from "../src/sqliteReductionProvider.js";

const quietContext = () => ({ log: { INFO() {}, WARNING() {}, ERROR() {} } });
const baseProvider = createCsvDataProvider();
const sqliteProvider = createSqliteReductionProvider(baseProvider);
const tables = baseProvider.getStaticTables();
const comparable = result => {
  const copy = JSON.parse(JSON.stringify(result));
  for (const door of copy.doors || []) delete door.raw.ProductZohoRecordId;
  return copy;
};

for (const doorId of ["15681", "15692"]) {
  const current = ExportDoorDataToJSON(quietContext(), { tables, provider: baseProvider }, doorId);
  const local = ExportDoorDataToJSON(quietContext(), { tables, provider: sqliteProvider }, doorId);
  assert.deepEqual(comparable(local), comparable(current), `Local composed model differs for Door ${doorId}`);
  console.log(`MATCH Door ${doorId}`);
}

const patio = ExportDoorDataToJSON(quietContext(), { tables, provider: sqliteProvider }, "15691");
assert.equal(patio.doors.length, 3);
console.log(`LOCAL MODEL Door 15691 sides=${patio.doors.length} run=${sqliteProvider.localCatalogRunId}`);
