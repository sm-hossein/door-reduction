"""Import a read-only Zoho CRM Door catalog export into the local explorer database."""

from __future__ import annotations

import argparse
import csv
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from shadow_store import SCHEMA


DEFINITION_COLUMNS = (
    "description", "product_type", "default_lock", "glass_type", "rating", "record_status"
)


def ensure_schema(connection: sqlite3.Connection) -> None:
    connection.executescript(SCHEMA)
    run_columns = {row[1] for row in connection.execute("PRAGMA table_info(runs)")}
    if "run_kind" not in run_columns:
        connection.execute("ALTER TABLE runs ADD COLUMN run_kind TEXT NOT NULL DEFAULT 'validation'")
    definition_columns = {row[1] for row in connection.execute("PRAGMA table_info(product_definitions)")}
    for name in DEFINITION_COLUMNS:
        if name not in definition_columns:
            connection.execute(f"ALTER TABLE product_definitions ADD COLUMN {name} TEXT")
    component_columns = {row[1] for row in connection.execute("PRAGMA table_info(product_definition_components)")}
    if "measurement" not in component_columns:
        connection.execute("ALTER TABLE product_definition_components ADD COLUMN measurement TEXT")
    if "source_product_id" not in component_columns:
        connection.execute("ALTER TABLE product_definition_components ADD COLUMN source_product_id TEXT")


def javascript_array(path: Path) -> list:
    text = path.read_text(encoding="utf-8")
    return json.loads(text[text.index("["):text.rindex("]") + 1])


def reduction_static_tables(source_dir: Path) -> dict[str, list[dict]]:
    return {
        "ReferenceCodes": [dict(zip(
            ("Reference ID", "Reference Key", "Reference Code", "Reference Description"), row
        )) for row in javascript_array(source_dir / "referenceCodes.js")],
        "DoorType": [dict(zip(("Type ID", "Type", "Side"), row))
                     for row in javascript_array(source_dir / "doorTypes.js")],
        "Fractions": [dict(zip(
            ("Fraction ID", "Description", "Numerator", "Denominator", "Decimal"), row
        )) for row in javascript_array(source_dir / "fractions.js")],
        "ComponentSizeRules": [dict(zip(
            ("Size ID", "Product Type", "Group", "Category", "Section", "Sizing Rule"), row
        )) for row in javascript_array(source_dir / "componentSizeRules.js")],
    }


def value(record: dict, key: str) -> str:
    raw = record.get(key)
    if raw is None:
        return ""
    if isinstance(raw, dict):
        raw = raw.get("name", raw.get("id", ""))
    return str(raw).strip()


def csv_rows(path: Path) -> list[dict]:
    with path.open(encoding="utf-8-sig", errors="replace", newline="") as handle:
        return list(csv.DictReader(handle))


def node_csv_rows(path: Path) -> list[dict]:
    """Match the intentionally simple CSV reader used by the original Node provider."""
    text = path.read_text(encoding="utf-8-sig", errors="replace").strip()
    if not text:
        return []
    lines = text.splitlines()
    headers = [header.strip() for header in lines[0].split(",")]
    return [
        {header: (values[index] if index < len(values) else "").strip()
         for index, header in enumerate(headers)}
        for line in lines[1:] if line.strip()
        for values in [line.split(",")]
    ]


def include_referenced_secondary_products(payload: dict, data_dir: Path) -> dict:
    payload = {key: list(items) if isinstance(items, list) else items for key, items in payload.items()}
    existing_names = {value(item, "Name") for item in payload.get("productDefinitions", [])}
    product_rows = csv_rows(data_dir / "Product.csv")
    product_by_name = {value(item, "Product ID"): item for item in product_rows}
    door_rows = csv_rows(data_dir / "Door.csv")
    secondary_names = {
        value(item, "Secondary Product ID") for item in door_rows
        if value(item, "Secondary Product ID")
    }
    gate_names = {
        value(item, "Product ID") for item in door_rows
        if value(product_by_name.get(value(item, "Product ID"), {}), "Product Type") == "Gate"
    }
    required_names = (secondary_names | gate_names) - existing_names
    products = [item for item in product_rows if value(item, "Product ID") in required_names]
    synthetic_ids = {value(item, "Product ID"): f"legacy-product:{value(item, 'Product ID')}" for item in products}
    payload["productDefinitions"].extend({
        "id": synthetic_ids[value(item, "Product ID")],
        "Name": value(item, "Product ID"),
        "Description": value(item, "Description"),
        "Product_Type": value(item, "Product Type"),
        "Default_Lock": value(item, "Default Lock"),
        "Glass_Type": value(item, "Glass Type"),
        "Rating": value(item, "Rating"),
        "Record_Status__s": "Available",
    } for item in products)

    supplemental_specifications = [
        item for item in csv_rows(data_dir / "ProductComponent.csv")
        if value(item, "Product ID") in synthetic_ids
    ]
    payload["productDefinitionComponents"].extend({
        "id": f"legacy-pdc:{value(item, 'Product Component ID')}",
        "Product_Definition": {"id": synthetic_ids[value(item, "Product ID")]},
        "Component": {"id": value(item, "Component ID")},
        "Group": value(item, "Group"),
        "Section": value(item, "Section"),
        "Side": value(item, "Side"),
        "Quantity": value(item, "Quantity"),
        "Measurement": value(item, "Measurement"),
    } for item in supplemental_specifications)

    existing_component_ids = {value(item, "Component_ID") for item in payload.get("components", [])}
    required_component_ids = {value(item, "Component ID") for item in supplemental_specifications}
    payload["components"].extend({
        "id": value(item, "Component ID"),
        "Component_ID": value(item, "Component ID"),
        "Name": value(item, "Description"),
        "Description": value(item, "Description"),
        "Group": value(item, "Group"),
        "Category": value(item, "Category"),
    } for item in csv_rows(data_dir / "Component.csv")
      if value(item, "Component ID") in required_component_ids - existing_component_ids)
    return payload


