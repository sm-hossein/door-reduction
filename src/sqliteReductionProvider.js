import { spawnSync } from "node:child_process";

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

function loadCatalog(database) {
  const result = spawnSync(pythonCommand, [...pythonArgs,
    "scripts/export_sqlite_reduction_catalog.py", "--database", database
  ], { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(result.error?.message || result.stderr.trim() || `Unable to read local reduction catalog (${result.status})`);
  }
  return JSON.parse(result.stdout);
}

export function createSharedReductionModelFromCatalog(catalog) {
  const inputsById = new Map(catalog.configuredInputs.map(item => [String(item["Input ID"] || item["Door ID"]), item]));
  const definitionsById = new Map(catalog.definitions.map(item => [item.definition_id, item]));
  const definitionsByKey = new Map(catalog.definitions
    .filter(item => item.definition_type === "unit")
    .map(item => [String(item.name), item]));
  const positionsByParent = new Map();
  for (const position of catalog.positions) {
    const positions = positionsByParent.get(position.parent_definition_id) || [];
    positions.push(position);
    positionsByParent.set(position.parent_definition_id, positions);
  }
  const specificationsByDefinition = new Map();
  const unownedSpecifications = [];
  for (const specification of catalog.productDefinitionComponents) {
    if (!specification.definition_id) {
      unownedSpecifications.push(specification);
      continue;
    }
    const specifications = specificationsByDefinition.get(specification.definition_id) || [];
    specifications.push(specification);
    specificationsByDefinition.set(specification.definition_id, specifications);
  }
  const componentsById = new Map(catalog.components.map(item => [String(item["Component ID"]), {
    ...item, Description: item.Description || item.Name || ""
  }]));
  const positionedDefinition = (definitionKey, sequence) => {
    const parent = definitionsByKey.get(String(definitionKey));
    if (!parent) return null;
    const position = (positionsByParent.get(parent.definition_id) || [])
      .find(item => String(item.sequence_number) === String(sequence));
    return position ? definitionsById.get(position.child_definition_id) || null : null;
  };

  return {
    getReferenceTables: () => catalog.referenceTables,
    getConfiguredInputById: inputId => inputsById.get(String(inputId)) || null,
    getAllConfiguredInputs: () => catalog.configuredInputs,
    getProductDefinitionById: definitionId => definitionsById.get(String(definitionId)) || null,
    getProductDefinitionByKey: definitionKey => definitionsByKey.get(String(definitionKey)) || null,
    getPositionedDefinition: positionedDefinition,
    getComponentSpecificationsByDefinitionId: definitionId => specificationsByDefinition.get(String(definitionId)) || [],
    getComponentSpecificationsForPosition(definitionKey, sequence) {
      const definition = positionedDefinition(definitionKey, sequence);
      return definition ? specificationsByDefinition.get(definition.definition_id) || [] : [];
    },
    getUnownedComponentSpecifications: () => unownedSpecifications,
    getPositionsByParentDefinitionId: definitionId => positionsByParent.get(String(definitionId)) || [],
    getComponentById: componentId => componentsById.get(String(componentId)) || null,
    getComponentsByIds: componentIds => (componentIds || []).map(id => componentsById.get(String(id))).filter(Boolean),
    hasProductDefinition: definitionKey => definitionsByKey.has(String(definitionKey)),
    localCatalogRunId: catalog.runId
  };
}

function productRow(definition, productId) {
  if (!definition) return null;
  return {
    "Zoho Record ID": definition.source_id, "Product ID": String(productId),
    Description: definition.description || definition.name, "Product Type": definition.product_type || "",
    "Default Lock": definition.default_lock || "", "Glass Type": definition.glass_type || "", Rating: definition.rating || ""
  };
}

function specificationRow(specification, productId) {
  return {
    "Product Component ID": specification.specification_id, "Product ID": String(productId),
    "Component ID": specification.component_id, Group: specification.group_name || "",
    Section: specification.section_name || "", Side: specification.side || "",
    Quantity: specification.quantity_rule || "", Measurement: specification.measurement || ""
  };
}

export function createDoorReductionProvider(model) {
  return {
    getStaticTables: () => model.getReferenceTables(),
    getTables: () => model.getReferenceTables(),
    getDoorById: doorId => model.getConfiguredInputById(doorId),
    getDoorByJobNumber: jobNumber => model.getAllConfiguredInputs()
      .find(item => String(item["Job Number"]) === String(jobNumber)) || null,
    getAllDoors: () => model.getAllConfiguredInputs(),
    getProductById: productId => productRow(model.getProductDefinitionByKey(productId), productId),
    getProductForSide(productId, side) {
      return model.getPositionedDefinition(productId, side)
        ? productRow(model.getProductDefinitionByKey(productId), productId) : null;
    },
    getProductComponentsByProductId(productId) {
      const parent = model.getProductDefinitionByKey(productId);
      if (!parent) return [];
      return model.getPositionsByParentDefinitionId(parent.definition_id).flatMap(position =>
        model.getComponentSpecificationsByDefinitionId(position.child_definition_id)
          .map(item => specificationRow(item, productId)));
    },
    getProductComponentsForSide(productId, side) {
      return model.getComponentSpecificationsForPosition(productId, side)
        .map(item => specificationRow(item, productId));
    },
    getProductComponentsByDoorType(doorType) {
      return model.getUnownedComponentSpecifications()
        .filter(item => String(item.source_product_id) === String(doorType))
        .map(item => specificationRow(item, doorType));
    },
    getComponentById: componentId => model.getComponentById(componentId),
    getComponentsByIds: componentIds => model.getComponentsByIds(componentIds),
    hasLocalProductDefinition: productId => model.hasProductDefinition(productId),
    localCatalogRunId: model.localCatalogRunId
  };
}

export function createSharedReductionModel(database = ".shadow/reduction-model.sqlite") {
  return createSharedReductionModelFromCatalog(loadCatalog(database));
}

export function createSqliteReductionProvider(database = ".shadow/reduction-model.sqlite") {
  return createDoorReductionProvider(createSharedReductionModel(database));
}
