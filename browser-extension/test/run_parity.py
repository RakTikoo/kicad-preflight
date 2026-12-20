#!/usr/bin/env python3
"""Parity harness driver: the extension's JS checking core must say
exactly what the CLI's Python original says.

For each (fixture BOM, dataset) pair below, this runs
test/cli_parity.py (the real preflight.partrisk) and
test/js_parity.mjs (browser-extension/src/partrisk.js) and diffs the
canonical findings — rule, severity, message and evidence per MPN,
plus the aggregate stats and the overall verdict.

Pairs:
  1. the shipped fixture BOM against the CLI's real bundled dataset
     (preflight/data/parts.json — the same values the extension
     embeds via tools/build_data.py);
  2. an extended fixture BOM against a synthetic dataset that
     exercises every rule and the defensive number coercions.

Usage: python3 browser-extension/test/run_parity.py
Exit code: 0 when both sides agree on both pairs, 1 otherwise.
Requires: python3 (repo root importable) and node on PATH.
"""

import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

PAIRS = [
    (HERE / "fixtures" / "bom-rows.json",
     REPO / "preflight" / "data" / "parts.json"),
    (HERE / "fixtures" / "bom-rows-extended.json",
     HERE / "fixtures" / "dataset-extended.json"),
]


def run(cmd):
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        print(f"FAILED to run: {' '.join(cmd)}\n{proc.stderr}")
        sys.exit(1)
    return json.loads(proc.stdout)


def main():
    ok = True
    for rows, dataset in PAIRS:
        cli = run([sys.executable, str(HERE / "cli_parity.py"),
                   str(rows), str(dataset)])
        js = run(["node", str(HERE / "js_parity.mjs"),
                  str(rows), str(dataset)])
        label = f"{rows.name} x {dataset.name}"
        if cli == js:
            print(f"PARITY OK  {label}: "
                  f"{len(cli['findings'])} findings, "
                  f"verdict {cli['verdict']}, stats {cli['stats']}")
        else:
            ok = False
            print(f"PARITY FAIL {label}")
            print("--- CLI ---")
            print(json.dumps(cli, indent=2, sort_keys=True))
            print("--- JS ---")
            print(json.dumps(js, indent=2, sort_keys=True))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
