# KiCad Preflight — order-page browser extension

A Chromium (Manifest V3) extension that runs KiCad Preflight's
**part-risk checks** on the BOM sitting in your JLCPCB or PCBWay order
page, and shows the findings **before you pay** — the same findings
language as the CLI, at the moment a wrong part becomes money.

It is the "any-tool front door" the main README describes: the fab
does not care which EDA tool produced your files, and neither does
this surface. KiCad, Altium, Eagle/Fusion, EasyEDA — if the order page
shows a BOM table, the extension reads it.

## What it does

- Finds the BOM table on the page (columns are recognised by name —
  manufacturer part number, LCSC part number, quantity, designators —
  using the same header-alias approach as the CLI's BOM reader,
  `preflight/bom.py`).
- Runs the part-risk core (`src/partrisk.js`, a line-for-line port of
  `preflight/partrisk.py`) on the part numbers, **locally in the
  page**. No network calls, no storage, no analytics; the BOM never
  leaves your machine.
- Shows a panel with the verdict (PASS / CAUTION / BLOCK), every
  finding, and highlights the offending table rows.

## The SAMPLE-data honesty label

The part-risk data is the CLI's bundled **SAMPLE distributor dataset**
(hand-authored snapshot, `preflight/data/parts.json`) — illustrative
values, **not live distributor data**. The panel says so in a banner
that is part of the UI, not a footnote here. A part missing from the
sample gets a `PART_NOT_IN_SAMPLE_DATA` note, exactly as the CLI
reports it: absence from the sample says nothing about the part.

## What v1 does not do

- **Only the part-risk checks.** The CLI's other BOM checks
  (quantity/reference agreement, footprint sanity, …) need the
  schematic/PCB context a checkout page does not have.
- **LCSC-only rows are not risk-checked.** The part-risk engine keys
  on the manufacturer part number, exactly as the CLI does; a row that
  gives only an LCSC number is listed in the panel as not checked.
- **The table reader is generic, not site-verified.** JLCPCB's BOM
  table is the primary target; PCBWay's BOM table uses the same
  column names, so the same reader is applied there unchanged. Fab
  sites change their markup without notice; when no recognisable BOM
  table is found, the extension stays silent rather than guessing.
- **Not in any web store.** Loading is unpacked / from the zip below.
  A Chrome Web Store listing is a separate decision (it also requires
  a paid developer account); nothing has been submitted anywhere.

## Install (unpacked)

1. Build the zip (optional — you can also load the folder directly):
   `python3 browser-extension/tools/package.py`
2. In Chromium/Chrome open `chrome://extensions`, enable *Developer
   mode*, choose *Load unpacked*, and select this `browser-extension/`
   folder (or the unzipped `dist/` archive).
3. Open a JLCPCB or PCBWay order page with a BOM table. The panel
   appears in the top-right when a table is recognised, and re-checks
   when the table changes.

## Tests

- **Parity harness** — the JS core must say exactly what the CLI
  says, message for message:

  ```console
  $ python3 browser-extension/test/run_parity.py
  PARITY OK  bom-rows.json x parts.json: 3 findings, verdict BLOCK, ...
  PARITY OK  bom-rows-extended.json x dataset-extended.json: 9 findings, ...
  ```

  Two (fixture BOM, dataset) pairs: the shipped fixtures against the
  CLI's real bundled dataset, and an extended pair exercising every
  rule (out-of-stock, long lead, single source, NRND, a null dataset
  entry, string/float number coercions, case-insensitive MPN match).

- **Load check** — loads the unpacked extension into headless
  Chromium, serves a fixture BOM page as a `jlcpcb.com` URL, and
  asserts the panel renders with the expected verdict:

  ```console
  $ npm install puppeteer   # once; needs a full Chrome build
  $ node browser-extension/test/load_check.mjs
  ```

## Keeping the dataset in step

`src/parts-data.js` is generated from `preflight/data/parts.json` —
never edit it by hand:

```console
$ python3 browser-extension/tools/build_data.py
```
