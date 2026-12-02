import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createCsvDataProvider } from "../src/dataProvider.js";

const CASE_COUNT = 5000;
const OUTPUT_DIRECTORY = path.resolve("test/fixtures/real-door-corpus");
const quietContext = { log: { INFO() {}, WARN() {}, ERROR() {} } };

function sanitizeDoor(door, alias) {
  return {
    ...structuredClone(door),
    "Door ID": alias,
    "Job Number": "[REDACTED]",
    "Job Name": "[REDACTED]",
    "Order Notes": "[REDACTED]",
    "Issue Date": "",
    "Due Date": ""
  };
}

function sanitizeResult(result, alias) {
  const copy = structuredClone(result);
  for (const door of copy.doors || []) {
    door.doorId = alias;
    door.raw = sanitizeDoor(door.raw, alias);
    door.raw.ProductZohoRecordId = "";
    for (const component of door.components || []) {
      component["Door ID"] = alias;
      component["Job Number"] = "[REDACTED]";
      component["Job Name"] = "[REDACTED]";
      component["Issue Date"] = "";
      component["Due Date"] = "";
    }
  }
  return copy;
}

function gzip(value) {
  return zlib.gzipSync(`${JSON.stringify(value)}\n`, { level: 9, mtime: 0 });
}

function digest(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

const raw = createCsvDataProvider();
const sourceDoors = raw.getAllDoors();
const products = new Map();
const productComponents = new Map();
const components = new Map();
for (const door of sourceDoors) {
  for (const id of [door["Product ID"], door["Secondary Product ID"]]) {
    const key = String(id || "");
    if (key && !products.has(key)) products.set(key, raw.getProductById(key));
  }
  for (const id of [door["Product ID"], door["Secondary Product ID"], door.Type]) {
    const key = String(id || "");
    if (!key || productComponents.has(key)) continue;
    const rows = raw.getProductComponentsByProductId(key);
    productComponents.set(key, rows);
    for (const row of rows) {
      const componentId = String(row["Component ID"] || "");
      if (componentId && !components.has(componentId)) components.set(componentId, raw.getComponentById(componentId));
    }
  }
}
const doorsById = new Map(sourceDoors.map(door => [String(door["Door ID"]), door]));
const provider = {
  getStaticTables: raw.getStaticTables,
  getTables: raw.getTables,
  getDoorById: id => doorsById.get(String(id)) || null,
  getProductById: id => products.get(String(id)) || null,
  getComponentById: id => components.get(String(id)) || null,
  getComponentsByIds: ids => ids.map(id => components.get(String(id))).filter(Boolean),
  getProductComponentsByProductId: id => productComponents.get(String(id)) || []
};

const validByType = new Map();
const failures = new Map();
for (const door of sourceDoors) {
  try {
    ExportDoorDataToJSON(quietContext, { tables: raw.getStaticTables(), provider }, String(door["Door ID"]));
    const rows = validByType.get(door.Type) || [];
    rows.push(door);
    validByType.set(door.Type, rows);
  } catch (error) {
    const message = String(error?.message || error);
    failures.set(message, (failures.get(message) || 0) + 1);
  }
}

const types = [...validByType.keys()].sort();
const indexes = new Map(types.map(type => [type, 0]));
const selected = [];
while (selected.length < CASE_COUNT) {
  let added = false;
  for (const type of types) {
    const index = indexes.get(type);
    const rows = validByType.get(type);
    if (index >= rows.length) continue;
    selected.push(rows[index]);
    indexes.set(type, index + 1);
    added = true;
    if (selected.length === CASE_COUNT) break;
  }
  if (!added) throw new Error(`Only ${selected.length} valid cases were available`);
}

const cases = selected.map((door, index) => {
  const alias = `ACCESS-${String(index + 1).padStart(5, "0")}`;
  const result = ExportDoorDataToJSON(quietContext, { tables: raw.getStaticTables(), provider }, String(door["Door ID"]));
  return { caseId: alias, source: "legacy-access-csv-export", input: sanitizeDoor(door, alias), expectedResult: sanitizeResult(result, alias) };
});
const usedProductIds = new Set(cases.flatMap(item => [item.input["Product ID"], item.input["Secondary Product ID"]]).filter(Boolean));
const usedTypes = new Set(cases.map(item => item.input.Type));
const snapshotProductComponents = [...productComponents.entries()]
  .filter(([id]) => usedProductIds.has(id) || usedTypes.has(id))
  .flatMap(([ownerId, rows]) => rows.map(row => ({ ...row, "Product ID": row["Product ID"] || ownerId })));
const usedComponentIds = new Set(snapshotProductComponents.map(row => String(row["Component ID"])));
const snapshot = {
  capturedAt: "2026-12-02",
  source: "sanitized-legacy-access-csv-export",
  staticTables: raw.getStaticTables(),
  doors: cases.map(item => item.input),
  products: [...products.entries()].filter(([id, row]) => usedProductIds.has(id) && row).map(([, row]) => row),
  components: [...components.entries()].filter(([id, row]) => usedComponentIds.has(id) && row).map(([, row]) => row),
  productComponents: snapshotProductComponents
};
const baseline = { formatVersion: 1, provenance: { source: "Bundled legacy Access CSV export", generatedBy: "authoritative Node.js Door Reduction engine", sanitization: "Source IDs, job/order identity, names, notes, and dates removed or replaced" }, caseCount: cases.length, cases };
const snapshotBuffer = gzip(snapshot);
const baselineBuffer = gzip(baseline);
const countsByType = Object.fromEntries(types.map(type => [type, cases.filter(item => item.input.Type === type).length]));
const manifest = {
  formatVersion: 1,
  synthetic: false,
  deterministic: true,
  legacyExport: { sourceRows: sourceDoors.length, validRows: [...validByType.values()].reduce((sum, rows) => sum + rows.length, 0), selectedRows: cases.length, selectedByType: countsByType, failures: Object.fromEntries([...failures].sort((a, b) => b[1] - a[1])) },
  crm: { savedBaselineCases: JSON.parse(fs.readFileSync(path.join(OUTPUT_DIRECTORY, "crm-baselines.json"), "utf8")).caseCount },
  artifacts: {
    "legacy-access-snapshot.json.gz": { bytes: snapshotBuffer.length, sha256: digest(snapshotBuffer) },
    "legacy-access-baselines.json.gz": { bytes: baselineBuffer.length, sha256: digest(baselineBuffer) }
  }
};
fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "legacy-access-snapshot.json.gz"), snapshotBuffer);
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "legacy-access-baselines.json.gz"), baselineBuffer);
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
