import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { getGitProvenance } from "../scripts/baseline-provenance.js";

const python = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonPrefix = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

function runPython(script, args, options = {}) {
  return spawnSync(python, [...pythonPrefix, script, ...args], { encoding: "utf8", ...options });
}

function createBaseline(temp) {
  const payload = path.join(temp, "catalog.json");
  const database = path.join(temp, "baseline.sqlite");
  fs.writeFileSync(payload, JSON.stringify({
    exportedAt: "2026-01-01T00:00:00Z",
    productDefinitions: [], productDefinitionComponents: [], components: []
  }));
  const built = runPython("scripts/build_original_crm_baseline.py", [
    "--input", payload, "--database", database, "--static-table-dir", "src"
  ]);
  assert.equal(built.status, 0, built.stderr);
  return database;
}

function capture(rows) {
  return {
    snapshotId: 1,
    engineCommit: "known-engine-commit",
    inputCorpusSha256: "known-corpus-hash",
    rows
  };
}

function storeCapture(database, value) {
  return runPython("scripts/store_original_outputs.py", ["--database", database], {
    input: JSON.stringify(value)
  });
}

function originalOutputRow(overrides = {}) {
  return {
    inputIndex: 0, caseId: "CASE-1", productId: "F100", inputSha256: "input-1",
    outputSha256: "output-1", output: { doors: [1] }, error: null,
    ...overrides
  };
}

test("immutable original-output capture accepts an identical rerun", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "door-baseline-"));
  const database = createBaseline(temp);
  const value = capture([originalOutputRow()]);
  const first = storeCapture(database, value);
  const second = storeCapture(database, value);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(JSON.parse(first.stdout).captureId, JSON.parse(second.stdout).captureId);
});

test("immutable original-output capture rejects different content for the same version", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "door-baseline-"));
  const database = createBaseline(temp);
  const original = capture([originalOutputRow()]);
  const first = storeCapture(database, original);
  assert.equal(first.status, 0, first.stderr);

  const conflicting = structuredClone(original);
  conflicting.rows[0].outputSha256 = "output-2";
  conflicting.rows[0].output = { doors: [2] };
  const second = storeCapture(database, conflicting);
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /different content/i);
});

test("baseline provenance rejects uncommitted changes to tracked implementation files", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "door-provenance-"));
  execFileSync("git", ["init", "-q"], { cwd: temp });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: temp });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: temp });
  fs.mkdirSync(path.join(temp, "src"));
  fs.writeFileSync(path.join(temp, "src", "transitive-engine.js"), "export const value = 1;\n");
  execFileSync("git", ["add", "src/transitive-engine.js"], { cwd: temp });
  execFileSync("git", ["commit", "-qm", "baseline"], { cwd: temp });
  fs.writeFileSync(path.join(temp, "src", "transitive-engine.js"), "export const value = 2;\n");

  assert.throws(
    () => getGitProvenance({ cwd: temp }),
    /uncommitted baseline implementation changes/i
  );
});
