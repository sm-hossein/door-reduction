import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

import { createCsvDataProvider } from "../src/dataProvider.js";
import { captureSnapshot } from "../src/shadow/shadowHarness.js";

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

function createExplorerDatabase(directory) {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15691"]);
  const snapshotPath = path.join(directory, "snapshot.json");
  const database = path.join(directory, "shadow.sqlite");
  fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));
  const result = spawnSync(process.execPath, [
    "scripts/run-shadow-validation.js",
    `--snapshot=${snapshotPath}`,
    `--database=${database}`,
    `--report=${path.join(directory, "report.txt")}`
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return database;
}

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = "";
    child.stdout.on("data", chunk => {
      output += chunk;
      const match = output.match(/MODEL_EXPLORER_URL=(http:\/\/[^\s]+)/);
      if (match) resolve(match[1]);
    });
    child.stderr.on("data", chunk => reject(new Error(String(chunk))));
    child.on("exit", code => reject(new Error(`Explorer exited before startup (${code})`)));
  });
}

test("read-only explorer API lists modules and returns related Product Definition records", async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-model-explorer-"));
  const database = createExplorerDatabase(directory);
  const child = spawn(pythonCommand, [
    ...pythonArgs,
    "scripts/model_explorer.py",
    "--database", database,
    "--port", "0"
  ], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => child.kill());
  const baseUrl = await waitForServer(child);

  const modules = await fetch(`${baseUrl}/api/modules`).then(response => response.json());
  assert.deepEqual(modules.map(item => item.id), [
    "product-definitions",
    "product-definition-positions",
    "product-definition-components",
    "components",
    "validation-runs"
  ]);

  const definitions = await fetch(`${baseUrl}/api/product-definitions?q=Patio`).then(response => response.json());
  assert.equal(definitions.records.length, 1);
  assert.equal(definitions.records[0].name, "S101 Patio assembly");

  const recordId = encodeURIComponent(definitions.records[0].id);
  const detail = await fetch(`${baseUrl}/api/product-definitions/${recordId}`).then(response => response.json());
  assert.equal(detail.record.definition_type, "Assembly");
  assert.equal(detail.related.positions.length, 3);
  assert.deepEqual(detail.related.positions.map(item => item.child_definition_id), ["product:S101", "product:S101", "product:Tube-S"]);
});
