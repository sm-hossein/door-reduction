import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCsvDataProvider } from "../src/dataProvider.js";
import {
  captureSnapshot,
  compareResults,
  mapSnapshotToProposedModel,
  runShadowValidation
} from "../src/shadow/shadowHarness.js";

test("single and French snapshots map and calculate without changing results", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681", "15692"]);
  assert.ok(snapshot.doors.every(door => door["Job Name"] === "[REDACTED]"));
  assert.ok(snapshot.doors.every(door => door["Order Notes"] === "[REDACTED]"));
  const validation = runShadowValidation(snapshot);
  assert.deepEqual(validation.cases.map(item => item.doorType), ["Single", "French"]);
  assert.equal(validation.allMatch, true);
  assert.ok(validation.cases.every(item => item.comparison.currentCount > 0));
  assert.ok(validation.model.definitions.some(item => item.id === "assembly:French:F204:none"));
  assert.equal(validation.model.productDefinitionPositions.length, 2);
  assert.deepEqual(validation.model.openQuestions, []);
  assert.deepEqual(validation.unmappableRules, []);
});

test("a multi-sided Door maps to an assembly parent with positioned product definitions", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15691"]);

  const model = mapSnapshotToProposedModel(snapshot);

  assert.ok(model.definitions.some(item => item.id === "assembly:Patio:S101:Tube-S" && item.definitionType === "Assembly"));
  assert.deepEqual(
    model.productDefinitionPositions,
    [
      {
        id: "position:assembly:Patio:S101:Tube-S:side:1",
        parentProductDefinitionId: "assembly:Patio:S101:Tube-S",
        childProductDefinitionId: "product:S101",
        position: "Side 1",
        role: "DoorSide",
        sequence: 1,
        quantity: 1
      },
      {
        id: "position:assembly:Patio:S101:Tube-S:side:2",
        parentProductDefinitionId: "assembly:Patio:S101:Tube-S",
        childProductDefinitionId: "product:S101",
        position: "Side 2",
        role: "DoorSide",
        sequence: 2,
        quantity: 1
      },
      {
        id: "position:assembly:Patio:S101:Tube-S:side:3",
        parentProductDefinitionId: "assembly:Patio:S101:Tube-S",
        childProductDefinitionId: "product:Tube-S",
        position: "Side 3",
        role: "DoorSide",
        sequence: 3,
        quantity: 1
      }
    ]
  );
  assert.ok(model.definitions.some(item => item.id === "product:S101" && item.definitionType === "Product"));
  assert.ok(model.definitions.some(item => item.id === "product:Tube-S" && item.definitionType === "Product"));
  assert.ok(model.productDefinitionComponents
    .filter(item => item.sourceProductId === "Patio")
    .every(item => item.productDefinitionId === "assembly:Patio:S101:Tube-S"));
});

test("validation rejects a Product Definition Position whose child does not exist", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15692"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.productDefinitionPositions[0].childProductDefinitionId = "product:missing";

  const validation = runShadowValidation(snapshot, model);

  assert.equal(validation.allMatch, false);
  assert.ok(validation.unmappableRules.some(item => item.code === "missing-child-product-definition"));
});

test("comparison matches rows by component identity instead of array position", () => {
  const component = (id, section, quantity, size) => ({
    "Component ID": id,
    Section: section,
    Quantity: quantity,
    Size: size
  });
  const current = { doors: [{ side: 1, components: [component("A", "Frame", 1, "10 x 20"), component("B", "Lock", 1, "3")] }] };
  const shadow = { doors: [{ side: 1, components: [component("B", "Lock", 1, "3"), component("C", "Frame", 1, "10 x 20")] }] };

  const comparison = compareResults(current, shadow);

  assert.equal(comparison.matches, false);
  assert.deepEqual(comparison.differences.map(item => item.kind), ["missing-shadow", "missing-current"]);
  assert.deepEqual(comparison.differences.map(item => item.componentId), ["A", "C"]);
  assert.deepEqual(comparison.differences[1].dimensions, ["10", "20"]);
});

test("comparison treats reordered duplicate identities as the same multiset", () => {
  const component = (quantity, size) => ({ "Component ID": "A", Section: "Frame", Quantity: quantity, Size: size });
  const current = { doors: [{ side: 1, components: [component(1, "10"), component(2, "20")] }] };
  const shadow = { doors: [{ side: 1, components: [component(2, "20"), component(1, "10")] }] };

  assert.equal(compareResults(current, shadow).matches, true);
});

