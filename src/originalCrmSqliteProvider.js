import { spawnSync } from "node:child_process";

const pythonCommand = process.env.PYTHON || (process.platform === "win32" ? "py" : "python3");
const pythonArgs = !process.env.PYTHON && process.platform === "win32" ? ["-3"] : [];

function scalar(value) {
  if (value == null) return "";
  if (typeof value === "object") return String(value.name || value.id || "");
  return String(value);
}

function load(database) {
  const result = spawnSync(pythonCommand, [
    ...pythonArgs, "scripts/export_original_crm_baseline.py", "--database", database
  ], { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr.trim() || "Unable to read original CRM baseline");
  return JSON.parse(result.stdout);
}

function product(record) {
  return record && {
    "Zoho Record ID": scalar(record.id),
    "Product ID": scalar(record.Name),
    "Description": scalar(record.Description),
    "Product Type": scalar(record.Product_Type),
    "Default Lock": scalar(record.Default_Lock),
    "Glass Type": scalar(record.Glass_Type),
    "Rating": scalar(record.Rating)
  };
}

function specification(record) {
  return {
    "Product Component ID": scalar(record.id),
    "Product ID": scalar(record.Product_Definition?.id),
    "Component ID": scalar(record.Component?.id),
    "Door Type": scalar(record.Door_Type),
    "Group": scalar(record.Group),
    "Section": scalar(record.Section),
    "Side": scalar(record.Side),
    "Quantity": scalar(record.Quantity),
    "Measurement": scalar(record.Measurement)
  };
}

export function createOriginalCrmSqliteProvider(database) {
  const catalog = load(database);
  const definitionsByName = new Map(catalog.productDefinitions.map(item => [String(item.Name), item]));
  const definitionsById = new Map(catalog.productDefinitions.map(item => [String(item.id), item]));
  const specifications = catalog.productDefinitionComponents.map(specification);
  const componentsById = new Map(catalog.components.map(item => [String(item.id), {
    "Component ID": String(item.id),
    "Description": scalar(item.Description || item.Name),
    "Group": scalar(item.Group),
    "Category": scalar(item.Category)
  }]));
  return {
    snapshotId: catalog.snapshotId,
    sourceSha256: catalog.sourceSha256,
    getStaticTables: () => catalog.staticTables,
    getTables: () => catalog.staticTables,
    getProductById(id) { return product(definitionsByName.get(String(id))); },
    getProductComponentsByProductId(id) {
      const definition = definitionsByName.get(String(id));
      return definition ? specifications.filter(item => item["Product ID"] === String(definition.id)) : [];
    },
    getProductComponentsByDoorType(type) {
      return specifications.filter(item => item["Door Type"] === String(type));
    },
    getComponentsByIds(ids) {
      return ids.map(id => componentsById.get(String(id))).filter(Boolean);
    },
    hasProduct(id) { return definitionsByName.has(String(id)); },
    getProductByRecordId(id) { return product(definitionsById.get(String(id))); }
  };
}
