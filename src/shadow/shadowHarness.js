import { ExportDoorDataToJSON } from "../calcDoorOutput.js";

const cloneJsonValue = value => JSON.parse(JSON.stringify(value));

function sanitizedDoor(door) {
  return {
    ...cloneJsonValue(door),
    "Job Name": "[REDACTED]",
    "Order Notes": "[REDACTED]"
  };
}

export function captureSnapshot(provider, doorIds) {
  const doors = [];
  const products = new Map();
  const components = new Map();
  const productComponents = new Map();

  const loadProductComponents = productId => {
    const key = String(productId || "");
    if (!key || productComponents.has(key)) return;
    const rows = provider.getProductComponentsByProductId(key) || [];
    productComponents.set(key, cloneJsonValue(rows));
    for (const row of rows) {
      const componentId = String(row["Component ID"] || "");
      if (componentId && !components.has(componentId)) {
        const component = provider.getComponentById(componentId);
        if (component) components.set(componentId, cloneJsonValue(component));
      }
    }
  };

  for (const doorId of doorIds) {
    const door = provider.getDoorById(doorId);
    if (!door) throw new Error(`Door ${doorId} not found`);
    doors.push(sanitizedDoor(door));
    for (const productId of [door["Product ID"], door["Secondary Product ID"]]) {
      if (!productId) continue;
      const product = provider.getProductById(productId);
      if (product) products.set(String(productId), cloneJsonValue(product));
      loadProductComponents(productId);
    }
    loadProductComponents(door.Type);
  }

  return {
    capturedAt: new Date().toISOString(),
    source: "sanitized-local-fixture",
    staticTables: cloneJsonValue(provider.getStaticTables()),
    doors,
    products: [...products.values()],
    components: [...components.values()],
    productComponents: [...productComponents.entries()].flatMap(([ownerId, rows]) =>
      rows.map(row => ({ ...row, "Product ID": row["Product ID"] || ownerId }))
    )
  };
}

export function createSnapshotProvider(snapshot) {
  const byId = (rows, field) => new Map(rows.map(row => [String(row[field]), row]));
  const doors = byId(snapshot.doors, "Door ID");
  const products = byId(snapshot.products, "Product ID");
  const components = byId(snapshot.components, "Component ID");
  return {
    getStaticTables: () => snapshot.staticTables,
    getTables: () => snapshot.staticTables,
    getDoorById: id => doors.get(String(id)) || null,
    getProductById: id => products.get(String(id)) || null,
    getComponentById: id => components.get(String(id)) || null,
    getComponentsByIds: ids => ids.map(id => components.get(String(id))).filter(Boolean),
    getProductComponentsByProductId: id =>
      snapshot.productComponents.filter(row => String(row["Product ID"]) === String(id)),
    getProductComponentsByDoorType: type =>
      snapshot.productComponents.filter(row => String(row["Product ID"]) === String(type))
  };
}

function openingSides(snapshot, type) {
  const rows = Array.isArray(snapshot.staticTables?.DoorType) ? snapshot.staticTables.DoorType : [];
  const sides = rows
    .filter(row => String(row.Type) === type)
    .map(row => String(row.Side || "").trim())
    .filter(Boolean);
  return sides.length > 0 ? [...new Set(sides)] : ["1"];
}

