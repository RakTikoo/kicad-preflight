"use strict";
/*
 * partrisk.js — a line-for-line JavaScript port of the part-risk core of
 * preflight/partrisk.py (KiCad Preflight). Same rules, same thresholds,
 * same severity vocabulary, same message wording, so the verdicts the
 * browser extension shows for a set of BOM rows are the verdicts the CLI
 * would print for the same parts against the same dataset.
 *
 * Parity is not a promise, it is a test: browser-extension/test/ runs
 * this file and the Python original over the same fixture BOM rows and
 * the same datasets and diffs the findings. See browser-extension/README.md.
 *
 * The port deliberately covers ONLY the part-risk checks. The CLI's
 * other BOM checks (quantity/reference agreement, footprint sanity,
 * ...) need the schematic/PCB context a checkout page does not have.
 *
 * Works as a classic script in the extension (attaches
 * globalThis.KPFPartRisk) and under Node for the parity harness
 * (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.KPFPartRisk = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // --- vocabulary (preflight/finding.py) --------------------------------
  const BLOCK = "BLOCK";
  const CAUTION = "CAUTION";
  const NOTE = "NOTE";

  // --- thresholds (preflight/partrisk.py) -------------------------------
  const LOW_STOCK_THRESHOLD = 50; // fewer pieces than this counts as "low"
  const LONG_LEAD_WEEKS = 16;     // longer lead time than this gets flagged

  const OBSOLETE_STATUSES = new Set([
    "obsolete", "eol", "end of life", "discontinued",
    "last time buy", "ltb",
  ]);
  const NRND_STATUSES = new Set([
    "nrnd", "not recommended for new designs", "not recommended",
  ]);

  // Mirror of partrisk._as_int: coerce a dataset number (int / integral
  // float / digit string) to an integer; anything else -> null.
  // (JS numbers are all floats; a JSON int arrives as a number that is
  // integral, which matches the Python int case.)
  function asInt(value) {
    if (typeof value === "boolean" || value === null ||
        value === undefined) {
      return null;
    }
    if (typeof value === "number") {
      return Number.isInteger(value) ? value : null;
    }
    if (typeof value === "string") {
      const text = value.trim().replace(/,/g, "");
      if (/^[+-]?\d+$/.test(text)) {
        return parseInt(text, 10);
      }
      const num = Number(text);
      if (text !== "" && Number.isFinite(num) && Number.isInteger(num)) {
        return num;
      }
      return null;
    }
    return null;
  }

  function cite(meta) {
    const name = (meta && meta.name) || "sample dataset";
    const date = (meta && meta.snapshot_date) || "unknown";
    return `${name} (snapshot ${date})`;
  }

  /*
   * runPartRiskChecks(rows, meta, parts)
   *   rows:  [{ mpn, refs: [..], lineNo }] — one entry per BOM row, the
   *          shape the content script scrapes from the order page and
   *          the shape of preflight.bom.BomRow that partrisk.py reads.
   *   meta:  dataset metadata object (name, snapshot_date, ...).
   *   parts: dataset map MPN -> info object (or null for a broken entry).
   * Returns { findings: [{rule, severity, mpn, message, evidence}],
   *           stats: {mpns_checked, mpns_found, dataset_entries_invalid},
   *           verdict: "PASS" | "CAUTION" | "BLOCK" }.
   */
  function runPartRiskChecks(rows, meta, parts) {
    const findings = [];
    const byMpn = new Map();
    for (const row of rows) {
      if (row.mpn) {
        if (!byMpn.has(row.mpn)) byMpn.set(row.mpn, []);
        byMpn.get(row.mpn).push(row);
      }
    }
    const lowerMap = new Map();
    for (const key of Object.keys(parts)) {
      const lower = key.toLowerCase();
      if (!lowerMap.has(lower)) lowerMap.set(lower, key);
    }
    const stats = {
      mpns_checked: byMpn.size,
      mpns_found: 0,
      dataset_entries_invalid: 0,
    };

    for (const mpn of [...byMpn.keys()].sort()) {
      const mpnRows = byMpn.get(mpn);
      const first = mpnRows[0];
      const allRefs = [];
      for (const row of mpnRows) {
        for (const ref of row.refs || []) allRefs.push(ref);
      }
      const refs = allRefs.join(", ") || "?";
      const extraLines = mpnRows.slice(1)
        .map((r) => `line ${r.lineNo}`).join(", ");
      const usage = `${mpn} (${refs})` +
        (extraLines ? ` — also used on ${extraLines}` : "");

      let info = Object.prototype.hasOwnProperty.call(parts, mpn)
        ? parts[mpn] : undefined;
      let matchedCase = "";
      let canonical = mpn;
      if ((info === undefined || info === null) &&
          !Object.prototype.hasOwnProperty.call(parts, mpn)) {
        canonical = lowerMap.get(mpn.toLowerCase()) || mpn;
        if (canonical !== mpn) {
          info = parts[canonical];
          matchedCase = `matched dataset entry '${canonical}' ` +
            "case-insensitively — fix the BOM's capitalisation";
        }
      }
      if (Object.prototype.hasOwnProperty.call(parts, canonical) &&
          parts[canonical] === null) {
        stats.dataset_entries_invalid += 1;
        findings.push({
          rule: "PART_DATASET_ENTRY_INVALID", severity: NOTE, mpn,
          message: `${mpn} (${refs}) is present in the ${cite(meta)} ` +
            "but its entry is empty/unusable, so its risk could not " +
            "be checked. The dataset needs fixing, not the board.",
          evidence: "",
        });
        continue;
      }
      if (info === undefined || info === null) {
        findings.push({
          rule: "PART_NOT_IN_SAMPLE_DATA", severity: NOTE, mpn,
          message: `${mpn} (${refs}) is not in the ${cite(meta)}, so ` +
            "its lifecycle/stock risk could not be checked. Absence " +
            "from the sample data says nothing about the part itself.",
          evidence: "",
        });
        continue;
      }
      stats.mpns_found += 1;
      const status = String(info.status ?? "").trim().toLowerCase();
      const stock = asInt(info.stock);
      const sources = asInt(info.sources);
      const lead = asInt(info.lead_time_weeks);
      const obsolete = OBSOLETE_STATUSES.has(status);
      const ev = matchedCase;

      if (obsolete) {
        findings.push({
          rule: "PART_OBSOLETE", severity: BLOCK, mpn,
          message: `${usage} is marked '${info.status}' in the ` +
            `${cite(meta)}. An obsolete part can vanish from stock ` +
            "before your next order — pick a current replacement " +
            "now, while changing it is cheap.",
          evidence: `status=${info.status}` + (ev ? `; ${ev}` : ""),
        });
      } else if (NRND_STATUSES.has(status)) {
        findings.push({
          rule: "PART_NOT_RECOMMENDED", severity: CAUTION, mpn,
          message: `${usage} is 'not recommended for new designs' in ` +
            `the ${cite(meta)}. Fine for a one-off build, a poor ` +
            "choice if you plan to order this board again.",
          evidence: `status=${info.status}` + (ev ? `; ${ev}` : ""),
        });
      }
      if (!obsolete) {
        if (stock === 0) {
          findings.push({
            rule: "PART_OUT_OF_STOCK", severity: BLOCK, mpn,
            message: `${usage} shows 0 in stock in the ${cite(meta)}. ` +
              "You cannot order this part today.",
            evidence: "stock=0",
          });
        } else if (stock !== null && stock > 0 &&
                   stock < LOW_STOCK_THRESHOLD) {
          findings.push({
            rule: "PART_LOW_STOCK", severity: CAUTION, mpn,
            message: `${usage} shows only ${stock} in stock in the ` +
              `${cite(meta)} — fewer than the ${LOW_STOCK_THRESHOLD}` +
              "-piece comfort line. A small run or a few lost boards " +
              "can wipe that out; consider a stocked alternate.",
            evidence: `stock=${stock}`,
          });
        }
        if (lead !== null && lead > LONG_LEAD_WEEKS) {
          findings.push({
            rule: "PART_LONG_LEAD_TIME", severity: CAUTION, mpn,
            message: `${usage} has a ${lead}-week lead time in the ` +
              `${cite(meta)}. Order early or pick a faster part if ` +
              "this board is on a schedule.",
            evidence: `lead_time_weeks=${lead}`,
          });
        }
        if (sources === 1) {
          findings.push({
            rule: "PART_SINGLE_SOURCE", severity: NOTE, mpn,
            message: `${usage} has a single source in the ` +
              `${cite(meta)}. If that source dries up, this board ` +
              "waits — worth knowing, not necessarily worth fixing.",
            evidence: "sources=1",
          });
        }
      }
    }

    const severities = new Set(findings.map((f) => f.severity));
    const verdict = severities.has(BLOCK) ? "BLOCK"
      : severities.has(CAUTION) ? "CAUTION" : "PASS";
    return { findings, stats, verdict };
  }

  return {
    BLOCK, CAUTION, NOTE,
    LOW_STOCK_THRESHOLD, LONG_LEAD_WEEKS,
    asInt, runPartRiskChecks,
  };
});
