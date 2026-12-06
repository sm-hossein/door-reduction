"""Append one immutable original-output capture to the baseline database."""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    args = parser.parse_args()
    capture = json.load(sys.stdin)
    rows = capture.pop("rows")

    def validate_and_serialize_output_row(row: dict) -> tuple:
        output = row.get("output")
        error = row.get("error")
        if (output is None) == (error is None):
            raise ValueError("Every original-output row requires exactly one output or error")
        return (
            row["inputIndex"], row["caseId"], row["productId"], row["inputSha256"],
            row.get("outputSha256"),
            json.dumps(output, separators=(",", ":")) if output is not None else None,
            error,
        )

    incoming = [validate_and_serialize_output_row(row) for row in rows]
    with sqlite3.connect(args.database) as connection:
        existing = connection.execute(
            """SELECT id FROM output_captures
               WHERE snapshot_id=? AND engine_commit=? AND input_corpus_sha256=?""",
            (capture["snapshotId"], capture["engineCommit"], capture["inputCorpusSha256"]),
        ).fetchone()
        if existing:
            capture_id = int(existing[0])
            stored = connection.execute(
                """SELECT input_index, case_id, product_id, input_sha256, output_sha256,
                          output_json, error_text
                   FROM original_outputs WHERE capture_id=? ORDER BY input_index""",
                (capture_id,),
            ).fetchall()
            if stored != incoming:
                raise RuntimeError("Existing immutable capture has different content")
        else:
            cursor = connection.execute(
                """INSERT INTO output_captures(
                       snapshot_id, created_at, engine_commit, input_corpus_sha256, case_count
                   ) VALUES (?, ?, ?, ?, ?)""",
                (
                    capture["snapshotId"], datetime.now(timezone.utc).isoformat(),
                    capture["engineCommit"], capture["inputCorpusSha256"], len(rows),
                ),
            )
            capture_id = int(cursor.lastrowid)
            connection.executemany(
                "INSERT INTO original_outputs VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                [(capture_id, *row) for row in incoming],
            )
    print(json.dumps({"captureId": capture_id, "caseCount": len(rows)}, sort_keys=True))


if __name__ == "__main__":
    main()
