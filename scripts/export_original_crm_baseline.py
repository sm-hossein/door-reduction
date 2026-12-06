"""Export the latest immutable CRM baseline snapshot for the Node provider."""

from __future__ import annotations

import argparse
import json
import sqlite3
from pathlib import Path


def load_json_rows(connection: sqlite3.Connection, table: str, snapshot_id: int) -> list[dict]:
    return [json.loads(row[0]) for row in connection.execute(
        f"SELECT record_json FROM {table} WHERE snapshot_id=? ORDER BY record_id", (snapshot_id,)
    )]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    args = parser.parse_args()
    with sqlite3.connect(args.database) as connection:
        snapshot = connection.execute(
            "SELECT id, source_sha256 FROM catalog_snapshots ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not snapshot:
            raise RuntimeError("No original CRM catalog snapshot exists")
        static_tables: dict[str, list[dict]] = {}
        for name, row_json in connection.execute(
            "SELECT table_name, row_json FROM static_tables WHERE snapshot_id=? ORDER BY table_name, row_index",
            (snapshot[0],),
        ):
            static_tables.setdefault(name, []).append(json.loads(row_json))
        result = {
            "snapshotId": snapshot[0],
            "sourceSha256": snapshot[1],
            "productDefinitions": load_json_rows(connection, "product_definitions", snapshot[0]),
            "components": load_json_rows(connection, "components", snapshot[0]),
            "productDefinitionComponents": load_json_rows(
                connection, "product_definition_components", snapshot[0]
            ),
            "staticTables": static_tables,
        }
    print(json.dumps(result, separators=(",", ":")))


if __name__ == "__main__":
    main()
