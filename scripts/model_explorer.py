"""Serve a local, read-only browser for a Door shadow-validation SQLite database."""

from __future__ import annotations

import argparse
import json
import mimetypes
import sqlite3
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse, parse_qs


MODULES = [
    {"id": "product-definitions", "label": "Product Definitions"},
    {"id": "product-definition-positions", "label": "Product Definition Positions"},
    {"id": "product-definition-components", "label": "Product Definition Components"},
    {"id": "components", "label": "Components"},
    {"id": "validation-runs", "label": "Validation Runs"},
]


def rows(connection: sqlite3.Connection, query: str, values: tuple = ()) -> list[dict]:
    return [dict(row) for row in connection.execute(query, values)]


class ExplorerStore:
    def __init__(self, database: Path):
        self.database = database

    def connect(self) -> sqlite3.Connection:
        uri = f"file:{self.database.as_posix()}?mode=ro"
        connection = sqlite3.connect(uri, uri=True)
        connection.row_factory = sqlite3.Row
        return connection

    def latest_run_id(self, connection: sqlite3.Connection) -> int:
        row = connection.execute("SELECT MAX(id) AS id FROM runs").fetchone()
        if not row or row["id"] is None:
            raise LookupError("No validation runs are available")
        return int(row["id"])

    def list_records(self, module: str, search: str) -> list[dict]:
        with self.connect() as connection:
            run_id = self.latest_run_id(connection)
            value = f"%{search}%"
            if module == "product-definitions":
                return rows(connection, """
                    SELECT definition_id AS id, source_id, name, definition_type,
                           description, product_type, default_lock, glass_type, rating, record_status
                    FROM product_definitions
                    WHERE run_id = ? AND (definition_id LIKE ? OR source_id LIKE ? OR name LIKE ? OR definition_type LIKE ?)
                    ORDER BY name, definition_id
                """, (run_id, value, value, value, value))
            if module == "product-definition-positions":
                return rows(connection, """
                    SELECT position_id AS id, parent_definition_id, child_definition_id,
                           position_name AS position, role_name AS role,
                           sequence_number AS sequence, quantity
                    FROM product_definition_positions
                    WHERE run_id = ? AND (position_id LIKE ? OR parent_definition_id LIKE ? OR child_definition_id LIKE ? OR position_name LIKE ?)
                    ORDER BY sequence_number, position_id
                """, (run_id, value, value, value, value))
            if module == "product-definition-components":
                return rows(connection, """
                    SELECT specification_id AS id, definition_id, component_id,
                           group_name AS component_group, section_name AS section,
                           side, quantity_rule, measurement, requirement_key,
                           applicability_kind, applicability_rule, resolution_status, notes
                    FROM product_definition_components
                    WHERE run_id = ? AND (specification_id LIKE ? OR definition_id LIKE ? OR component_id LIKE ? OR group_name LIKE ? OR section_name LIKE ?)
                    ORDER BY definition_id, specification_id
                """, (run_id, value, value, value, value, value))
            if module == "components":
                records = rows(connection, """
                    SELECT component_id AS id, component_json
                    FROM proposed_components
                    WHERE run_id = ? AND (component_id LIKE ? OR component_json LIKE ?)
                    ORDER BY component_id
                """, (run_id, value, value))
                return [{"id": item["id"], **json.loads(item["component_json"])} for item in records]
            if module == "validation-runs":
                return rows(connection, """
                    SELECT id, created_at, all_match, run_kind
                    FROM runs
                    WHERE CAST(id AS TEXT) LIKE ? OR created_at LIKE ?
                    ORDER BY id DESC
                """, (value, value))
        raise KeyError(module)

    def get_record(self, module: str, record_id: str) -> dict:
        with self.connect() as connection:
            run_id = self.latest_run_id(connection)
            related: dict[str, list[dict]] = {}
            if module == "product-definitions":
                record = connection.execute("""
                    SELECT definition_id AS id, source_id, name, definition_type,
                           description, product_type, default_lock, glass_type, rating, record_status
                    FROM product_definitions WHERE run_id = ? AND definition_id = ?
                """, (run_id, record_id)).fetchone()
                related["positions"] = rows(connection, """
                    SELECT position_id AS id, parent_definition_id, child_definition_id,
                           position_name AS position, role_name AS role,
                           sequence_number AS sequence, quantity
                    FROM product_definition_positions
                    WHERE run_id = ? AND (parent_definition_id = ? OR child_definition_id = ?)
                    ORDER BY sequence_number, position_id
                """, (run_id, record_id, record_id))
                related["components"] = rows(connection, """
                    SELECT specification_id AS id, component_id, group_name AS component_group,
                           section_name AS section, side, quantity_rule, measurement,
                           requirement_key, applicability_kind, applicability_rule,
                           resolution_status, notes
                    FROM product_definition_components
                    WHERE run_id = ? AND definition_id = ? ORDER BY specification_id
                """, (run_id, record_id))
            elif module == "product-definition-positions":
                record = connection.execute("""
                    SELECT position_id AS id, parent_definition_id, child_definition_id,
                           position_name AS position, role_name AS role,
                           sequence_number AS sequence, quantity
                    FROM product_definition_positions WHERE run_id = ? AND position_id = ?
                """, (run_id, record_id)).fetchone()
            elif module == "product-definition-components":
                record = connection.execute("""
                    SELECT specification_id AS id, definition_id, component_id,
                           group_name AS component_group, section_name AS section,
                           side, quantity_rule, measurement, requirement_key,
                           applicability_kind, applicability_rule, resolution_status, notes
                    FROM product_definition_components WHERE run_id = ? AND specification_id = ?
                """, (run_id, record_id)).fetchone()
            elif module == "components":
                record = connection.execute("""
                    SELECT component_id AS id, component_json
                    FROM proposed_components WHERE run_id = ? AND component_id = ?
                """, (run_id, record_id)).fetchone()
                if record:
                    record = {"id": record["id"], **json.loads(record["component_json"])}
                related["definition_components"] = rows(connection, """
                    SELECT specification_id AS id, definition_id, group_name AS component_group,
                           section_name AS section, side, quantity_rule, measurement,
                           requirement_key, applicability_kind, applicability_rule,
                           resolution_status, notes
                    FROM product_definition_components
                    WHERE run_id = ? AND component_id = ? ORDER BY definition_id, specification_id
                """, (run_id, record_id))
            elif module == "validation-runs":
                record = connection.execute("""
                    SELECT id, created_at, all_match, run_kind FROM runs WHERE id = ?
                """, (record_id,)).fetchone()
                related["comparisons"] = rows(connection, """
                    SELECT input_id AS id, product_type, matches, current_count,
                           candidate_count, differences_json
                    FROM calculation_comparisons WHERE run_id = ? ORDER BY input_id
                """, (record_id,))
            else:
                raise KeyError(module)
            if not record:
                raise LookupError(record_id)
            return {"record": dict(record), "related": related}