export function mapSnapshotToProposedModel(snapshot) {
  const definitions = snapshot.products.map(product => ({
    id: `product:${product["Product ID"]}`,
    sourceId: String(product["Product ID"]),
    name: product.Description || String(product["Product ID"]),
    family: "Door",
    definitionType: "Product"
  }));
  const productDefinitionPositions = [];
  const configurationsByOpeningType = new Map();
  for (const door of snapshot.doors) {
    const type = String(door.Type);
    const primaryProductId = String(door["Product ID"] || "");
    const secondaryProductId = String(door["Secondary Product ID"] || "");
    if (!primaryProductId) continue;
    const configurations = configurationsByOpeningType.get(type) || new Map();
    configurations.set(`${primaryProductId}|${secondaryProductId}`, { primaryProductId, secondaryProductId });
    configurationsByOpeningType.set(type, configurations);
  }
  const openingTypes = [...new Set(snapshot.doors.map(door => String(door.Type)))];
  for (const type of openingTypes) {
    const sides = openingSides(snapshot, type);
    if (sides.length > 1) {
      for (const configuration of configurationsByOpeningType.get(type)?.values() || []) {
        const { primaryProductId, secondaryProductId } = configuration;
        const parentId = `assembly:${type}:${primaryProductId}:${secondaryProductId || "none"}`;
        definitions.push({
          id: parentId,
          sourceId: type,
          name: `${primaryProductId} ${type} assembly`,
          family: "Door",
          definitionType: "Assembly"
        });
        sides.forEach((side, index) => {
          const sideProductId = side === "3" && secondaryProductId ? secondaryProductId : primaryProductId;
          const childId = `product:${sideProductId}`;
          productDefinitionPositions.push({
            id: `position:${parentId}:side:${side}`,
            parentProductDefinitionId: parentId,
            childProductDefinitionId: childId,
            position: `Side ${side}`,
            role: "DoorSide",
            sequence: index + 1,
            quantity: 1
          });
        });
      }
      continue;
    }
    definitions.push({
      id: `opening:${type}`,
      sourceId: type,
      name: `${type} opening requirements`,
      family: "Door",
      definitionType: "OpeningScope"
    });
  }
  const definitionBySource = new Map(definitions.map(item => [item.sourceId, item]));
  const mapComponent = (row, productDefinitionId, idSuffix = "") => ({
    id: `pdc:${row["Product Component ID"]}${idSuffix}`,
    productDefinitionId,
    sourceProductId: String(row["Product ID"]),
    sourceProductComponentId: String(row["Product Component ID"]),
    componentId: String(row["Component ID"]),
    group: row.Group || "",
    section: row.Section || "",
    side: row.Side || "",
    quantityRule: String(row.Quantity || ""),
    measurement: row.Measurement || ""
  });
  const productDefinitionComponents = snapshot.productComponents.flatMap(row => {
    const sourceProductId = String(row["Product ID"]);
    const configurations = configurationsByOpeningType.get(sourceProductId);
    if (configurations && openingSides(snapshot, sourceProductId).length > 1) {
      return [...configurations.values()].map(({ primaryProductId, secondaryProductId }) => mapComponent(
        row,
        `assembly:${sourceProductId}:${primaryProductId}:${secondaryProductId || "none"}`,
        `:assembly:${primaryProductId}:${secondaryProductId || "none"}`
      ));
    }
    return [mapComponent(row, definitionBySource.get(sourceProductId)?.id)];
  });
  return {
    definitions,
    productDefinitionPositions,
    productDefinitionComponents,
    components: cloneJsonValue(snapshot.components),
    openQuestions: []
  };
}

export function createMappedProvider(snapshot, model) {
  const mapped = cloneJsonValue(snapshot);
  const definitionById = new Map(model.definitions.map(item => [item.id, item]));
  mapped.components = cloneJsonValue(model.components);
  mapped.productComponents = model.productDefinitionComponents.map(row => ({
    "Product Component ID": row.sourceProductComponentId,
    "Product ID": definitionById.get(row.productDefinitionId)?.sourceId || "",
    Quantity: row.quantityRule,
    Measurement: row.measurement,
    "Component ID": row.componentId,
    Section: row.section,
    Group: row.group,
    Side: row.side
  }));
  return createSnapshotProvider(mapped);
}

function parseDimensions(size) {
  return String(size || "").split(/\s+x\s+/i).map(value => value.trim()).filter(Boolean);
}

function normalizedRows(result) {
  return result.doors.flatMap(door => door.components.map(component => ({
    side: String(door.side),
    componentId: String(component["Component ID"] || ""),
    description: String(component["Raw Component Description"] || component["Component Description"] || ""),
    group: String(component["Component Group"] || ""),
    section: String(component.Section || ""),
    quantity: String(component.Quantity || ""),
    dimensions: parseDimensions(component.Size)
  })));
}

function rowsByIdentity(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const key = [row.side, row.componentId, row.description, row.group, row.section].join("|");
    const values = grouped.get(key) || [];
    values.push(row);
    grouped.set(key, values);
  }
  for (const values of grouped.values()) {
    values.sort((a, b) => JSON.stringify([a.quantity, a.dimensions]).localeCompare(JSON.stringify([b.quantity, b.dimensions])));
  }
  return grouped;
}

