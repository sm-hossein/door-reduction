import { ExportDoorDataToJSON } from "../calcDoorOutput.js";

const copy = value => JSON.parse(JSON.stringify(value));

function sanitizedDoor(door) {
  return {
    ...copy(door),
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
    productComponents.set(key, copy(rows));
    for (const row of rows) {
      const componentId = String(row["Component ID"] || "");
      if (componentId && !components.has(componentId)) {
        const component = provider.getComponentById(componentId);
        if (component) components.set(componentId, copy(component));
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
      if (product) products.set(String(productId), copy(product));
      loadProductComponents(productId);
    }
    loadProductComponents(door.Type);
  }

  return {
    capturedAt: new Date().toISOString(),
    source: "sanitized-local-fixture",
    staticTables: copy(provider.getStaticTables()),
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

export function mapSnapshotToProposedModel(snapshot) {
  const definitions = snapshot.products.map(product => ({
    id: `product:${product["Product ID"]}`,
    sourceId: String(product["Product ID"]),
    name: product.Description || String(product["Product ID"]),
    family: "Door",
    definitionType: "Product"
  }));
  const openingTypes = [...new Set(snapshot.doors.map(door => String(door.Type)))];
  for (const type of openingTypes) {
    definitions.push({
      id: `opening:${type}`,
      sourceId: type,
      name: `${type} opening requirements`,
      family: "Door",
      definitionType: "OpeningScope"
    });
  }
  const definitionBySource = new Map(definitions.map(item => [item.sourceId, item]));
  const productDefinitionComponents = snapshot.productComponents.map(row => ({
    id: `pdc:${row["Product Component ID"]}`,
    productDefinitionId: definitionBySource.get(String(row["Product ID"]))?.id,
    sourceProductId: String(row["Product ID"]),
    sourceProductComponentId: String(row["Product Component ID"]),
    componentId: String(row["Component ID"]),
    group: row.Group || "",
    section: row.Section || "",
    side: row.Side || "",
    quantityRule: String(row.Quantity || ""),
    measurement: row.Measurement || ""
  }));
  return {
    definitions,
    productDefinitionComponents,
    components: copy(snapshot.components),
    openQuestions: ["Criteria for permitting child Product Definitions"]
  };
}

export function createMappedProvider(snapshot, model) {
  const mapped = copy(snapshot);
  mapped.productComponents = model.productDefinitionComponents.map(row => ({
    "Product Component ID": row.sourceProductComponentId,
    "Product ID": row.sourceProductId,
    Quantity: row.quantityRule,
    Measurement: row.measurement,
    "Component ID": row.componentId,
    Section: row.section,
    Group: row.group,
    Side: row.side
  }));
  return createSnapshotProvider(mapped);
}

function normalizedRows(result) {
  return result.doors.flatMap(door => door.components.map(component => ({
    side: String(door.side),
    component: String(component["Raw Component Description"] || component["Component Description"]),
    section: String(component.Section || ""),
    group: String(component["Component Group"] || ""),
    quantity: String(component.Quantity || ""),
    size: String(component.Size || "")
  }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

export function compareResults(currentResult, shadowResult) {
  const current = normalizedRows(currentResult);
  const shadow = normalizedRows(shadowResult);
  const length = Math.max(current.length, shadow.length);
  const differences = [];
  for (let index = 0; index < length; index += 1) {
    if (JSON.stringify(current[index]) !== JSON.stringify(shadow[index])) {
      differences.push({ index, current: current[index] || null, shadow: shadow[index] || null });
    }
  }
  return { matches: differences.length === 0, currentCount: current.length, shadowCount: shadow.length, differences };
}

const quietContext = () => ({ log: { INFO() {}, WARN() {}, ERROR() {} } });

export function runShadowValidation(snapshot) {
  const currentProvider = createSnapshotProvider(snapshot);
  const model = mapSnapshotToProposedModel(snapshot);
  const shadowProvider = createMappedProvider(snapshot, model);
  const cases = snapshot.doors.map(door => {
    const doorId = String(door["Door ID"]);
    const currentResult = ExportDoorDataToJSON(quietContext(), { tables: snapshot.staticTables, provider: currentProvider }, doorId);
    const shadowResult = ExportDoorDataToJSON(quietContext(), { tables: snapshot.staticTables, provider: shadowProvider }, doorId);
    return { doorId, doorType: door.Type, currentResult, shadowResult, comparison: compareResults(currentResult, shadowResult) };
  });
  return { model, cases, allMatch: cases.every(item => item.comparison.matches), generatedAt: new Date().toISOString() };
}
