import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createCsvDataProvider } from "../src/dataProvider.js";
import { captureSnapshot, runShadowValidation } from "../src/shadow/shadowHarness.js";

const CASE_COUNT = 5000;
const SEED_DOOR_ID = "35806";
const OUTPUT_DIRECTORY = path.resolve("test/fixtures/synthetic-door-corpus");
const FRACTIONS = ["0", "0.125", "0.25", "0.375", "0.5", "0.625", "0.75", "0.875"];

function syntheticDoor(seed, index) {
  const sequence = index + 1;
  return {
    ...structuredClone(seed),
    "Door ID": `SYN-PATIO-${String(sequence).padStart(5, "0")}`,
    "Job Number": `SYN-${String(sequence).padStart(5, "0")}`,
    "Job Name": "[SYNTHETIC]",
    "Order Notes": "[SYNTHETIC]",
    "Issue Date": "",
    "Due Date": "",
    Width: String(60 + (index % 10)),
    "Width Fraction": FRACTIONS[index % FRACTIONS.length],
    Height: String(78 + (Math.floor(index / 10) % 7)),
    "Height Fraction": FRACTIONS[Math.floor(index / 7) % FRACTIONS.length],
    "Door Width": String(32 + (Math.floor(index / 70) % 9)),
    "Door Width Fraction": FRACTIONS[Math.floor(index / 13) % FRACTIONS.length],
    Hinge: index % 2 === 0 ? "Left" : "Right",
    Operator: index % 2 === 0 ? "Left" : "Right"
  };
}

function stableGzip(value) {
  return zlib.gzipSync(`${JSON.stringify(value)}\n`, { level: 9, mtime: 0 });
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

const seedSnapshot = captureSnapshot(createCsvDataProvider(), [SEED_DOOR_ID]);
const snapshot = {
  ...seedSnapshot,
  capturedAt: "synthetic-deterministic",
  source: "synthetic-largest-valid-local-case",
  doors: Array.from({ length: CASE_COUNT }, (_, index) => syntheticDoor(seedSnapshot.doors[0], index))
};
const validation = runShadowValidation(snapshot);
if (!validation.allMatch || validation.cases.length !== CASE_COUNT) {
  throw new Error(`Synthetic corpus validation failed: ${validation.cases.length}/${CASE_COUNT} cases, allMatch=${validation.allMatch}`);
}

const expected = {
  formatVersion: 1,
  generator: "scripts/generate-synthetic-door-corpus.js",
  calculator: "current Node.js engine",
  cases: validation.cases.map(item => ({
    doorId: item.doorId,
    doorType: item.doorType,
    result: item.currentResult
  }))
};
const snapshotBuffer = stableGzip(snapshot);
const expectedBuffer = stableGzip(expected);
const componentCounts = validation.cases.map(item => item.comparison.currentCount);
const manifest = {
  formatVersion: 1,
  synthetic: true,
  deterministic: true,
  caseCount: CASE_COUNT,
  seedShape: {
    localDoorId: SEED_DOOR_ID,
    type: seedSnapshot.doors[0].Type,
    note: "Only calculation structure is reused; identity and customer-facing text are replaced."
  },
  coverage: {
    doorTypes: [...new Set(validation.cases.map(item => item.doorType))],
    minimumComponentsPerCase: Math.min(...componentCounts),
    maximumComponentsPerCase: Math.max(...componentCounts),
    totalExpectedComponentRows: componentCounts.reduce((sum, count) => sum + count, 0),
    shadowMatches: validation.cases.filter(item => item.comparison.matches).length,
    unmappableRules: validation.unmappableRules.length
  },
  artifacts: {
    "snapshot.json.gz": { sha256: sha256(snapshotBuffer), bytes: snapshotBuffer.length },
    "expected-results.json.gz": { sha256: sha256(expectedBuffer), bytes: expectedBuffer.length }
  }
};

fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "snapshot.json.gz"), snapshotBuffer);
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "expected-results.json.gz"), expectedBuffer);
fs.writeFileSync(path.join(OUTPUT_DIRECTORY, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
