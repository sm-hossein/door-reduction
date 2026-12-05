"""Export the latest local CRM catalog run for the Node reduction adapter."""

from __future__ import annotations

import argparse
import json
import sqlite3
from pathlib import Path


def rows(connection: sqlite3.Connection, query: str, parameters: tuple = ()) -> list[dict]:
    cursor = connection.execute(query, parameters)
    columns = [item[0] for item in cursor.description]
    return [dict(zip(columns, record)) for record in cursor.fetchall()]


def export_catalog(database: Path) -> dict:
    with sqlite3.connect(database) as connection:
        run = connection.execute(
            "SELECT id FROM runs WHERE run_kind = 'crm-catalog' ORDER BY id DESC LIMIT 1"
        ).fetchone()
        if not run:
            raise RuntimeError("No crm-catalog run found in local SQLite database")
        run_id = int(run[0])
        definitions = rows(connection, "SELECT * FROM product_definitions WHERE run_id = ?", (run_id,))
        positions = rows(connection, "SELECT * FROM product_definition_positions WHERE run_id = ?", (run_id,))
        specifications = rows(
            connection, "SELECT * FROM product_definition_components WHERE run_id = ?", (run_id,)
        )
        components = [
            json.loads(item["component_json"])
            for item in rows(connection, "SELECT component_json FROM proposed_components WHERE run_id = ?", (run_id,))
        ]
    return {
        "runId": run_id,
        "definitions": definitions,
        "positions": positions,
        "productDefinitionComponents": specifications,
        "components": components,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(export_catalog(args.database), separators=(",", ":")))


if __name__ == "__main__":
    main()
