import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createDoorReductionProvider,
  createSharedReductionModelFromCatalog
} from "../src/sqliteReductionProvider.js";

const catalog = {
  runId: 12,
  definitions: [
    { definition_id: "product:S101", source_id: "crm-s101", name: "S101", definition_type: "unit", description: "Patio" },
    { definition_id: "product:S101:side:1", source_id: "crm-s101:side:1", name: "S101 / Side 1", definition_type: "position" }
  ],
  positions: [{ parent_definition_id: "product:S101", child_definition_id: "product:S101:side:1", sequence_number: 1 }],
  productDefinitionComponents: [{ definition_id: "product:S101:side:1", specification_id: "pdc-1", component_id: "10", quantity_rule: "1" }],
  components: [{ "Component ID": "10", Description: "Frame" }],
  configuredInputs: [{ "Door ID": "door-1", "Job Number": "job-1", "Product ID": "S101" }],
  referenceTables: { DoorType: [{ Type: "Patio", Side: "1" }] }
};

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

test("shared reduction model exposes product-neutral configured-input and definition seams", () => {
  const model = createSharedReductionModelFromCatalog(catalog);

  assert.equal(model.getConfiguredInputById("door-1")["Product ID"], "S101");
  assert.equal(model.getAllConfiguredInputs().length, 1);
  assert.equal(model.getProductDefinitionByKey("S101").definition_id, "product:S101");
  assert.equal(model.getPositionedDefinition("S101", 1).definition_id, "product:S101:side:1");
  assert.equal(model.getComponentSpecificationsForPosition("S101", 1)[0].component_id, "10");
  assert.deepEqual(model.getReferenceTables(), catalog.referenceTables);
});

test("Door compatibility adapter preserves the legacy engine provider contract", () => {
  const provider = createDoorReductionProvider(createSharedReductionModelFromCatalog(catalog));

  assert.equal(provider.getDoorById("door-1")["Product ID"], "S101");
  assert.equal(provider.getDoorByJobNumber("job-1")["Door ID"], "door-1");
  assert.equal(provider.getProductForSide("S101", 1)["Product ID"], "S101");
  assert.equal(provider.getProductComponentsForSide("S101", 1)[0]["Component ID"], "10");
});

test("shared SQLite schema migrates legacy Door-only table and column names", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "shared-reduction-schema-"));
  const database = path.join(directory, "legacy.sqlite");
  const create = spawnSync(pythonCommand, [...pythonArgs, "-c", [
    "import sqlite3,sys",
    "c=sqlite3.connect(sys.argv[1])",
    "c.execute('CREATE TABLE reduction_inputs (run_id INTEGER, door_id TEXT, door_json TEXT)')",
    "c.execute(\"INSERT INTO reduction_inputs VALUES (1,'D1','{}')\")",
    "c.commit()"
  ].join(";"), database], { encoding: "utf8" });
  assert.equal(create.status, 0, create.stderr);

  const migrate = spawnSync(pythonCommand, [...pythonArgs, "-c", [
    "import json,sqlite3,sys",
    "sys.path.insert(0,'scripts')",
    "from shadow_store import ensure_schema",
    "c=sqlite3.connect(sys.argv[1])",
    "ensure_schema(c)",
    "print(json.dumps({'columns':[r[1] for r in c.execute('PRAGMA table_info(configured_product_inputs)')], 'row':c.execute('SELECT input_id,input_json FROM configured_product_inputs').fetchone()}))"
  ].join(";"), database], { encoding: "utf8" });
  assert.equal(migrate.status, 0, migrate.stderr);
  assert.deepEqual(JSON.parse(migrate.stdout), {
    columns: ["run_id", "input_id", "input_json"], row: ["D1", "{}"]
  });
});
