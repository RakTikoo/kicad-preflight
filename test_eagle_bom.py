"""Synthetic Eagle/Fusion BOMs: parse only, never fabricate or order these parts."""

import json
import subprocess
import sys
import unittest
from pathlib import Path

from preflight.bom import parse_bom

ROOT = Path(__file__).parent


class EagleBomTest(unittest.TestCase):
    def test_eagle_part_header_maps_to_refs(self):
        text = 'Part,Value,Device,Package,Description,Qnty\nR1,330R,,R0805,,1\n'
        row = parse_bom(text)[0]
        self.assertEqual(row.refs, ['R1'])
        self.assertEqual(row.qty, 1)
        self.assertEqual(row.value, '330R')
        self.assertEqual(row.footprint, 'R0805')

    def test_empty_quantity_cell_is_tolerated(self):
        text = 'Part,Value,Device,Package,Description,Qnty\nD1,LED Red,,LED0805,,\n'
        row = parse_bom(text)[0]
        self.assertEqual(row.refs, ['D1'])
        self.assertEqual(row.qty_raw, '')
        self.assertIsNone(row.qty)
        self.assertEqual(row.value, 'LED Red')
        self.assertEqual(row.footprint, 'LED0805')

    def test_sample_scans_standalone(self):
        result = subprocess.run(
            [sys.executable, '-m', 'preflight',
             str(ROOT / 'samples' / 'eagle' / 'bom.csv'),
             '--format', 'json'],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report['verdict'], 'PASS')
        self.assertEqual([finding['rule'] for finding in report['findings']],
                         ['BOM_ONLY_MODE'])


if __name__ == '__main__':
    unittest.main()
