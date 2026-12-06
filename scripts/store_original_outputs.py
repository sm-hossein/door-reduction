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
    with sqlite3.connect(args.database) as connection:
        existing = connection.execute(
            """SELECT id FROM output_captures
               WHERE snapshot_id=? AND engine_commit=? AND input_corpus_sha256=?""",
            (capture["snapshotId"], capture["engineCommit"], capture["inputCorpusSha256"]),
        ).fetchone()
        if existing:
            capture_id = int(existing[0])
            stored = connection.execute(
                "SELECT COUNT(*) FROM original_outputs WHERE capture_id=?", (capture_id,)
            ).fetchone()[0]
            if stored != len(rows):
                raise RuntimeError("Existing immutable capture has a different case count")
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
                [(
                    capture_id, row["inputIndex"], row["caseId"], row["productId"],
                    row["inputSha256"], row.get("outputSha256"),
                    json.dumps(row["output"], separators=(",", ":")) if row.get("output") else None,
                    row.get("error"),
                ) for row in rows],
            )
    print(json.dumps({"captureId": capture_id, "caseCount": len(rows)}, sort_keys=True))


if __name__ == "__main__":
    main()
