import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { captureSnapshot, mapSnapshotToProposedModel, runShadowValidation } from "../src/shadow/shadowHarness.js";

test("single and French snapshots map and calculate without changing results", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681", "15692"]);
  assert.ok(snapshot.doors.every(door => door["Job Name"] === "[REDACTED]"));
  assert.ok(snapshot.doors.every(door => door["Order Notes"] === "[REDACTED]"));
  const validation = runShadowValidation(snapshot);
  assert.deepEqual(validation.cases.map(item => item.doorType), ["Single", "French"]);
  assert.equal(validation.allMatch, true);
  assert.ok(validation.cases.every(item => item.comparison.currentCount > 0));
  assert.ok(validation.model.definitions.some(item => item.id === "opening:French"));
  assert.deepEqual(validation.model.openQuestions, ["Criteria for permitting child Product Definitions"]);
});

test("local SQLite store persists definitions, results, and comparisons", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const validation = runShadowValidation(snapshot);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-"));
  const database = path.join(directory, "shadow.sqlite");
  const result = spawnSync("python", ["scripts/shadow_store.py", "--database", database], {
    input: JSON.stringify({ snapshot, ...validation }), encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(database), true);
  const query = spawnSync("python", ["-c", "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('select count(*) from comparisons').fetchone()[0])", database], { encoding: "utf8" });
  assert.equal(query.status, 0, query.stderr);
  assert.equal(query.stdout.trim(), "1");
});
