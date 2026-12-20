"use strict";
/*
 * content.js — find the BOM table on a JLCPCB / PCBWay order page, run
 * the part-risk checks (src/partrisk.js) on it locally, and show the
 * findings in a panel before the user pays.
 *
 * The table reader is deliberately generic: it looks for any table
 * whose header row names the columns the CLI's BOM reader names
 * (preflight/bom.py's header aliases — manufacturer part number, LCSC
 * part number, quantity, designators). JLCPCB's BOM/matching table is
 * the primary target; PCBWay's BOM table uses the same column names,
 * so the same reader applies unchanged. Fab sites change their page
 * markup without notice — when no table matches, the extension stays
 * silent rather than guessing.
 *
 * Privacy: everything runs in this page context. No network calls, no
 * storage, no analytics. The BOM never leaves the machine.
 */
(function () {
  if (window.__kpfPreflightLoaded) return;
  window.__kpfPreflightLoaded = true;

  // Header aliases, normalised the way preflight/bom.py normalises them
  // (lowercase, strip everything but [a-z0-9]) and covering the fields
  // the part-risk check needs. Subsets of bom.py's alias tables.
  const ALIASES = {
    mpn: new Set([
      "mpn", "manufacturerpartnumber", "manufacturerpartno",
      "manufacturerpart", "mfrpartno", "mfgpartno", "partnumber",
      "mfppartno",
    ]),
    lcsc: new Set([
      "lcsc", "lcscpart", "lcscpartno", "lcscpartnumber",
      "lcscpartnumber1", "jlcpcbpart", "jlcpcbpartno", "jlcpcbpartnumber",
    ]),
    qty: new Set(["qty", "quantity", "qnty", "count"]),
    refs: new Set([
      "designator", "designators", "reference", "references", "refdes",
      "componentdesignators",
    ]),
  };

  function normHeader(text) {
    return (text || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function cellText(cell) {
    return (cell.textContent || "").trim();
  }

  // Map a header row's cells to {field: columnIndex}; null when the row
  // is not a BOM header (an MPN or LCSC column is required — without a
  // part identifier there is nothing to check).
  function mapColumns(headerCells) {
    const map = {};
    headerCells.forEach((cell, idx) => {
      const name = normHeader(cellText(cell));
      for (const field of Object.keys(ALIASES)) {
        if (ALIASES[field].has(name) && map[field] === undefined) {
          map[field] = idx;
        }
      }
    });
    if (map.mpn === undefined && map.lcsc === undefined) return null;
    return map;
  }

  function findBomTable() {
    const tables = document.querySelectorAll("table");
    for (const table of tables) {
      const rows = table.querySelectorAll("tr");
      for (let r = 0; r < Math.min(rows.length, 5); r++) {
        const cells = rows[r].querySelectorAll("th, td");
        if (cells.length < 2) continue;
        const map = mapColumns([...cells]);
        if (map) return { table, headerRowIndex: r, map };
      }
    }
    return null;
  }

  function splitRefs(text) {
    if (!text) return [];
    return text.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  }

  function scrapeRows(found) {
    const { table, headerRowIndex, map } = found;
    const rows = [];
    const trs = table.querySelectorAll("tr");
    for (let r = headerRowIndex + 1; r < trs.length; r++) {
      const cells = trs[r].querySelectorAll("td, th");
      if (!cells.length) continue;
      const get = (field) => {
        const idx = map[field];
        if (idx === undefined || idx >= cells.length) return "";
        return cellText(cells[idx]);
      };
      const mpn = get("mpn");
      const lcsc = get("lcsc");
      if (!mpn && !lcsc) continue;
      rows.push({
        mpn,
        lcsc,
        qtyRaw: get("qty"),
        refs: splitRefs(get("refs")),
        lineNo: rows.length ? r - headerRowIndex : r + 1,
        element: trs[r],
      });
    }
    return rows;
  }

  const SEVERITY_RANK = { BLOCK: 3, CAUTION: 2, NOTE: 1 };

  function worstSeverityByMpn(findings) {
    const worst = new Map();
    for (const f of findings) {
      const cur = worst.get(f.mpn) || 0;
      if ((SEVERITY_RANK[f.severity] || 0) > cur) {
        worst.set(f.mpn, SEVERITY_RANK[f.severity]);
      }
    }
    return worst;
  }

  function renderPanel(result, rows) {
    document.getElementById("kpf-panel")?.remove();
    const data = globalThis.KPF_PARTS_DATA || {};
    const panel = document.createElement("div");
    panel.id = "kpf-panel";
    panel.className = `kpf-verdict-${result.verdict.toLowerCase()}`;

    const title = document.createElement("div");
    title.className = "kpf-title";
    title.textContent = "KiCad Preflight — BOM part-risk check";
    panel.appendChild(title);

    const verdict = document.createElement("div");
    verdict.className = "kpf-verdict";
    verdict.textContent =
      `${result.verdict} — ${result.stats.mpns_found} of ` +
      `${result.stats.mpns_checked} part numbers found in the dataset, ` +
      `${result.findings.length} finding(s)`;
    panel.appendChild(verdict);

    // The honesty label is part of the UI, not a footnote in docs: the
    // part-risk data is a SAMPLE snapshot, and anyone about to pay for
    // a board deserves to see that where the verdict is.
    const honesty = document.createElement("div");
    honesty.className = "kpf-honesty";
    honesty.textContent =
      `Part-risk data is a SAMPLE dataset (${data.name || "sample"}, ` +
      `snapshot ${data.snapshot_date || "unknown"}): illustrative ` +
      "values, NOT live distributor data. A part missing from the " +
      "sample says nothing about the part itself.";
    panel.appendChild(honesty);

    const unchecked = rows.filter((r) => !r.mpn && r.lcsc);
    if (unchecked.length) {
      const note = document.createElement("div");
      note.className = "kpf-finding kpf-sev-note";
      note.textContent =
        `${unchecked.length} row(s) give only an LCSC number ` +
        `(${unchecked.map((r) => r.lcsc).join(", ")}) and no ` +
        "manufacturer part number — the part-risk check keys on the " +
        "MPN, exactly as the CLI does, so those rows are not checked.";
      panel.appendChild(note);
    }

    for (const f of result.findings) {
      const el = document.createElement("div");
      el.className = `kpf-finding kpf-sev-${f.severity.toLowerCase()}`;
      el.textContent = `${f.severity} · ${f.rule} — ${f.message}`;
      panel.appendChild(el);
    }

    const close = document.createElement("button");
    close.className = "kpf-close";
    close.textContent = "Dismiss";
    close.addEventListener("click", () => panel.remove());
    panel.appendChild(close);

    document.body.appendChild(panel);
  }

  function highlightRows(rows, findings) {
    const worst = worstSeverityByMpn(findings);
    const rankName = { 3: "block", 2: "caution", 1: "note" };
    for (const row of rows) {
      if (!row.element || !row.mpn) continue;
      const rank = worst.get(row.mpn);
      if (rank) row.element.classList.add(`kpf-row-${rankName[rank]}`);
    }
  }

  let lastSignature = "";
  function run() {
    const found = findBomTable();
    if (!found) return;
    const rows = scrapeRows(found);
    if (!rows.length) return;
    const signature = rows.map((r) => `${r.mpn}|${r.lcsc}`).join(";");
    if (signature === lastSignature) return;
    lastSignature = signature;
    const data = globalThis.KPF_PARTS_DATA;
    if (!data || !globalThis.KPFPartRisk) return;
    const result = globalThis.KPFPartRisk.runPartRiskChecks(
      rows.map((r) => ({ mpn: r.mpn, refs: r.refs, lineNo: r.lineNo })),
      data, data.parts || {});
    renderPanel(result, rows);
    highlightRows(rows, result.findings);
  }

  // Order pages build their tables asynchronously and re-render them
  // as the user edits quantities; watch for that and re-check. The
  // signature guard keeps re-renders cheap and stops panel flicker.
  const observer = new MutationObserver(() => run());
  observer.observe(document.documentElement, {
    childList: true, subtree: true,
  });
  run();
})();
