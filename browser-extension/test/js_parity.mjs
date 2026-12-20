// JS side of the extension parity harness. Runs the extension's
// checking core (src/partrisk.js) over the same fixture BOM rows and
// dataset the CLI side consumed, and prints findings in the same
// canonical shape.
//
// Usage: node js_parity.mjs <bom-rows.json> <dataset.json>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const KPF = require("../src/partrisk.js");

const [rowsPath, datasetPath] = process.argv.slice(2);
const fixtureRows = JSON.parse(readFileSync(rowsPath, "utf-8"));
const data = JSON.parse(readFileSync(datasetPath, "utf-8"));

const rows = fixtureRows.map((r) => ({
  mpn: r.mpn, refs: r.refs, lineNo: r.lineNo,
}));
const result = KPF.runPartRiskChecks(rows, data, data.parts || {});

const canonical = {
  findings: result.findings
    .map((f) => ({
      mpn: f.mpn, rule: f.rule, severity: f.severity,
      message: f.message, evidence: f.evidence,
    }))
    .sort((a, b) => (a.mpn < b.mpn ? -1 : a.mpn > b.mpn ? 1
      : a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0)),
  stats: result.stats,
  verdict: result.verdict,
};
console.log(JSON.stringify(canonical, null, 2));