test("comparison includes component group", () => {
  const component = group => ({ "Component ID": "A", "Component Group": group, Section: "Top", Quantity: "1", Size: "10" });
  const current = { doors: [{ side: 1, components: [component("Frame")] }] };
  const shadow = { doors: [{ side: 1, components: [component("Opening")] }] };

  assert.equal(compareResults(current, shadow).matches, false);
});

test("unmappable proposed rules are explicit and stop a false match", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  snapshot.productComponents[0]["Product ID"] = "missing-definition";

  const validation = runShadowValidation(snapshot);

  assert.equal(validation.allMatch, false);
  assert.ok(validation.unmappableRules.some(item => item.code === "missing-required-field" && item.field === "productDefinitionId"));
});

test("a nonexistent proposed definition is unmappable instead of a false match", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.productDefinitionComponents[0].productDefinitionId = "product:DOES-NOT-EXIST";

  const validation = runShadowValidation(snapshot, model);

  assert.equal(validation.allMatch, false);
  assert.equal(validation.unmappableRules[0].code, "missing-product-definition");
});

test("a proposed-model rule change produces a shadow difference", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.productDefinitionComponents[0].quantityRule = "99";

  const validation = runShadowValidation(snapshot, model);

  assert.equal(validation.allMatch, false);
  assert.ok(validation.cases[0].comparison.differences.some(item => item.kind === "changed"));
});

test("a proposed component change is used by the shadow calculation", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.components.find(item => item["Component ID"] === "1").Description = "Changed Cross Tube";

  const validation = runShadowValidation(snapshot, model);

  assert.equal(validation.allMatch, false);
  assert.ok(validation.cases[0].comparison.differences.length > 0);
});

test("validation is deterministic and does not mutate its snapshot", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const before = structuredClone(snapshot);

  const first = runShadowValidation(snapshot);
  const second = runShadowValidation(snapshot);

  assert.deepEqual(first, second);
  assert.deepEqual(snapshot, before);
});

test("CLI replays an imported sanitized snapshot and writes a readable report", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-import-"));
  const snapshotPath = path.join(directory, "snapshot.json");
  const database = path.join(directory, "shadow.sqlite");
  const report = path.join(directory, "report.txt");
  fs.writeFileSync(snapshotPath, JSON.stringify(captureSnapshot(createCsvDataProvider(), ["15681"])));

  const result = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--database=${database}`, `--report=${report}`], { encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.match(fs.readFileSync(report, "utf8"), /Door 15681 \(Single\): MATCH/);
  assert.match(fs.readFileSync(report, "utf8"), /Unmappable rules: none/);
});

test("CLI validates an imported proposed model and never labels invalid mapping MATCH", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-model-"));
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.productDefinitionComponents[0].productDefinitionId = "product:DOES-NOT-EXIST";
  const snapshotPath = path.join(directory, "snapshot.json");
  const modelPath = path.join(directory, "model.json");
  const report = path.join(directory, "report.txt");
  fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));
  fs.writeFileSync(modelPath, JSON.stringify(model));

  const result = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--model=${modelPath}`, `--database=${path.join(directory, "shadow.sqlite")}`, `--report=${report}`], { encoding: "utf8" });
  const text = fs.readFileSync(report, "utf8");

  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /15681 \(Single\): INVALID/);
  assert.doesNotMatch(result.stdout, /15681 \(Single\): MATCH/);
  assert.match(text, /Door 15681 \(Single\): INVALID/);
  assert.doesNotMatch(text, /Door 15681 \(Single\): MATCH/);
  assert.match(text, /missing-product-definition/);
});

