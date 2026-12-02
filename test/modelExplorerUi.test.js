import assert from "node:assert/strict";
import test from "node:test";

import {
  parseRoute,
  renderModuleRecords,
  renderRecordDetail
} from "../public/model-explorer/app.js";

test("module list links records into the record-detail route", () => {
  const route = parseRoute("#product-definitions");
  assert.deepEqual(route, { module: "product-definitions", recordId: null });

  const html = renderModuleRecords(
    { id: "product-definitions", label: "Product Definitions" },
    [{ id: "assembly:Patio:S101:Tube-S", name: "S101 Patio assembly", definition_type: "Assembly" }]
  );

  assert.match(html, /S101 Patio assembly/);
  assert.match(html, /#product-definitions\/assembly%3APatio%3AS101%3ATube-S/);
});

test("record detail links parent and child Product Definitions from related positions", () => {
  const route = parseRoute("#product-definitions/assembly%3APatio%3AS101%3ATube-S");
  assert.equal(route.recordId, "assembly:Patio:S101:Tube-S");

  const html = renderRecordDetail(
    { id: "product-definitions", label: "Product Definitions" },
    {
      record: { id: route.recordId, name: "S101 Patio assembly", definition_type: "Assembly" },
      related: {
        positions: [{
          id: "position:1",
          parent_definition_id: route.recordId,
          child_definition_id: "product:Tube-S",
          position: "Side 3",
          role: "DoorSide",
          sequence: 3,
          quantity: 1
        }],
        components: []
      }
    }
  );

  assert.match(html, /Side 3/);
  assert.match(html, /#product-definitions\/product%3ATube-S/);
  assert.match(html, /#product-definition-positions\/position%3A1/);
});
