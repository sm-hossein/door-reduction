"""Build a curated reduction corpus from a completed full-comparison run."""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from collections import Counter
from pathlib import Path


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--comparison-run", required=True, type=int)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    args = parser.parse_args()

    source_bytes = args.source.read_bytes()
    lines = source_bytes.splitlines(keepends=True)
    if not lines:
        raise ValueError("Source corpus is empty")

    with sqlite3.connect(args.database) as connection:
        run = connection.execute(
            """SELECT source_catalog_run_id, created_at, total_count
               FROM reduction_comparison_runs WHERE id=?""",
            (args.comparison_run,),
        ).fetchone()
        if not run:
            raise ValueError(f"Comparison run {args.comparison_run} does not exist")
        rows = connection.execute(
            """SELECT input_index, verdict FROM reduction_comparison_results
               WHERE comparison_run_id=? ORDER BY input_index""",
            (args.comparison_run,),
        ).fetchall()

    if len(rows) != len(lines) - 1 or len(rows) != run[2]:
        raise ValueError("Comparison rows do not align with the source corpus")
    verdicts = Counter(verdict for _, verdict in rows)
    selected_indexes = [index for index, verdict in rows if verdict == "MATCH"]
    output_bytes = lines[0] + b"".join(lines[index + 1] for index in selected_indexes)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(output_bytes)
    manifest = {
        "source": args.source.as_posix(),
        "sourceSha256": sha256(source_bytes),
        "sourceRows": len(rows),
        "comparisonRunId": args.comparison_run,
        "sourceCatalogRunId": run[0],
        "comparisonCreatedAt": run[1],
        "inclusionRule": "verdict == MATCH",
        "includedRows": len(selected_indexes),
        "excludedRows": len(rows) - len(selected_indexes),
        "sourceVerdicts": dict(sorted(verdicts.items())),
        "output": args.output.as_posix(),
        "outputSha256": sha256(output_bytes),
    }
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, sort_keys=True))


if __name__ == "__main__":
    main()