def reconcile_legacy_reduction_data(payload: dict, data_dir: Path) -> dict:
    """Use legacy reduction rows while preserving CRM identities and the composed model."""
    payload = {key: list(items) if isinstance(items, list) else items for key, items in payload.items()}
    crm_components = list(payload.get("components", []))
    crm_specifications = list(payload.get("productDefinitionComponents", []))
    products = {value(item, "Product ID"): item for item in node_csv_rows(data_dir / "Product.csv")}
    definitions = payload.get("productDefinitions", [])
    definition_ids = {value(item, "Name"): value(item, "id") for item in definitions}
    definition_names_by_id = {value(item, "id"): value(item, "Name") for item in definitions}
    opening_names = {
        value(item, "Door_Type") for item in payload.get("productDefinitionComponents", [])
        if not value(item.get("Product_Definition") or {}, "id") and value(item, "Door_Type")
    }

    for definition in definitions:
        product = products.get(value(definition, "Name"))
        if not product:
            continue
        definition.update({
            "Description": value(product, "Description"),
            "Product_Type": value(product, "Product Type"),
            "Default_Lock": value(product, "Default Lock"),
            "Glass_Type": value(product, "Glass Type"),
            "Rating": value(product, "Rating"),
        })

    legacy_components = [{
        "id": value(item, "Component ID"),
        "Component_ID": value(item, "Component ID"),
        "Name": value(item, "Description"),
        "Description": value(item, "Description"),
        "Group": value(item, "Group"),
        "Category": value(item, "Category"),
    } for item in node_csv_rows(data_dir / "Component.csv")]

    preserved_specifications = [
        item for item in crm_specifications
        if definition_names_by_id.get(value(item.get("Product_Definition") or {}, "id")) not in products
        and value(item.get("Product_Definition") or {}, "id")
    ]
    preserved_component_ids = {
        value(item.get("Component") or {}, "id") for item in preserved_specifications
    }
    payload["components"] = legacy_components + [
        item for item in crm_components if value(item, "id") in preserved_component_ids
    ]

    payload["productDefinitionComponents"] = preserved_specifications
    for item in node_csv_rows(data_dir / "ProductComponent.csv"):
        product_id = value(item, "Product ID")
        if product_id not in definition_ids and product_id not in opening_names:
            continue
        specification = {
            "id": f"legacy-pdc:{value(item, 'Product Component ID')}",
            "Component": {"id": value(item, "Component ID")},
            "Group": value(item, "Group"),
            "Section": value(item, "Section"),
            "Side": value(item, "Side"),
            "Quantity": value(item, "Quantity"),
            "Measurement": value(item, "Measurement"),
        }
        if product_id in definition_ids:
            specification["Product_Definition"] = {
                "id": definition_ids[product_id], "name": product_id,
            }
        else:
            specification["Door_Type"] = product_id
        payload["productDefinitionComponents"].append(specification)
    return payload


