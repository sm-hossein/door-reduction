import assert from "node:assert/strict";
import test from "node:test";

import {
  createClassicAwningAdapter,
  createReductionDispatcher
} from "../src/classicAwningAdapter.js";

test("shared dispatcher returns structured Classic Awning component rows", async () => {
  const adapter = createClassicAwningAdapter({
    engine: async (_context, io) => io.write({
      BackBar: "172-1/2",
      Projection: ["13'0", 2],
      Material: "Stock | 4861 Silica Stone",
      InstallTime: 1.5
    })
  });
  const dispatcher = createReductionDispatcher({ classicAwning: adapter });

  const result = await dispatcher.calculate({
    type: "RETRACTABLE AWNING - CLASSIC",
    functionType: "reduction"
  });

  assert.equal(result.productDefinitionKey, "RETRACTABLE AWNING - CLASSIC");
  assert.deepEqual(result.components.map(row => ({
    requirementKey: row.requirementKey,
    componentId: row.componentId,
    value: row.value
  })), [
    { requirementKey: "classic.frame.back-bar", componentId: "classic.back-bar", value: "172-1/2" },
    { requirementKey: "classic.frame.arms", componentId: "classic.projection-arm", value: { projection: "13'0", quantity: 2 } },
    { requirementKey: "classic.fabric.main", componentId: "classic.main-fabric", value: { material: "Stock | 4861 Silica Stone" } }
  ]);
  assert.deepEqual(result.attributes, { InstallTime: 1.5 });
  assert.deepEqual(result.legacyOutput, {
    BackBar: "172-1/2", Projection: ["13'0", 2],
    Material: "Stock | 4861 Silica Stone", InstallTime: 1.5
  });
});

test("shared dispatcher rejects unsupported products explicitly", async () => {
  const dispatcher = createReductionDispatcher({ classicAwning: createClassicAwningAdapter({
    engine: async () => {}
  }) });
  await assert.rejects(() => dispatcher.calculate({ type: "SOLAR SHADE" }), /No reduction adapter/);
});
