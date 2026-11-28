"""Persist Door shadow-validation runs in a local SQLite database."""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path


SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, all_match INTEGER NOT NULL, snapshot_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_definitions (run_id INTEGER NOT NULL, definition_id TEXT NOT NULL, source_id TEXT NOT NULL, name TEXT NOT NULL, definition_type TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_definition_components (run_id INTEGER NOT NULL, specification_id TEXT NOT NULL, definition_id TEXT, component_id TEXT NOT NULL, group_name TEXT, section_name TEXT, side TEXT, quantity_rule TEXT);
CREATE TABLE IF NOT EXISTS results (run_id INTEGER NOT NULL, door_id TEXT NOT NULL, result_kind TEXT NOT NULL, result_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comparisons (run_id INTEGER NOT NULL, door_id TEXT NOT NULL, door_type TEXT, matches INTEGER NOT NULL, current_count INTEGER NOT NULL, shadow_count INTEGER NOT NULL, differences_json TEXT NOT NULL);
"""


def save(database: Path, payload: dict) -> int:
    database.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(database) as connection:
        connection.executescript(SCHEMA)
        cursor = connection.execute(
            "INSERT INTO runs(created_at, all_match, snapshot_json) VALUES (?, ?, ?)",
            (payload["generatedAt"], int(payload["allMatch"]), json.dumps(payload["snapshot"], sort_keys=True)),
        )
        run_id = int(cursor.lastrowid)
        for item in payload["model"]["definitions"]:
            connection.execute(
                "INSERT INTO product_definitions VALUES (?, ?, ?, ?, ?)",
                (run_id, item["id"], item["sourceId"], item["name"], item["definitionType"]),
            )
        for item in payload["model"]["productDefinitionComponents"]:
            connection.execute(
                "INSERT INTO product_definition_components VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (run_id, item["id"], item.get("productDefinitionId"), item["componentId"], item["group"], item["section"], item["side"], item["quantityRule"]),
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