def import_catalog(
    database: Path, payload: dict, doors: list[dict] | None = None,
    static_tables: dict[str, list[dict]] | None = None,
) -> tuple[int, dict[str, int]]:
    definitions = payload.get("productDefinitions", [])
    specifications = payload.get("productDefinitionComponents", [])
    components = payload.get("components", [])
    definition_by_crm_id = {value(item, "id"): f"product:{value(item, 'Name')}" for item in definitions}
    definition_name_by_crm_id = {value(item, "id"): value(item, "Name") for item in definitions}
    component_by_crm_id = {
        value(item, "id"): value(item, "Component_ID") or value(item, "id") for item in components
    }

    database.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(database) as connection:
        ensure_schema(connection)
        cursor = connection.execute(
            "INSERT INTO runs(created_at, all_match, snapshot_json, run_kind) VALUES (?, 1, ?, 'crm-catalog')",
            (datetime.now(timezone.utc).isoformat(), json.dumps({"source": "Zoho CRM read-only export"})),
        )
        run_id = int(cursor.lastrowid)
        for door in doors or []:
            connection.execute(
                "INSERT INTO reduction_inputs VALUES (?, ?, ?)",
                (run_id, value(door, "Door ID"), json.dumps(door, sort_keys=True)),
            )
        for table_name, table_rows in (static_tables or {}).items():
            for row_index, row in enumerate(table_rows):
                connection.execute(
                    "INSERT INTO reduction_static_tables VALUES (?, ?, ?, ?)",
                    (run_id, table_name, row_index, json.dumps(row, sort_keys=True)),
                )
        for item in definitions:
            parent_id = definition_by_crm_id[value(item, "id")]
            parent_name = value(item, "Name")
            connection.execute(
                """
                INSERT INTO product_definitions(
                    run_id, definition_id, source_id, name, definition_type,
                    description, product_type, default_lock, glass_type, rating, record_status
                ) VALUES (?, ?, ?, ?, 'unit', ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id, parent_id, value(item, "id"), parent_name,
                    value(item, "Description"), value(item, "Product_Type"), value(item, "Default_Lock"),
                    value(item, "Glass_Type"), value(item, "Rating"), value(item, "Record_Status__s"),
                ),
            )
            for side_number in range(1, 4):
                child_id = f"{parent_id}:side:{side_number}"
                connection.execute(
                    """
                    INSERT INTO product_definitions(
                        run_id, definition_id, source_id, name, definition_type,
                        description, product_type, default_lock, glass_type, rating, record_status
                    ) VALUES (?, ?, ?, ?, 'side', ?, ?, '', '', '', ?)
                    """,
                    (
                        run_id, child_id, f"{value(item, 'id')}:side:{side_number}",
                        f"{parent_name} / Side {side_number}", f"Side {side_number} of {parent_name}",
                        value(item, "Product_Type"), value(item, "Record_Status__s"),
                    ),
                )
                connection.execute(
                    "INSERT INTO product_definition_positions VALUES (?, ?, ?, ?, ?, 'Door Side', ?, 1)",
                    (
                        run_id, f"position:{parent_id}:side:{side_number}", parent_id, child_id,
                        f"Side {side_number}", side_number,
                    ),
                )
        for item in components:
            component_id = component_by_crm_id[value(item, "id")]
            normalized = {
                "Component ID": component_id, "CRM Record ID": value(item, "id"),
                "Name": value(item, "Name"), "Description": value(item, "Description"),
                "Group": value(item, "Group"), "Category": value(item, "Category"),
            }
            connection.execute(
                "INSERT INTO proposed_components VALUES (?, ?, ?)",
                (run_id, component_id, json.dumps(normalized, sort_keys=True)),
            )
        imported_specifications = 0
        for item in specifications:
            definition_lookup = item.get("Product_Definition") or {}
            definition_id = definition_by_crm_id.get(value(definition_lookup, "id"))
            source_product_id = value(definition_lookup, "name") or definition_name_by_crm_id.get(
                value(definition_lookup, "id"), ""
            ) or value(item, "Door_Type")
            component_lookup = item.get("Component") or {}
            crm_component_id = value(component_lookup, "id")
            component_id = component_by_crm_id.get(crm_component_id, crm_component_id)
            if not component_id:
                continue
            targets = (
                [(f"{definition_id}:side:{side_number}", f":side:{side_number}") for side_number in range(1, 4)]
                if definition_id else [(None, "")]
            )
            for target_definition_id, id_suffix in targets:
                connection.execute(
                    """
                    INSERT INTO product_definition_components(
                        run_id, specification_id, definition_id, component_id,
                        group_name, section_name, side, quantity_rule, measurement, source_product_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        run_id, f"{value(item, 'id')}{id_suffix}", target_definition_id, component_id,
                        value(item, "Group"), value(item, "Section"), value(item, "Side"),
                        value(item, "Quantity"), value(item, "Measurement"), source_product_id,
                    ),
                )
                imported_specifications += 1
    return run_id, {
        "productDefinitions": len(definitions),
        "productDefinitionChildren": len(definitions) * 3,
        "productDefinitionPositions": len(definitions) * 3,
        "productDefinitionComponents": imported_specifications,
        "components": len(components),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--legacy-data-dir", type=Path)
    parser.add_argument("--static-table-dir", type=Path)
    args = parser.parse_args()
    payload = json.loads(args.input.read_text(encoding="utf-8"))
    if args.legacy_data_dir:
        payload = include_referenced_secondary_products(payload, args.legacy_data_dir)
        payload = reconcile_legacy_reduction_data(payload, args.legacy_data_dir)
    doors = node_csv_rows(args.legacy_data_dir / "Door.csv") if args.legacy_data_dir else []
    tables = reduction_static_tables(args.static_table_dir) if args.static_table_dir else {}
    run_id, counts = import_catalog(args.database, payload, doors, tables)
    print(json.dumps({"runId": run_id, **counts}, sort_keys=True))


if __name__ == "__main__":
    main()
