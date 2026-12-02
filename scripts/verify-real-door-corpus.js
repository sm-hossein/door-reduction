import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { ExportDoorDataToJSON } from "../src/calcDoorOutput.js";
import { createSnapshotProvider } from "../src/shadow/shadowHarness.js";

const directory = path.resolve("test/fixtures/real-door-corpus");
const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
const read = name => {
  const compressed = fs.readFileSync(path.join(directory, name));
  assert.equal(compressed.length, manifest.artifacts[name].bytes);
  assert.equal(crypto.createHash("sha256").update(compressed).digest("hex"), manifest.artifacts[name].sha256);
  return JSON.parse(zlib.gunzipSync(compressed));
};
const snapshot = read("legacy-access-snapshot.json.gz");
const baselines = read("legacy-access-baselines.json.gz");
const provider = createSnapshotProvider(snapshot);
const quietContext = { log: { INFO() {}, WARN() {}, ERROR() {} } };
assert.equal(snapshot.doors.length, 5000);
assert.equal(baselines.cases.length, 5000);
for (const item of baselines.cases) {
  assert.equal(item.input["Job Name"], "[REDACTED]");
  assert.deepEqual(ExportDoorDataToJSON(quietContext, { tables: snapshot.staticTables, provider }, item.caseId), item.expectedResult);
}
const crm = JSON.parse(fs.readFileSync(path.join(directory, "crm-baselines.json"), "utf8"));
assert.equal(crm.cases.length, crm.caseCount);
assert.ok(crm.cases.every(item => item.input.every(door => door["Job Name"] === "[REDACTED]")));
console.log(`Verified ${baselines.caseCount} legacy-export calculations and ${crm.caseCount} saved CRM baselines.`);
