"""Add the local Classic Awning definition to a shared reduction-model SQLite database."""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from shadow_store import ensure_schema


PRODUCT_KEY = "RETRACTABLE AWNING - CLASSIC"
CATALOG_TABLES = (
    "product_definitions", "product_definition_positions",
    "product_definition_components", "configured_product_inputs",
    "reduction_static_tables", "proposed_components",
)


def _copy_catalog(connection: sqlite3.Connection, source_run_id: int, target_run_id: int) -> None:
    for table in CATALOG_TABLES:
        columns = [row[1] for row in connection.execute(f"PRAGMA table_info({table})")]
        non_run_columns = [column for column in columns if column != "run_id"]
        names = ", ".join(non_run_columns)
        placeholders = ", ".join("?" for _ in non_run_columns)
        for row in connection.execute(
            f"SELECT {names} FROM {table} WHERE run_id = ?", (source_run_id,)
        ):
            connection.execute(
                f"INSERT INTO {table}(run_id, {names}) VALUES (?, {placeholders})",
                (target_run_id, *row),
            )


def _validation_cases(path: Path | None) -> list[tuple[str, dict]]:
    if path is None:
        return []
    cases: dict[str, dict] = {}
    with path.open(encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            case = json.loads(line)
            inputs = case.get("input")
            input_hash = case.get("input_hash")
            if not isinstance(inputs, dict) or not isinstance(input_hash, str):
                raise ValueError(f"Invalid validation case at line {line_number}")
            if inputs.get("type") == PRODUCT_KEY:
                cases[input_hash] = inputs
    return sorted(cases.items())


def import_model(database: Path, manifest_path: Path, validation_path: Path | None = None) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    definition = manifest["productDefinition"]
    specifications = manifest["componentSpecifications"]
    generated_components = manifest.get("generatedComponents", [])
    component_by_requirement = {
        item["requirementKey"]: item for item in generated_components
    }
    cases = _validation_cases(validation_path)
    database.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(database) as connection:
        ensure_schema(connection)
        prior = connection.execute(
            "SELECT id FROM runs WHERE run_kind IN ('crm-catalog', 'shared-catalog') ORDER BY id DESC LIMIT 1"
        ).fetchone()
        cursor = connection.execute(
            "INSERT INTO runs(created_at, all_match, snapshot_json, run_kind) VALUES (?, 1, ?, 'shared-catalog')",
            (datetime.now(timezone.utc).isoformat(), json.dumps({
                "source": "RP1-T18 local Classic Awning model",
                "manifest": str(manifest_path),
                "compositionDecision": manifest["compositionDecision"],
            }, sort_keys=True)),
        )
        run_id = int(cursor.lastrowid)
        if prior:
            _copy_catalog(connection, int(prior[0]), run_id)
            connection.execute(
                "DELETE FROM configured_product_inputs WHERE run_id = ? AND input_id LIKE 'awning:classic:%'",
                (run_id,),
            )
            connection.execute(
                "DELETE FROM product_definition_components WHERE run_id = ? AND definition_id = ?",
                (run_id, definition["id"]),
            )
            connection.execute(
                "DELETE FROM product_definitions WHERE run_id = ? AND definition_id = ?",
                (run_id, definition["id"]),
            )
            connection.execute(
                "DELETE FROM proposed_components WHERE run_id = ? AND component_id LIKE 'classic.%'",
                (run_id,),
            )
        connection.execute(
            """INSERT INTO product_definitions(
                run_id, definition_id, source_id, name, definition_type, description,
                product_type, default_lock, glass_type, rating, record_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', '', ?)""",
            (run_id, definition["id"], definition["sourceId"], definition["name"],
             definition["definitionType"], definition["description"],
             definition["productType"], definition["recordStatus"]),
        )
        specification_by_requirement = {
            item["requirementKey"]: item for item in specifications
        }
        for component in generated_components:
            specification = specification_by_requirement[component["requirementKey"]]
            normalized = {
                "Component ID": component["componentId"],
                "Name": component["name"],
                "Description": f"Generated local Classic Awning component for {specification['section']}",
                "Group": specification["group"],
                "Category": component["category"],
                "Source Module": "Products",
                "Source Products": component["sourceProducts"],
                "Source Use": "Selected identity fields only; no live CRM dependency",
            }
            connection.execute(
                "INSERT INTO proposed_components VALUES (?, ?, ?)",
                (run_id, component["componentId"], json.dumps(normalized, sort_keys=True)),
            )
        for index, specification in enumerate(specifications, 1):
            generated_component = component_by_requirement.get(specification["requirementKey"])
            component_id = generated_component["componentId"] if generated_component else ""
            resolution_status = "generated-local" if generated_component else "unresolved"
            notes = (
                "Generated locally from selected Zoho CRM Products identity fields"
                if generated_component else "No suitable CRM Product source identified"
            )
            connection.execute(
                """INSERT INTO product_definition_components(
                    run_id, specification_id, definition_id, component_id, group_name,
                    section_name, side, quantity_rule, measurement, source_product_id,
                    requirement_key, applicability_kind, applicability_rule,
                    resolution_status, notes
                ) VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?)""",
                (run_id, f"classic-spec:{index:02d}", definition["id"], component_id, specification["group"],
                 specification["section"], specification["measurement"], PRODUCT_KEY,
                 specification["requirementKey"], specification["applicability"],
                 specification["rule"], resolution_status, notes),
            )
        for input_hash, inputs in cases:
            stored = {"Input ID": f"awning:classic:{input_hash}", "Product Definition Key": PRODUCT_KEY, **inputs}
            connection.execute(
                "INSERT INTO configured_product_inputs VALUES (?, ?, ?)",
                (run_id, stored["Input ID"], json.dumps(stored, sort_keys=True, separators=(",", ":"))),
            )
    return {
        "runId": run_id,
        "compositionDecision": manifest["compositionDecision"],
        "productDefinitions": 1,
        "productDefinitionPositions": 0,
        "componentSpecifications": len(specifications),
        "resolvedComponents": len(generated_components),
        "unresolvedComponents": len(specifications) - len(generated_components),
        "classicValidationCases": len(cases),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--manifest", type=Path, default=Path("data/product-definitions/classic-awning.json"))
    parser.add_argument("--validation-dataset", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    result = import_model(args.database, args.manifest, args.validation_dataset)
    if args.report:
        report = {
            "schemaVersion": 1,
            "task": "RP1-T18",
            "productDefinitionKey": PRODUCT_KEY,
            "sourceDatasetSha256": (
                hashlib.sha256(args.validation_dataset.read_bytes()).hexdigest()
                if args.validation_dataset else None
            ),
            **{key: value for key, value in result.items() if key != "runId"},
        }
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