test("CLI reports malformed independent models as INVALID instead of crashing", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-malformed-model-"));
  const snapshotPath = path.join(directory, "snapshot.json");
  const modelPath = path.join(directory, "model.json");
  const report = path.join(directory, "report.txt");
  fs.writeFileSync(snapshotPath, JSON.stringify(captureSnapshot(createCsvDataProvider(), ["15681"])));
  fs.writeFileSync(modelPath, JSON.stringify({
    definitions: [null, { id: "product:F126", sourceId: "F126" }],
    productDefinitionComponents: [null, { id: "pdc:broken" }],
    components: [null]
  }));

  const result = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--model=${modelPath}`, `--database=${path.join(directory, "shadow.sqlite")}`, `--report=${report}`], { encoding: "utf8" });

  assert.equal(result.status, 2, result.stderr);
  assert.match(fs.readFileSync(report, "utf8"), /invalid-model-row/);
  assert.match(fs.readFileSync(report, "utf8"), /missing-required-field/);
  assert.match(fs.readFileSync(report, "utf8"), /collection=definitions, index=1, field=name/);
});

test("CLI rejects null and empty required model fields", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-null-model-"));
  const snapshotPath = path.join(directory, "snapshot.json");
  const nullModelPath = path.join(directory, "null-model.json");
  const report = path.join(directory, "report.txt");
  fs.writeFileSync(snapshotPath, JSON.stringify(captureSnapshot(createCsvDataProvider(), ["15681"])));
  fs.writeFileSync(nullModelPath, "null");

  const nullResult = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--model=${nullModelPath}`, `--database=${path.join(directory, "null.sqlite")}`, `--report=${report}`], { encoding: "utf8" });

  assert.equal(nullResult.status, 2, nullResult.stderr);
  assert.match(fs.readFileSync(report, "utf8"), /missing-model-field/);

  const model = mapSnapshotToProposedModel(JSON.parse(fs.readFileSync(snapshotPath, "utf8")));
  model.definitions[0].name = "";
  fs.writeFileSync(nullModelPath, JSON.stringify(model));
  const emptyResult = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--model=${nullModelPath}`, `--database=${path.join(directory, "empty.sqlite")}`, `--report=${report}`], { encoding: "utf8" });

  assert.equal(emptyResult.status, 2, emptyResult.stderr);
  assert.match(fs.readFileSync(report, "utf8"), /invalid-required-field.*field=name/);
});

test("empty snapshots are INVALID instead of vacuous MATCH", () => {
  const validation = runShadowValidation({
    capturedAt: "2026-01-01T00:00:00.000Z",
    staticTables: {},
    doors: [],
    products: [],
    components: [],
    productComponents: []
  });

  assert.equal(validation.allMatch, false);
  assert.ok(validation.unmappableRules.some(item => item.code === "missing-snapshot-case"));
});

test("malformed snapshot rows are reported INVALID instead of crashing", () => {
  const validation = runShadowValidation({
    capturedAt: "2026-01-01T00:00:00.000Z",
    staticTables: {},
    doors: [null],
    products: [],
    components: [],
    productComponents: []
  });

  assert.equal(validation.allMatch, false);
  assert.ok(validation.unmappableRules.some(item => item.code === "invalid-snapshot-row" && item.collection === "doors"));
});

test("readable report shows current and shadow values for changes", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-readable-diff-"));
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15681"]);
  const model = mapSnapshotToProposedModel(snapshot);
  model.productDefinitionComponents[0].quantityRule = "99";
  const snapshotPath = path.join(directory, "snapshot.json");
  const modelPath = path.join(directory, "model.json");
  const report = path.join(directory, "report.txt");
  fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));
  fs.writeFileSync(modelPath, JSON.stringify(model));

  const result = spawnSync("node", ["scripts/run-shadow-validation.js", `--snapshot=${snapshotPath}`, `--model=${modelPath}`, `--database=${path.join(directory, "shadow.sqlite")}`, `--report=${report}`], { encoding: "utf8" });

  assert.equal(result.status, 2, result.stderr);
  assert.match(fs.readFileSync(report, "utf8"), /current quantity 1, dimensions .* -> shadow quantity 99, dimensions/);
});

test("local SQLite store persists definitions, results, and comparisons", () => {
  const snapshot = captureSnapshot(createCsvDataProvider(), ["15692"]);
  const validation = runShadowValidation(snapshot);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "door-shadow-"));
  const database = path.join(directory, "shadow.sqlite");
  const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
  const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];
  const result = spawnSync(pythonCommand, [...pythonArgs, "scripts/shadow_store.py", "--database", database], {
    input: JSON.stringify({ snapshot, ...validation }), encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(database), true);
  const query = spawnSync(pythonCommand, [...pythonArgs, "-c", "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('select count(*) from calculation_comparisons').fetchone()[0])", database], { encoding: "utf8" });
  assert.equal(query.status, 0, query.stderr);
  assert.equal(query.stdout.trim(), "1");
  const componentQuery = spawnSync(pythonCommand, [...pythonArgs, "-c", "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('select count(*) from proposed_components').fetchone()[0])", database], { encoding: "utf8" });
  assert.equal(componentQuery.status, 0, componentQuery.stderr);
  assert.ok(Number(componentQuery.stdout.trim()) > 0);
  const positionQuery = spawnSync(pythonCommand, [...pythonArgs, "-c", "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('select count(*) from product_definition_positions').fetchone()[0])", database], { encoding: "utf8" });
  assert.equal(positionQuery.status, 0, positionQuery.stderr);
  assert.equal(positionQuery.stdout.trim(), "2");
});
