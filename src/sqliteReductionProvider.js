import { spawnSync } from "node:child_process";

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

function loadCatalog(database) {
  const result = spawnSync(pythonCommand, [
    ...pythonArgs,
    "scripts/export_sqlite_reduction_catalog.py",
    "--database", database
  ], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(result.error?.message || result.stderr.trim() || `Unable to read local reduction catalog (${result.status})`);
  }
  return JSON.parse(result.stdout);
}

function productRow(definition, productId) {
  if (!definition) return null;
  return {
    "Zoho Record ID": definition.source_id,
    "Product ID": String(productId),
    "Description": definition.description || definition.name,
    "Product Type": definition.product_type || "",
    "Default Lock": definition.default_lock || "",
    "Glass Type": definition.glass_type || "",
    "Rating": definition.rating || ""
  };
}

function specificationRow(specification, productId) {
  return {
    "Product Component ID": specification.specification_id,
    "Product ID": String(productId),
    "Component ID": specification.component_id,
    "Group": specification.group_name || "",
    "Section": specification.section_name || "",
    "Side": specification.side || "",
    "Quantity": specification.quantity_rule || "",
    "Measurement": specification.measurement || ""
  };
}

export function createSqliteReductionProvider(baseProvider, database = ".shadow/door-shadow.sqlite") {
  const catalog = loadCatalog(database);
  const definitionsById = new Map(catalog.definitions.map(item => [item.definition_id, item]));
  const parentsByProductId = new Map(
    catalog.definitions
      .filter(item => item.definition_type === "unit")
      .map(item => [String(item.name), item])
  );
  const positionsByParent = new Map();
  for (const position of catalog.positions) {
    const positions = positionsByParent.get(position.parent_definition_id) || [];
    positions.push(position);
    positionsByParent.set(position.parent_definition_id, positions);
  }
  const specificationsByDefinition = new Map();
  for (const specification of catalog.productDefinitionComponents) {
    if (!specification.definition_id) continue;
    const specifications = specificationsByDefinition.get(specification.definition_id) || [];
    specifications.push(specification);
    specificationsByDefinition.set(specification.definition_id, specifications);
  }
  const componentsById = new Map(catalog.components.map(item => [String(item["Component ID"]), {
    ...item,
    "Description": item.Description || item.Name || ""
  }]));

  const sideDefinition = (productId, side) => {
    const parent = parentsByProductId.get(String(productId));
    if (!parent) return null;
    const position = (positionsByParent.get(parent.definition_id) || [])
      .find(item => String(item.sequence_number) === String(side));
    return position ? definitionsById.get(position.child_definition_id) || null : null;
  };
  const sideSpecifications = (productId, side) => {
    const definition = sideDefinition(productId, side);
    return definition ? specificationsByDefinition.get(definition.definition_id) || [] : [];
  };

  return {
    ...baseProvider,
    getProductById(productId) {
      const parent = parentsByProductId.get(String(productId));
      return productRow(parent, productId) || baseProvider.getProductById(productId);
    },
    getProductForSide(productId, side) {
      const child = sideDefinition(productId, side);
      const parent = parentsByProductId.get(String(productId));
      return (child && productRow(parent, productId)) || baseProvider.getProductById(productId);
    },
    getProductComponentsByProductId(productId) {
      const parent = parentsByProductId.get(String(productId));
      if (!parent) return baseProvider.getProductComponentsByProductId(productId);
      return (positionsByParent.get(parent.definition_id) || []).flatMap(position =>
        (specificationsByDefinition.get(position.child_definition_id) || [])
          .map(item => specificationRow(item, productId))
      );
    },
    getProductComponentsForSide(productId, side) {
      const specifications = sideSpecifications(productId, side);
      return specifications.length
        ? specifications.map(item => specificationRow(item, productId))
        : baseProvider.getProductComponentsByProductId(productId);
    },
    getComponentById(componentId) {
      return componentsById.get(String(componentId)) || baseProvider.getComponentById(componentId);
    },
    getComponentsByIds(componentIds) {
      return (componentIds || []).map(componentId =>
        componentsById.get(String(componentId)) || baseProvider.getComponentById(componentId)
      ).filter(Boolean);
    },
    hasLocalProductDefinition(productId) {
      return parentsByProductId.has(String(productId));
    },
    localCatalogRunId: catalog.runId
  };
}
