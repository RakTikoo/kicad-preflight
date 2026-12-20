#!/usr/bin/env python3
"""CLI side of the extension parity harness.

Runs the REAL preflight.partrisk.run_part_risk_checks over a fixture
BOM (JSON rows) and a dataset (JSON), and prints the findings in the
canonical shape the JS side also prints, so the driver can diff them.

Usage: python3 cli_parity.py <bom-rows.json> <dataset.json>
"""

import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from preflight import partrisk  # noqa: E402
from preflight.bom import BomRow  # noqa: E402
from preflight.finding import verdict_for  # noqa: E402


def main():
    rows_path, dataset_path = sys.argv[1], sys.argv[2]
    fixture_rows = json.loads(Path(rows_path).read_text(encoding="utf-8"))
    meta, parts = partrisk.load_dataset(dataset_path)
    bom_rows = [
        BomRow(line_no=r["lineNo"], refs=r["refs"], mpn=r["mpn"],
               lcsc=r.get("lcsc", ""))
        for r in fixture_rows
    ]
    project = SimpleNamespace(bom_rows=bom_rows,
                              bom_path=Path("fixture-bom.csv"))
    findings, stats = partrisk.run_part_risk_checks(project, meta, parts)
    canonical = {
        "findings": sorted(
            (
                {
                    # `where` ends with "· <MPN as written in the BOM>"
                    "mpn": f.where.rsplit("·", 1)[-1].strip(),
                    "rule": f.rule,
                    "severity": f.severity,
                    "message": f.message,
                    "evidence": f.evidence,
                }
                for f in findings
            ),
            key=lambda d: (d["mpn"], d["rule"]),
        ),
        "stats": stats,
        "verdict": verdict_for(findings),
    }
    print(json.dumps(canonical, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
