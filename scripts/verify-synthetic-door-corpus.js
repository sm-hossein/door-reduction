import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { runShadowValidation } from "../src/shadow/shadowHarness.js";

const directory = path.resolve("test/fixtures/synthetic-door-corpus");
const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));

function readArtifact(name) {
  const compressed = fs.readFileSync(path.join(directory, name));
  const digest = crypto.createHash("sha256").update(compressed).digest("hex");
  assert.equal(digest, manifest.artifacts[name].sha256, `${name} checksum`);
  assert.equal(compressed.length, manifest.artifacts[name].bytes, `${name} byte length`);
  return JSON.parse(zlib.gunzipSync(compressed));
}

const snapshot = readArtifact("snapshot.json.gz");
const expected = readArtifact("expected-results.json.gz");
assert.equal(snapshot.doors.length, manifest.caseCount, "snapshot case count");
assert.equal(expected.cases.length, manifest.caseCount, "expected case count");
assert.ok(snapshot.doors.every(door => door["Job Name"] === "[SYNTHETIC]"), "only synthetic job names are allowed");
assert.ok(snapshot.doors.every(door => door["Order Notes"] === "[SYNTHETIC]"), "only synthetic notes are allowed");

const validation = runShadowValidation(snapshot);
assert.equal(validation.allMatch, true, "all shadow calculations must match");
assert.deepEqual(
  validation.cases.map(item => ({ doorId: item.doorId, doorType: item.doorType, result: item.currentResult })),
  expected.cases,
  "authoritative calculator output changed"
);
console.log(`Verified ${manifest.caseCount} synthetic Door cases and ${manifest.coverage.totalExpectedComponentRows} expected component rows.`);
