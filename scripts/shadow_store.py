"""Persist Door shadow-validation runs in a local SQLite database."""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path


SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, all_match INTEGER NOT NULL, snapshot_json TEXT NOT NULL, run_kind TEXT NOT NULL DEFAULT 'validation');
CREATE TABLE IF NOT EXISTS product_definitions (run_id INTEGER NOT NULL, definition_id TEXT NOT NULL, source_id TEXT NOT NULL, name TEXT NOT NULL, definition_type TEXT NOT NULL, description TEXT, product_type TEXT, default_lock TEXT, glass_type TEXT, rating TEXT, record_status TEXT);
CREATE TABLE IF NOT EXISTS product_definition_positions (run_id INTEGER NOT NULL, position_id TEXT NOT NULL, parent_definition_id TEXT NOT NULL, child_definition_id TEXT NOT NULL, position_name TEXT NOT NULL, role_name TEXT NOT NULL, sequence_number INTEGER NOT NULL, quantity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS product_definition_components (run_id INTEGER NOT NULL, specification_id TEXT NOT NULL, definition_id TEXT, component_id TEXT NOT NULL, group_name TEXT, section_name TEXT, side TEXT, quantity_rule TEXT, measurement TEXT, source_product_id TEXT);
CREATE TABLE IF NOT EXISTS reduction_inputs (run_id INTEGER NOT NULL, door_id TEXT NOT NULL, door_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reduction_static_tables (run_id INTEGER NOT NULL, table_name TEXT NOT NULL, row_index INTEGER NOT NULL, row_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS proposed_components (run_id INTEGER NOT NULL, component_id TEXT NOT NULL, component_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS results (run_id INTEGER NOT NULL, door_id TEXT NOT NULL, result_kind TEXT NOT NULL, result_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comparisons (run_id INTEGER NOT NULL, door_id TEXT NOT NULL, door_type TEXT, matches INTEGER NOT NULL, current_count INTEGER NOT NULL, shadow_count INTEGER NOT NULL, differences_json TEXT NOT NULL);
"""


def save(database: Path, payload: dict) -> int:
    database.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(database) as connection:
        connection.executescript(SCHEMA)
        columns = {row[1] for row in connection.execute("PRAGMA table_info(product_definition_components)")}
        if "measurement" not in columns:
            connection.execute("ALTER TABLE product_definition_components ADD COLUMN measurement TEXT")
        if "source_product_id" not in columns:
            connection.execute("ALTER TABLE product_definition_components ADD COLUMN source_product_id TEXT")
        run_columns = {row[1] for row in connection.execute("PRAGMA table_info(runs)")}
        if "run_kind" not in run_columns:
            connection.execute("ALTER TABLE runs ADD COLUMN run_kind TEXT NOT NULL DEFAULT 'validation'")
        definition_columns = {row[1] for row in connection.execute("PRAGMA table_info(product_definitions)")}
        for name in ("description", "product_type", "default_lock", "glass_type", "rating", "record_status"):
            if name not in definition_columns:
                connection.execute(f"ALTER TABLE product_definitions ADD COLUMN {name} TEXT")
        cursor = connection.execute(
            "INSERT INTO runs(created_at, all_match, snapshot_json) VALUES (?, ?, ?)",
            (payload.get("generatedAt", payload["snapshot"]["capturedAt"]), int(payload["allMatch"]), json.dumps(payload["snapshot"], sort_keys=True)),
        )
        run_id = int(cursor.lastrowid)
        for item in payload["model"]["definitions"]:
            connection.execute(
                "INSERT INTO product_definitions(run_id, definition_id, source_id, name, definition_type) VALUES (?, ?, ?, ?, ?)",
                (run_id, item["id"], item["sourceId"], item["name"], item["definitionType"]),
            )
        for item in payload["model"]["productDefinitionPositions"]:
            connection.execute(
                "INSERT INTO product_definition_positions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (run_id, item["id"], item["parentProductDefinitionId"], item["childProductDefinitionId"], item["position"], item["role"], item["sequence"], item["quantity"]),
            )
        for item in payload["model"]["productDefinitionComponents"]:
            connection.execute(
                """INSERT INTO product_definition_components(
                    run_id, specification_id, definition_id, component_id, group_name,
                    section_name, side, quantity_rule, measurement, source_product_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (run_id, item["id"], item.get("productDefinitionId"), item["componentId"], item["group"], item["section"], item["side"], item["quantityRule"], item["measurement"], item.get("sourceProductId")),
            )
        for item in payload["model"]["components"]:
            connection.execute(
                "INSERT INTO proposed_components VALUES (?, ?, ?)",
                (run_id, item["Component ID"], json.dumps(item, sort_keys=True)),
            )
        for case in payload["cases"]:
            for kind in ("currentResult", "shadowResult"):
                connection.execute("INSERT INTO results VALUES (?, ?, ?, ?)", (run_id, case["doorId"], kind, json.dumps(case[kind], sort_keys=True)))
            comparison = case["comparison"]
            connection.execute(
                "INSERT INTO comparisons VALUES (?, ?, ?, ?, ?, ?, ?)",
                (run_id, case["doorId"], case["doorType"], int(comparison["matches"]), comparison["currentCount"], comparison["shadowCount"], json.dumps(comparison["differences"], sort_keys=True)),
            )
        return run_id


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    args = parser.parse_args()
    payload = json.load(sys.stdin)
    print(save(args.database, payload))


if __name__ == "__main__":
    main()