export function compareResults(currentResult, shadowResult) {
  const current = normalizedRows(currentResult);
  const shadow = normalizedRows(shadowResult);
  const currentByKey = rowsByIdentity(current);
  const shadowByKey = rowsByIdentity(shadow);
  const keys = [...new Set([...currentByKey.keys(), ...shadowByKey.keys()])].sort();
  const differences = [];
  for (const key of keys) {
    const currentRows = currentByKey.get(key) || [];
    const shadowRows = shadowByKey.get(key) || [];
    const length = Math.max(currentRows.length, shadowRows.length);
    for (let index = 0; index < length; index += 1) {
      const currentRow = currentRows[index] || null;
      const shadowRow = shadowRows[index] || null;
      if (JSON.stringify(currentRow) === JSON.stringify(shadowRow)) continue;
      const row = shadowRow || currentRow;
      differences.push({
        kind: currentRow ? (shadowRow ? "changed" : "missing-shadow") : "missing-current",
        componentId: row.componentId,
        section: row.section,
        quantity: row.quantity,
        dimensions: row.dimensions,
        current: currentRow,
        shadow: shadowRow
      });
    }
  }
  return { matches: differences.length === 0, currentCount: current.length, shadowCount: shadow.length, differences };
}

const quietContext = () => ({ log: { INFO() {}, WARN() {}, ERROR() {} } });

const requiredModelFields = {
  definitions: ["id", "sourceId", "name", "definitionType"],
  productDefinitionPositions: ["id", "parentProductDefinitionId", "childProductDefinitionId", "position", "role", "sequence", "quantity"],
  productDefinitionComponents: ["id", "productDefinitionId", "sourceProductComponentId", "componentId", "group", "section", "side", "quantityRule", "measurement"],
  components: ["Component ID", "Description"]
};
const emptyAllowedFields = new Set(["side"]);

function validRequiredValue(field, value) {
  if (field === "sequence" || field === "quantity") return Number.isInteger(value) && value > 0;
  return typeof value === "string" && (emptyAllowedFields.has(field) || value.trim() !== "");
}

function normalizeProposedModel(model) {
  const objectRows = field => Array.isArray(model?.[field])
    ? model[field].filter(item =>
      item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      requiredModelFields[field].every(required => Object.hasOwn(item, required) && validRequiredValue(required, item[required]))
    )
    : [];
  return {
    ...model,
    definitions: objectRows("definitions"),
    productDefinitionPositions: objectRows("productDefinitionPositions"),
    productDefinitionComponents: objectRows("productDefinitionComponents"),
    components: objectRows("components")
  };
}

function findUnmappableRules(model, rawModel) {
  const missingFields = ["definitions", "productDefinitionPositions", "productDefinitionComponents", "components"].filter(field => !Array.isArray(rawModel?.[field]));
  const schemaFindings = [];
  if (rawModel) {
    for (const [collection, requiredFields] of Object.entries(requiredModelFields)) {
      if (!Array.isArray(rawModel[collection])) continue;
      rawModel[collection].forEach((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          schemaFindings.push({ code: "invalid-model-row", collection, index });
          return;
        }
        for (const field of requiredFields) {
          if (!Object.hasOwn(item, field) || item[field] === null || item[field] === undefined) {
            schemaFindings.push({ code: "missing-required-field", collection, index, field });
          } else if (!validRequiredValue(field, item[field])) {
            schemaFindings.push({ code: "invalid-required-field", collection, index, field });
          }
        }
      });
    }
  }
  const componentIds = new Set(model.components.map(item => String(item["Component ID"])));
  const definitionIds = new Set(model.definitions.map(item => item.id));
  const descriptionCounts = new Map();
  for (const component of model.components) {
    const description = String(component.Description || "");
    descriptionCounts.set(description, (descriptionCounts.get(description) || 0) + 1);
  }
  const findings = [...missingFields.map(field => ({ code: "missing-model-field", field })), ...schemaFindings];
  findings.push(...model.productDefinitionPositions.flatMap(item => {
    const findings = [];
    if (!definitionIds.has(item.parentProductDefinitionId)) findings.push({ code: "missing-parent-product-definition", positionId: item.id, productDefinitionId: item.parentProductDefinitionId });
    if (!definitionIds.has(item.childProductDefinitionId)) findings.push({ code: "missing-child-product-definition", positionId: item.id, productDefinitionId: item.childProductDefinitionId });
    return findings;
  }));
  findings.push(...model.productDefinitionComponents.flatMap(item => {
    const findings = [];
    if (!item.productDefinitionId || !definitionIds.has(item.productDefinitionId)) findings.push({ code: "missing-product-definition", specificationId: item.id, productDefinitionId: item.productDefinitionId || null });
    if (!componentIds.has(item.componentId)) findings.push({ code: "missing-component", specificationId: item.id, componentId: item.componentId });
    if (!item.quantityRule) findings.push({ code: "missing-quantity-rule", specificationId: item.id });
    if (!item.measurement) findings.push({ code: "missing-measurement", specificationId: item.id });
    return findings;
  }));
  for (const [description, count] of descriptionCounts) {
    if (description && count > 1) findings.push({ code: "ambiguous-component-identity", description });
  }
  return findings;
}

