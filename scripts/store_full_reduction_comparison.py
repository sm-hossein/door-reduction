"""Store a streamed full-corpus reduction comparison in the local shadow database."""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import zlib
from pathlib import Path


SCHEMA = """
CREATE TABLE IF NOT EXISTS reduction_comparison_runs (
    id INTEGER PRIMARY KEY,
    source_catalog_run_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    total_count INTEGER NOT NULL DEFAULT 0,
    match_count INTEGER NOT NULL DEFAULT 0,
    mismatch_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    report_json TEXT
);
CREATE TABLE IF NOT EXISTS reduction_comparison_results (
    comparison_run_id INTEGER NOT NULL,
    input_index INTEGER NOT NULL,
    door_id TEXT NOT NULL,
    verdict TEXT NOT NULL,
    baseline_sha256 TEXT,
    candidate_sha256 TEXT,
    baseline_json_zlib BLOB,
    candidate_json_zlib BLOB,
    error_text TEXT,
    PRIMARY KEY (comparison_run_id, input_index)
);
CREATE INDEX IF NOT EXISTS idx_reduction_comparison_verdict
ON reduction_comparison_results(comparison_run_id, verdict);
"""


def compressed(value: object | None) -> bytes | None:
    if value is None:
        return None
    return zlib.compress(json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), 9)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    args = parser.parse_args()
    args.database.parent.mkdir(parents=True, exist_ok=True)

    with sqlite3.connect(args.database) as connection:
        connection.executescript(SCHEMA)
        result_columns = {row[1] for row in connection.execute("PRAGMA table_info(reduction_comparison_results)")}
        if "input_index" not in result_columns:
            connection.execute("ALTER TABLE reduction_comparison_results RENAME TO reduction_comparison_results_legacy")
            connection.executescript(SCHEMA)
            connection.execute(
                """INSERT INTO reduction_comparison_results(
                       comparison_run_id, input_index, door_id, verdict, baseline_sha256,
                       candidate_sha256, baseline_json_zlib, candidate_json_zlib, error_text)
                   SELECT comparison_run_id, rowid, door_id, verdict, baseline_sha256,
                       candidate_sha256, baseline_json_zlib, candidate_json_zlib, error_text
                   FROM reduction_comparison_results_legacy"""
            )
            connection.execute("DROP TABLE reduction_comparison_results_legacy")
        header = json.loads(sys.stdin.readline())
        cursor = connection.execute(
            "INSERT INTO reduction_comparison_runs(source_catalog_run_id, created_at) VALUES (?, ?)",
            (header["sourceCatalogRunId"], header["createdAt"]),
        )
        run_id = int(cursor.lastrowid)
        counts: dict[str, int] = {}
        examples: list[dict] = []

        for line in sys.stdin:
            item = json.loads(line)
            verdict = item["verdict"]
            counts[verdict] = counts.get(verdict, 0) + 1
            if verdict != "MATCH" and len(examples) < 20:
                examples.append({"doorId": item["doorId"], "verdict": verdict, "error": item.get("error")})
            connection.execute(
                """INSERT INTO reduction_comparison_results
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    run_id,
                    item["inputIndex"],
                    item["doorId"],
                    verdict,
                    item.get("baselineHash"),
                    item.get("candidateHash"),
                    compressed(item.get("baseline")),
                    compressed(item.get("candidate")),
                    item.get("error"),
                ),
            )
            if sum(counts.values()) % 1000 == 0:
                connection.commit()

        report = {
            "comparisonRunId": run_id,
            "sourceCatalogRunId": header["sourceCatalogRunId"],
            "total": sum(counts.values()),
            "matches": counts.get("MATCH", 0),
            "mismatches": counts.get("MISMATCH", 0),
            "errors": sum(value for key, value in counts.items() if "ERROR" in key),
            "outOfScope": counts.get("OUT_OF_SCOPE", 0),
            "verdicts": counts,
            "examples": examples,
        }
        connection.execute(
            """UPDATE reduction_comparison_runs
               SET total_count=?, match_count=?, mismatch_count=?, error_count=?, report_json=?
               WHERE id=?""",
            (report["total"], report["matches"], report["mismatches"], report["errors"], json.dumps(report), run_id),
        )
        connection.commit()
        print(json.dumps(report))


if __name__ == "__main__":
    main()
