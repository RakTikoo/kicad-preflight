#!/usr/bin/env python3
"""Validate the extension and build the distributable zip.

Static validation: manifest parses, is Manifest V3, and every file it
references (content-script js/css) exists. The zip contains exactly
what a Chromium browser needs to load the extension unpacked or from
the archive: manifest.json + src/. Tests, fixtures and tools stay out.

    python3 browser-extension/tools/package.py
    -> browser-extension/dist/kicad-preflight-browser-extension-<v>.zip

The zip is a build artifact (dist/ is git-ignored). The extension is
NOT submitted to any web store by this script — store listing is a
separate, human decision.
"""

import json
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
EXT = HERE.parent


def main():
    manifest = json.loads((EXT / "manifest.json").read_text("utf-8"))
    assert manifest["manifest_version"] == 3, "manifest must be MV3"
    for field in ("name", "version", "description"):
        assert manifest.get(field), f"manifest missing {field}"
    files = ["manifest.json"]
    for script in manifest.get("content_scripts", []):
        for rel in script.get("js", []) + script.get("css", []):
            assert (EXT / rel).is_file(), f"manifest references {rel}, missing"
            files.append(rel)
        assert script.get("matches"), "content script has no matches"
    dist = EXT / "dist"
    dist.mkdir(exist_ok=True)
    out = dist / (f"kicad-preflight-browser-extension-"
                  f"{manifest['version']}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in files:
            zf.write(EXT / rel, rel)
    print(f"manifest OK (MV3, {len(files)} files)")
    print(f"wrote {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
