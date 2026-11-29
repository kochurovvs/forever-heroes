#!/usr/bin/env python3
"""Package a published dashboard snapshot into a self-contained preview HTML.

This only reads the published site. It never publishes, refreshes profiles, or
modifies source snapshots. Reagent experiments can replace the craft renderer
and add DATA.reagentHelp and DATA.utilityHelp while preserving other DATA fields.
"""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html import unescape
import json
import mimetypes
from pathlib import Path
import re
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen


ASSET_PATH = re.compile(
    r"(?<![A-Za-z0-9_/-])assets/[A-Za-z0-9_./-]+\.(?:webp|png|jpe?g|svg|woff2?|ttf|otf|gif|ico)\b",
    re.IGNORECASE,
)


def attribute(tag, name):
    match = re.search(r"\b" + re.escape(name) + r"\s*=\s*([\"'])(.*?)\1", tag, re.I | re.S)
    return unescape(match.group(2)) if match else None


def replace_json_constant(script, name, transform):
    marker = re.search(r"\bconst\s+" + re.escape(name) + r"\s*=\s*", script)
    if not marker:
        raise ValueError(f"Snapshot does not contain const {name}")
    value, consumed = json.JSONDecoder().raw_decode(script[marker.end():])
    replacement = json.dumps(transform(value), ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return script[:marker.end()] + replacement + script[marker.end() + consumed:]


class AssetCache:
    def __init__(self, base_url, directory, local_assets):
        self.base_url = base_url
        self.directory = directory
        self.local_assets = local_assets
        directory.mkdir(parents=True, exist_ok=True)

    def absolute(self, ref):
        return urljoin(self.base_url, ref)

    def read(self, ref):
        url = self.absolute(ref)
        parsed = urlparse(url)
        suffix = Path(parsed.path).suffix
        cached = self.directory / (sha256(url.encode()).hexdigest() + suffix)
        if cached.exists():
            return cached.read_bytes()
        # Reuse the exact assets captured alongside this source HTML.
        if not urlparse(ref).scheme and self.local_assets:
            local = self.local_assets / Path(parsed.path).name
            if local.is_file():
                body = local.read_bytes()
                cached.write_bytes(body)
                return body
        for attempt in range(3):
            try:
                request = Request(url, headers={"User-Agent": "ForeverHeroesPreview/1.0"})
                with urlopen(request, timeout=25) as response:
                    body = response.read()
                cached.write_bytes(body)
                return body
            except Exception:
                if attempt == 2:
                    raise

    def text(self, ref):
        return self.read(ref).decode("utf-8")

    def data_url(self, ref):
        mime = mimetypes.guess_type(urlparse(ref).path)[0] or "application/octet-stream"
        return f"data:{mime};base64," + base64.b64encode(self.read(ref)).decode("ascii")


def collect_icons(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key == "icon" and isinstance(item, str) and item.startswith("https://"):
                yield item
            else:
                yield from collect_icons(item)
    elif isinstance(value, list):
        for item in value:
            yield from collect_icons(item)


def package(args):
    page = args.input_html.read_text(encoding="utf-8")
    cache = AssetCache(args.base_url, args.asset_cache, args.local_assets)
    reagents = None
    utility_help = None
    if args.reagent_data:
        payload = json.loads(args.reagent_data.read_text(encoding="utf-8"))
        if isinstance(payload, list):
            reagents, utility_help = payload, []
        elif isinstance(payload, dict):
            reagents = payload.get("reagentHelp", [])
            utility_help = payload.get("utilityHelp", [])
        if not isinstance(reagents, list) or not isinstance(utility_help, list):
            raise ValueError("--reagent-data must contain an array or "
                             "{reagentHelp: [...], utilityHelp: [...]}")

    external_styles = []
    for match in re.finditer(r"<link\b[^>]*>", page, re.I):
        tag = match.group(0)
        if (attribute(tag, "rel") or "").lower() == "stylesheet":
            external_styles.append((tag, attribute(tag, "href")))
    external_scripts = []
    for match in re.finditer(r"<script\b[^>]*>\s*</script\s*>", page, re.I):
        tag = match.group(0)
        if src := attribute(tag, "src"):
            external_scripts.append((tag, src))
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        fetched = dict(zip(
            [ref for _, ref in external_styles + external_scripts],
            pool.map(cache.text, [ref for _, ref in external_styles + external_scripts]),
        ))

    for tag, ref in external_styles:
        css = fetched[ref]
        if re.search(r"</style", css, re.I):
            raise ValueError(f"Unexpected closing style tag inside {ref}")
        page = page.replace(tag, "<style>" + css + "</style>", 1)

    craft_script_count = 0
    for tag, ref in external_scripts:
        script = fetched[ref]
        if re.search(r"^function createGuildCraft\(", script, re.M):
            craft_script_count += 1
            if args.panel_js:
                renderer = args.panel_js.read_text(encoding="utf-8").strip() + "\n\n"
                script, count = re.subn(
                    r"^function createGuildCraft\(.*?(?=^const guildCraft\s*=)",
                    lambda _: renderer,
                    script,
                    flags=re.M | re.S,
                )
                if count != 1:
                    raise ValueError("Cannot uniquely locate the craft renderer block")
            if args.panel_js or reagents is not None:
                script, count = re.subn(
                    r"const guildCraft\s*=\s*createGuildCraft\(DATA\.craft\s*\|\|\s*\[\],\s*armoryAssets,\s*esc"
                    r"(?:,\s*DATA\.reagentHelp\s*\|\|\s*\[\](?:,\s*DATA\.utilityHelp\s*\|\|\s*\[\])?)?\s*\);",
                    "const guildCraft=createGuildCraft(DATA.craft || [],armoryAssets,esc,DATA.reagentHelp || [],DATA.utilityHelp || []);",
                    script,
                )
                if count != 1:
                    raise ValueError("Cannot uniquely locate createGuildCraft invocation")
            if reagents is not None:
                script = replace_json_constant(script, "DATA", lambda data: {
                    **data, "reagentHelp": reagents, "utilityHelp": utility_help
                })
                marker = re.search(r"\bconst\s+armoryAssets\s*=\s*", script)
                current_assets, _ = json.JSONDecoder().raw_decode(script[marker.end():])
                icons = sorted(icon for icon in set(collect_icons([reagents, utility_help]))
                               if not current_assets.get("icons", {}).get(icon))
                with ThreadPoolExecutor(max_workers=args.workers) as pool:
                    extra_icons = dict(zip(icons, pool.map(cache.data_url, icons)))
                script = replace_json_constant(script, "armoryAssets", lambda assets: {
                    **assets, "icons": {**assets.get("icons", {}), **extra_icons}
                })
        # Inline script markup must not terminate on JSON/string contents.
        script = re.sub(r"</script", r"<\\/script", script, flags=re.I)
        page = page.replace(tag, "<script>" + script + "</script>", 1)
    if (args.panel_js or reagents is not None) and craft_script_count != 1:
        raise ValueError("Expected exactly one script containing the craft renderer")

    if args.extra_css:
        styles = "\n".join(path.read_text(encoding="utf-8") for path in args.extra_css)
        if re.search(r"</style", styles, re.I):
            raise ValueError("Unexpected closing style tag in --extra-css")
        page = page.replace("<script>", "<style>" + styles + "</style><script>", 1)

    # The generated dashboard uses the same asset paths in HTML, CSS, and JS
    # maps. Replacing each exact path keeps all three resource layers aligned.
    references = sorted(set(ASSET_PATH.findall(page)))
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        embedded = dict(zip(references, pool.map(cache.data_url, references)))
    page = ASSET_PATH.sub(lambda match: embedded[match.group(0)], page)
    if re.search(r"<script\b[^>]*\bsrc=|<link\b[^>]*rel=[\"']stylesheet", page, re.I):
        raise ValueError("Some linked scripts or styles were not embedded")
    args.output_html.parent.mkdir(parents=True, exist_ok=True)
    args.output_html.write_text(page, encoding="utf-8")
    print(json.dumps({
        "output": str(args.output_html.resolve()),
        "bytes": args.output_html.stat().st_size,
        "scripts": len(external_scripts), "stylesheets": len(external_styles),
        "embedded_assets": len(references),
        "reagent_help_rows": len(reagents) if reagents is not None else None,
        "utility_help_rows": len(utility_help) if utility_help is not None else None,
        "asset_cache": str(args.asset_cache.resolve()),
    }, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-html", required=True, type=Path)
    parser.add_argument("--output-html", required=True, type=Path)
    parser.add_argument("--base-url", default="https://kochurovvs.github.io/forever-heroes/")
    parser.add_argument("--local-assets", type=Path)
    parser.add_argument("--asset-cache", type=Path)
    parser.add_argument("--panel-js", type=Path)
    parser.add_argument("--reagent-data", type=Path)
    parser.add_argument("--extra-css", type=Path, action="append")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()
    args.local_assets = args.local_assets or args.input_html.parent / "live-assets"
    args.asset_cache = args.asset_cache or args.input_html.parent / "snapshot-asset-cache"
    if not 1 <= args.workers <= 8:
        parser.error("--workers must be between 1 and 8")
    package(args)


if __name__ == "__main__":
    main()
