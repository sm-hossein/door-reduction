"""Import an untouched CRM catalog export into a versioned baseline SQLite store."""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from import_crm_catalog import reduction_static_tables


SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS catalog_snapshots (
    id INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL,
    exported_at TEXT,
    source_sha256 TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS product_definitions (
    snapshot_id INTEGER NOT NULL,
    record_id TEXT NOT NULL,
    name TEXT NOT NULL,
    record_json TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id),
    FOREIGN KEY (snapshot_id) REFERENCES catalog_snapshots(id)
);
CREATE TABLE IF NOT EXISTS components (
    snapshot_id INTEGER NOT NULL,
    record_id TEXT NOT NULL,
    component_identity TEXT,
    record_json TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id),
    FOREIGN KEY (snapshot_id) REFERENCES catalog_snapshots(id)
);
CREATE TABLE IF NOT EXISTS product_definition_components (
    snapshot_id INTEGER NOT NULL,
    record_id TEXT NOT NULL,
    product_definition_id TEXT,
    door_type TEXT,
    record_json TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, record_id),
    FOREIGN KEY (snapshot_id) REFERENCES catalog_snapshots(id)
);
CREATE TABLE IF NOT EXISTS static_tables (
    snapshot_id INTEGER NOT NULL,
    table_name TEXT NOT NULL,
    row_index INTEGER NOT NULL,
    row_json TEXT NOT NULL,
    PRIMARY KEY (snapshot_id, table_name, row_index),
    FOREIGN KEY (snapshot_id) REFERENCES catalog_snapshots(id)
);
CREATE TABLE IF NOT EXISTS output_captures (
    id INTEGER PRIMARY KEY,
    snapshot_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    engine_commit TEXT NOT NULL,
    input_corpus_sha256 TEXT NOT NULL,
    case_count INTEGER NOT NULL,
    UNIQUE (snapshot_id, engine_commit, input_corpus_sha256),
    FOREIGN KEY (snapshot_id) REFERENCES catalog_snapshots(id)
);
CREATE TABLE IF NOT EXISTS original_outputs (
    capture_id INTEGER NOT NULL,
    input_index INTEGER NOT NULL,
    case_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    input_sha256 TEXT NOT NULL,
    output_sha256 TEXT,
    output_json TEXT,
    error_text TEXT,
    PRIMARY KEY (capture_id, input_index),
    FOREIGN KEY (capture_id) REFERENCES output_captures(id),
    CHECK ((output_json IS NULL) != (error_text IS NULL))
);
"""


def canonical(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--static-table-dir", required=True, type=Path)
    args = parser.parse_args()

    source_bytes = args.input.read_bytes()
    source_hash = hashlib.sha256(source_bytes).hexdigest()
    payload = json.loads(source_bytes)
    args.database.parent.mkdir(parents=True, exist_ok=True)

    with sqlite3.connect(args.database) as connection:
        connection.executescript(SCHEMA)
        existing = connection.execute(
            "SELECT id FROM catalog_snapshots WHERE source_sha256=?", (source_hash,)
        ).fetchone()
        if existing:
            snapshot_id = int(existing[0])
        else:
            cursor = connection.execute(
                "INSERT INTO catalog_snapshots(created_at, exported_at, source_sha256) VALUES (?, ?, ?)",
                (datetime.now(timezone.utc).isoformat(), payload.get("exportedAt"), source_hash),
            )
            snapshot_id = int(cursor.lastrowid)
            for record in payload.get("productDefinitions", []):
                connection.execute(
                    "INSERT INTO product_definitions VALUES (?, ?, ?, ?)",
                    (snapshot_id, str(record["id"]), str(record.get("Name", "")), canonical(record)),
                )
            for record in payload.get("components", []):
                connection.execute(
                    "INSERT INTO components VALUES (?, ?, ?, ?)",
                    (snapshot_id, str(record["id"]), str(record.get("Component_ID", "")), canonical(record)),
                )
            for record in payload.get("productDefinitionComponents", []):
                definition = record.get("Product_Definition") or {}
                connection.execute(
                    "INSERT INTO product_definition_components VALUES (?, ?, ?, ?, ?)",
                    (
                        snapshot_id, str(record["id"]), str(definition.get("id", "")) or None,
                        str(record.get("Door_Type", "")) or None, canonical(record),
                    ),
                )
            for table_name, rows in reduction_static_tables(args.static_table_dir).items():
                for index, row in enumerate(rows):
                    connection.execute(
                        "INSERT INTO static_tables VALUES (?, ?, ?, ?)",
                        (snapshot_id, table_name, index, canonical(row)),
                    )

        counts = {
            table: connection.execute(
                f"SELECT COUNT(*) FROM {table} WHERE snapshot_id=?", (snapshot_id,)
            ).fetchone()[0]
            for table in ("product_definitions", "components", "product_definition_components")
        }
    print(json.dumps({"snapshotId": snapshot_id, "sourceSha256": source_hash, **counts}, sort_keys=True))


if __name__ == "__main__":
    main()