class ExplorerHandler(BaseHTTPRequestHandler):
    store: ExplorerStore
    static_root: Path

    def log_message(self, _format: str, *args: object) -> None:
        return

    def send_json(self, payload: object, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/"):
            self.handle_api(parsed)
            return
        self.handle_static(parsed.path)

    def handle_api(self, parsed) -> None:
        parts = [unquote(part) for part in parsed.path.split("/") if part]
        try:
            if parts == ["api", "modules"]:
                self.send_json(MODULES)
                return
            if len(parts) == 2 and parts[0] == "api":
                query = parse_qs(parsed.query).get("q", [""])[0].strip()
                self.send_json({"module": parts[1], "records": self.store.list_records(parts[1], query)})
                return
            if len(parts) == 3 and parts[0] == "api":
                self.send_json(self.store.get_record(parts[1], parts[2]))
                return
            self.send_json({"error": "Not found"}, HTTPStatus.NOT_FOUND)
        except KeyError:
            self.send_json({"error": "Unknown module"}, HTTPStatus.NOT_FOUND)
        except LookupError as error:
            self.send_json({"error": str(error)}, HTTPStatus.NOT_FOUND)
        except sqlite3.Error as error:
            self.send_json({"error": f"Database error: {error}"}, HTTPStatus.UNPROCESSABLE_ENTITY)

    def handle_static(self, request_path: str) -> None:
        relative = "index.html" if request_path in ("", "/") else request_path.lstrip("/")
        target = (self.static_root / relative).resolve()
        if self.static_root.resolve() not in target.parents and target != self.static_root.resolve():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not target.is_file():
            target = self.static_root / "index.html"
        body = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    if not args.database.is_file():
        parser.error(f"Database does not exist: {args.database}")

    ExplorerHandler.store = ExplorerStore(args.database.resolve())
    ExplorerHandler.static_root = Path(__file__).resolve().parents[1] / "public" / "model-explorer"
    server = ThreadingHTTPServer((args.host, args.port), ExplorerHandler)
    host, port = server.server_address
    print(f"MODEL_EXPLORER_URL=http://{host}:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