function addComponentIdentity(result, components) {
  const idsByDescription = new Map();
  for (const component of components) {
    const description = String(component.Description || "");
    const ids = idsByDescription.get(description) || [];
    ids.push(String(component["Component ID"]));
    idsByDescription.set(description, ids);
  }
  const identified = cloneJsonValue(result);
  for (const door of identified.doors) {
    for (const component of door.components) {
      const description = String(component["Raw Component Description"] || component["Component Description"] || "");
      const ids = idsByDescription.get(description) || [];
      component["Component ID"] = ids.length === 1 ? ids[0] : "";
    }
  }
  return identified;
}

function findSnapshotProblems(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return [{ code: "invalid-snapshot" }];
  }
  const findings = ["doors", "products", "components", "productComponents"]
    .filter(field => !Array.isArray(snapshot[field]))
    .map(field => ({ code: "missing-snapshot-field", field }));
  if (!snapshot.staticTables || typeof snapshot.staticTables !== "object" || Array.isArray(snapshot.staticTables)) {
    findings.push({ code: "missing-snapshot-field", field: "staticTables" });
  }
  if (Array.isArray(snapshot.doors) && snapshot.doors.length === 0) {
    findings.push({ code: "missing-snapshot-case" });
  }
  const requiredFields = {
    doors: ["Door ID", "Type"],
    products: ["Product ID"],
    components: ["Component ID", "Description"],
    productComponents: ["Product Component ID", "Product ID", "Component ID"]
  };
  for (const [collection, fields] of Object.entries(requiredFields)) {
    if (!Array.isArray(snapshot[collection])) continue;
    snapshot[collection].forEach((row, index) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        findings.push({ code: "invalid-snapshot-row", collection, index });
        return;
      }
      for (const field of fields) {
        if (!Object.hasOwn(row, field) || String(row[field] ?? "").trim() === "") {
          findings.push({ code: "missing-snapshot-row-field", collection, index, field });
        }
      }
    });
  }
  return findings;
}

export function runShadowValidation(snapshot, proposedModel) {
  const snapshotProblems = findSnapshotProblems(snapshot);
  if (snapshotProblems.length > 0) {
    const rawModel = proposedModel !== undefined ? cloneJsonValue(proposedModel) : { definitions: [], productDefinitionPositions: [], productDefinitionComponents: [], components: [] };
    const model = normalizeProposedModel(rawModel);
    return { model, unmappableRules: [...snapshotProblems, ...findUnmappableRules(model, rawModel)], cases: [], allMatch: false };
  }
  const currentProvider = createSnapshotProvider(snapshot);
  const rawModel = proposedModel !== undefined ? cloneJsonValue(proposedModel) : mapSnapshotToProposedModel(snapshot);
  const model = normalizeProposedModel(rawModel);
  const unmappableRules = findUnmappableRules(model, rawModel);
  const shadowProvider = createMappedProvider(snapshot, model);
  const cases = snapshot.doors.map(door => {
    const doorId = String(door["Door ID"]);
    const currentResult = addComponentIdentity(ExportDoorDataToJSON(quietContext(), { tables: snapshot.staticTables, provider: currentProvider }, doorId), snapshot.components);
    const shadowResult = addComponentIdentity(ExportDoorDataToJSON(quietContext(), { tables: snapshot.staticTables, provider: shadowProvider }, doorId), model.components);
    return { doorId, doorType: door.Type, currentResult, shadowResult, comparison: compareResults(currentResult, shadowResult) };
  });
  return { model, unmappableRules, cases, allMatch: unmappableRules.length === 0 && cases.every(item => item.comparison.matches) };
}
