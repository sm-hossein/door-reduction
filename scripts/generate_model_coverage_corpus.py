"""Generate one reduction input for every parent model absent from the reference corpus."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sqlite3
from pathlib import Path


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_rows(path: Path) -> tuple[list[str], list[dict[str, str]]]:
    with path.open(encoding="cp1252", newline="") as source:
        reader = csv.DictReader(source)
        return list(reader.fieldnames or []), list(reader)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", required=True, type=Path)
    parser.add_argument("--reference", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    args = parser.parse_args()

    fields, reference_rows = read_rows(args.reference)
    represented = {
        value.strip()
        for row in reference_rows
        for value in (row.get("Product ID", ""), row.get("Secondary Product ID", ""))
        if value.strip()
    }

    with sqlite3.connect(args.database) as connection:
        catalog_run = connection.execute(
            "SELECT MAX(run_id) FROM product_definitions"
        ).fetchone()[0]
        parents = connection.execute(
            """SELECT name, product_type FROM product_definitions
               WHERE run_id=? AND definition_type='unit' ORDER BY name""",
            (catalog_run,),
        ).fetchall()

    missing = [(name, product_type) for name, product_type in parents if name not in represented]
    non_door = [(name, product_type) for name, product_type in missing if product_type != "Door"]
    if non_door:
        raise ValueError(f"Unexpected uncovered non-Door models: {non_door}")

    represented_rows = [row for row in reference_rows if row.get("Product ID") in represented]

    def closest_template(model: str) -> dict[str, str]:
        match = re.fullmatch(r"([^0-9]*)([0-9]+)(.*)", model)
        if not match:
            return represented_rows[0]
        prefix, number, suffix = match.groups()
        candidates = []
        for row in represented_rows:
            candidate = re.fullmatch(r"([^0-9]*)([0-9]+)(.*)", row.get("Product ID", ""))
            if candidate and candidate.group(1) == prefix and candidate.group(3) == suffix:
                candidates.append((abs(int(candidate.group(2)) - int(number)), row))
        return min(candidates, key=lambda item: item[0])[1] if candidates else represented_rows[0]

    generated = []
    for index, (model, _) in enumerate(missing, start=1):
        row = dict(closest_template(model))
        row.update(
            {
                "Door ID": f"MODEL-COVERAGE-{index:03d}",
                "Job Number": "MODEL-COVERAGE",
                "Job Name": "MODEL-COVERAGE",
                "Order Notes": "",
                "Issue Date": "",
                "Due Date": "",
                "Product ID": model,
                "Secondary Product ID": "",
            }
        )
        generated.append(row)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(generated)

    output_bytes = args.output.read_bytes()
    legacy_products = {
        row["Product ID"]
        for row in csv.DictReader(Path("data/Product.csv").open(encoding="utf-8-sig", newline=""))
    }
    baseline_comparable = [name for name, _ in missing if name in legacy_products]
    sqlite_only = [name for name, _ in missing if name not in legacy_products]
    manifest = {
        "reference": args.reference.as_posix(),
        "sourceCatalogRunId": catalog_run,
        "parentModelCount": len(parents),
        "previouslyRepresentedParentCount": len(parents) - len(missing),
        "generatedCaseCount": len(generated),
        "generatedModels": [name for name, _ in missing],
        "baselineComparableModels": baseline_comparable,
        "sqliteOnlyModels": sqlite_only,
        "combinedParentCoverage": len(parents),
        "output": args.output.as_posix(),
        "outputSha256": sha256(output_bytes),
    }
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, sort_keys=True))


if __name__ == "__main__":
    main()
