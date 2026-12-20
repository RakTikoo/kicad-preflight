// Load check: load the unpacked extension into headless Chromium,
// serve the fixture BOM page as if it were a JLCPCB page, and assert
// the panel appears with the verdict the CLI would give for the same
// parts (BLOCK — the fixture carries the obsolete LTST-C170KGKT).
//
// The fixture page is served over a local URL whose host is rewritten
// to jlcpcb.com via request interception, because the manifest's
// content-script matches are host-scoped — that is the point of the
// check: the real manifest, the real content scripts, the real panel.
//
// Requires puppeteer + a Chromium build:
//   npm install puppeteer        (or: npx puppeteer browsers install)
// Usage: node test/load_check.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let puppeteer = null;
let executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
try {
  puppeteer = require("puppeteer");
} catch {
  try {
    // puppeteer-core + a separately installed full Chrome also works.
    // (chrome-headless-shell cannot load extensions; a full chrome
    // build is required — `npx puppeteer browsers install chrome`.)
    puppeteer = require("puppeteer-core");
    if (!executablePath) {
      const { globSync } = require("node:fs");
      const home = process.env.HOME;
      const candidates = globSync(
        `${home}/.cache/puppeteer/chrome/*/chrome-linux64/chrome`);
      if (candidates.length) executablePath = candidates[0];
    }
  } catch { /* handled below */ }
}
if (!puppeteer) {
  console.error(
    "load_check: puppeteer is not installed; skipping. " +
    "Install it (npm install puppeteer) to run the browser load check. " +
    "The parity harness (run_parity.py) does not need a browser.");
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, "..");
const fixture = readFileSync(
  path.join(here, "fixtures", "jlcpcb-bom-page.html"), "utf-8");

const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html" });
  res.end(fixture);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

const browser = await puppeteer.launch({
  headless: true,
  executablePath,
  args: [
    `--disable-extensions-except=${extDir}`,
    `--load-extension=${extDir}`,
    "--no-sandbox",
  ],
});
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.hostname === "jlcpcb.com") {
      req.continue({ url: `http://127.0.0.1:${port}/` });
    } else {
      req.continue();
    }
  });
  await page.goto("https://jlcpcb.com/quote", {
    waitUntil: "networkidle0", timeout: 30000,
  });
  await page.waitForSelector("#kpf-panel", { timeout: 10000 });
  const panelText = await page.$eval("#kpf-panel", (el) => el.textContent);
  const highlighted = await page.$$eval("tr.kpf-row-block",
    (els) => els.length);
  const checks = [
    ["panel appears", true],
    ["verdict BLOCK shown", panelText.includes("BLOCK")],
    ["obsolete rule named", panelText.includes("PART_OBSOLETE")],
    ["SAMPLE honesty label visible", panelText.includes("SAMPLE")],
    ["LCSC-only row note shown", panelText.includes("C999999")],
    ["obsolete row highlighted", highlighted >= 1],
  ];
  let ok = true;
  for (const [name, passed] of checks) {
    console.log(`${passed ? "PASS" : "FAIL"}  ${name}`);
    if (!passed) ok = false;
  }
  console.log(ok ? "LOAD CHECK OK" : "LOAD CHECK FAILED");
  process.exitCode = ok ? 0 : 1;
} finally {
  await browser.close();
  server.close();
}
