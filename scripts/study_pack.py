"""Build a reproducible offline classroom archive. Python 3.9+ and Node.js 24+."""

import csv
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import json
from math import isclose
from pathlib import Path
import posixpath
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
APP = "PackReplay.html"
ARCHIVE = "PackReplay-study.zip"
SUMS = "SHA256SUMS.txt"
PREFIX = "PackReplay/"
# No recursive file discovery. Only public teaching materials and dependency-free code.
SOURCES = """
LICENSE
docs/study-pack.md docs/model.md docs/experiments.md docs/observer.md
docs/interop.md docs/cli.md docs/sample-license.txt
examples/studio.json examples/studio-replanned.json
examples/groups.csv examples/EnergyStorageLab-pack.csv
examples/WattShift-result.json examples/WattShift-replanned-result.json
examples/check_replay.py examples/PackReplay.ipynb
scripts/replay.mjs
src/base.ts src/workspace.ts
src/core/physics.ts src/core/replay.ts
src/bridge/context.ts src/bridge/demo.ts src/bridge/exchange.ts src/bridge/index.ts
src/bridge/link.ts src/bridge/pack.ts src/bridge/plan.ts src/bridge/types.ts
src/experiments/balance.ts src/experiments/drift.ts src/experiments/groups.ts
src/experiments/index.ts src/experiments/observer.ts src/experiments/types.ts
tests/replay.test.ts tests/cli.test.ts tests/observer.test.ts tests/experiments.test.ts
""".split()

LINK = re.compile(r"\[([^\]\n]+)\]\(([^)\n]+)\)")
NOTEBOOK_CHECK = r'''
import io, json
from contextlib import redirect_stdout
from pathlib import Path
book = json.loads(Path("examples/PackReplay.ipynb").read_text(encoding="utf-8"))
cells = [c for c in book["cells"] if c["cell_type"] == "code"]
if book["nbformat"] != 4 or not cells:
    raise ValueError("Expected a runnable v4 notebook")
scope = {}
for n, cell in enumerate(cells, 1):
    stream = io.StringIO()
    with redirect_stdout(stream):
        exec(compile("".join(cell["source"]), cell["id"], "exec"), scope)
    saved = "".join("".join(o["text"]) for o in cell["outputs"])
    if cell["execution_count"] != n or saved != stream.getvalue():
        raise ValueError("Stale notebook output in " + cell["id"])
print("Verified", len(cells), "notebook cells.")
'''


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(cwd, *args):
    return subprocess.check_output(args, cwd=cwd, timeout=90)


def replay(cwd, *args):
    return run(cwd, "node", "scripts/replay.mjs", *args)


def classroom_guide(markdown):
    """The printed handout and browser entry share the short, bilingual README."""
    def relink(match):
        if urlsplit(match[2]).scheme:
            return match[0]
        return f"[{match[1]}]({posixpath.normpath('docs/' + match[2])})"

    text = LINK.sub(relink, markdown)
    text = text.replace("`PackReplay.html`", "[PackReplay.html](PackReplay.html)")
    for name in ("studio-ledger.csv", "studio-replanned-ledger.csv", "WattShift-from-PackReplay.json"):
        text = text.replace(f"`{name}`", f"[{name}](examples/{name})")
    return text


def start_page(readme):
    # Deliberately restricted to the headings, paragraphs, inline spans and fenced
    # commands of docs/study-pack.md. Literal input is escaped before markup.
    def inline(raw):
        s = escape(raw)
        s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        return LINK.sub(r'<a href="\2">\1</a>', s)

    blocks = []
    for part in readme.strip().split("\n\n"):
        if part.startswith("```sh\n") and part.endswith("\n```"):
            blocks.append("<pre><code>" + escape(part[6:-4]) + "</code></pre>")
        elif part.startswith("# "):
            blocks.append("<h1>" + inline(part[2:]) + "</h1>")
            blocks.append('<nav><a href="PackReplay.html?lang=zh">打开回放台</a>'
                          '<a href="PackReplay.html?lang=en">Open in English</a></nav>')
        elif part.startswith("## "):
            blocks.append("<h2>" + inline(part[3:]) + "</h2>")
        else:
            blocks.append("<p>" + inline(part) + "</p>")
    return ("""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PackReplay · 课堂指南 / Study guide</title>
<style>
*{box-sizing:border-box}body{margin:auto;padding:clamp(18px,5vw,64px);max-width:940px;
background:#f5f8f7;color:#16302b;font:16px/1.68 system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:clamp(25px,4vw,36px);line-height:1.25;letter-spacing:-.03em}
h2{font-size:21px;line-height:1.4;border-top:1px solid #bfd6cf;padding-top:1.2em;margin-top:1.7em}
a,strong{color:#075f50}a{text-underline-offset:3px}nav{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}
nav a{background:#065d50;color:white;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600}
nav a:hover{background:#003f36}p{margin:.75em 0}code{font: .91em/1.6 Consolas,monospace}
pre{background:#e4efeb;border-left:3px solid #0b7461;padding:12px 16px;white-space:pre-wrap}
@page{size:A4;margin:15mm}
@media print{body{padding:0;font-size:10.5pt;line-height:1.42;background:white}nav{display:none}
h1{font-size:18pt;margin:0 0 10px}h2{font-size:13pt;padding-top:.65em;margin:1em 0 .6em;break-after:avoid}
h2:nth-of-type(3){break-before:page;margin-top:0}
p{margin:.52em 0}pre{font-size:9.2pt}p,pre{break-inside:avoid}}
</style></head><body><main>""" + "\n".join(blocks) + "</main></body></html>\n").encode()


def collect(release):
    html = release / APP
    require(html.is_file(), "Missing release/PackReplay.html. Run pnpm build first.")
    app = html.read_bytes()
    require(b'<script type="module">' in app and b'id="licenses"' in app and b"PackReplay" in app
            and b'./assets/' not in app, "Expected the portable HTML build with licenses.")
    assets = {name: (ROOT / name).read_bytes() for name in SOURCES}
    assets[APP] = app
    # This classroom copy exposes only the two commands which work without npm.
    project = json.loads((ROOT / "package.json").read_bytes())
    package = {key: project[key] for key in ("name", "version", "private", "type", "license", "engines")}
    package["scripts"] = {key: project["scripts"][key] for key in ("replay", "test")}
    assets["package.json"] = (json.dumps(package, indent=2) + "\n").encode()
    for name in ("docs/experiments.md", "docs/interop.md", "docs/observer.md"):
        text = assets[name].decode("utf-8").replace("https://7iinny.github.io/PackReplay/", "../PackReplay.html")
        if name == "docs/interop.md":
            # The frontend development checkout and Vite are intentionally omitted.
            text = text.partition("## 开发者验收")[0].rstrip() + "\n"
        assets[name] = text.encode()
    guide = classroom_guide(assets["docs/study-pack.md"].decode().replace("\r\n", "\n"))
    assets["README.md"] = guide.encode()
    assets["START-HERE.html"] = start_page(guide)
    for case in ("studio", "studio-replanned"):
        assets[f"examples/{case}-ledger.csv"] = replay(
            ROOT, "--input", f"examples/{case}.json", "--format", "ledger")
    assets["examples/WattShift-from-PackReplay.json"] = replay(
        ROOT, "--input", "examples/studio.json", "--format", "study")
    return assets


class LocalLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.targets = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for key in ("src", "href"):
            link = attrs.get(key, "")
            if link and not link.startswith("data:"):
                require(tag == "a" or not urlsplit(link).scheme, "External asset " + link)
                self.targets.append(link)


def check_links(assets):
    """Resolve document and notebook links at their actual ZIP depth."""
    count = 0
    for name, data in assets.items():
        if name.endswith(".html"):
            parser = LocalLinks()
            parser.feed(data.decode())
            parser.close()
            targets = parser.targets
        elif name.endswith((".md", ".ipynb")):
            body = data.decode()
            if name.endswith(".ipynb"):
                body = "\n".join("".join(c["source"]) for c in json.loads(data)["cells"]
                                 if c["cell_type"] == "markdown")
            targets = [m[2] for m in LINK.finditer(body)]
        elif name.endswith((".ts", ".mjs")):
            imports = re.findall(r"""\bfrom\s+["']([^'"]+)["']""", data.decode())
            targets = [module for module in imports if not module.startswith("node:")]
            require(all(module.startswith(".") for module in targets), "External import in " + name)
        else:
            continue
        for target in targets:
            parts = urlsplit(target)
            if parts.scheme == "https":
                continue  # Optional source citations, not files needed to run offline.
            require(not parts.scheme and not parts.netloc, f"Invalid link in {name}: {target}")
            if parts.path:
                path = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(parts.path)))
                require(path in assets, f"Missing local link {name} -> {target}")
                count += 1
    return count


def check_ledger(path, expected):
    records = list(csv.DictReader(path.read_text(encoding="utf-8-sig").splitlines()))
    require(len(records) == len(expected) == 24, f"{path.name} must have 24 rows")
    for h, (record, row) in enumerate(zip(records, expected)):
        require(int(record["hour"]) == row["hour"] == h, "Wrong ledger hour")
        for column, field in (("planned_charge_kw", "charge"), ("planned_discharge_kw", "discharge"),
                              ("actual_charge_kwh", "actualCharge"), ("actual_discharge_kwh", "actualDischarge"),
                              ("missed_charge_kwh", "missedCharge"), ("missed_discharge_kwh", "missedDischarge"),
                              ("plan_soc_fraction", "plannedSoc"), ("actual_equivalent_soc_fraction", "actualSoc"),
                              ("group_min_fraction", "minGroupSoc"), ("group_max_fraction", "maxGroupSoc"),
                              ("loss_kwh", "lossKWh")):
            require(isclose(float(record[column]), row[field], abs_tol=1e-10),
                    f"{path.name} hour {h}: {field} mismatch")
        event = row["limit"]
        groups = "|".join(f"G{i + 1:02d}" for i in event["groups"]) if event else ""
        require(record["limiting_groups"] == groups, "Wrong limiting group")
        minutes = record["limit_minute"]
        require(isclose(float(minutes), event["minute"]) if event else minutes == "", "Wrong stop time")


def verify_extracted(root):
    """Use only files from the extracted archive, never modules in the checkout."""
    python = (sys.executable, "-I", "-B", "-X", "utf8")
    examples = root / "examples"
    for case, flags in (
        ("studio", ("--plan", "examples/WattShift-result.json", "--pack",
                    "examples/EnergyStorageLab-pack.csv", "--groups", "examples/groups.csv")),
        ("studio-replanned", ("--plan", "examples/WattShift-replanned-result.json")),
    ):
        name = f"examples/{case}.json"
        saved = json.loads((root / name).read_bytes())
        raw = replay(root, *flags)
        result = json.loads(raw)
        for field in ("input", "result", "plan", "pack"):
            require(result[field] == saved[field], f"{name} inconsistent at {field}")
        require(run(root, *python, "examples/check_replay.py", name).startswith(b"PASS"), name)
        check_ledger(examples / f"{case}-ledger.csv", result["result"]["hours"])
        if case == "studio":
            base_cost = result["plan"]["cost"]
            hit = result["result"]["firstLimit"]
            require(hit["group"] == 16 and round(hit["minute"] * 60) == 4239,
                    "Expected G17 to reach its limit at 01:10:39")
        else:
            study = json.loads((examples / "WattShift-from-PackReplay.json").read_bytes())
            require(study == saved["plan"]["study"] and study["scenario"]["battery"]["maxSoc"] == 0.82
                    and study["packReplay"]["maxSoc"] == 0.9 and not result["result"]["limits"]
                    and round(result["plan"]["cost"] - base_cost, 2) == 6.50, "Unexpected replan")
    # The notebook is a fixed, version-controlled teaching asset. Never execute uploaded archives.
    print(run(root, *python, "-c", NOTEBOOK_CHECK).decode().strip())
    run(root, "node", "--test", "tests/*.test.ts")


def write_zip(path, assets):
    with ZipFile(path, "w") as archive:
        for name, data in sorted(assets.items()):
            item = ZipInfo(PREFIX + name, (1980, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            archive.writestr(item, data, ZIP_DEFLATED, compresslevel=9)


def build(release):
    assets = collect(release)
    links = check_links(assets)
    # Stage on the same volume so both outputs can be replaced after all checks pass.
    with TemporaryDirectory(dir=release) as stage:
        folder = Path(stage)
        bundle, sums = folder / ARCHIVE, folder / SUMS
        write_zip(bundle, assets)
        with ZipFile(bundle) as archive:
            expected = [PREFIX + name for name in sorted(assets)]
            require(archive.namelist() == expected and archive.testzip() is None, "ZIP inventory or CRC failure")
            archive.extractall(folder)
        extracted = folder / PREFIX
        for name, data in assets.items():
            require((extracted / name).read_bytes() == data, "ZIP changed " + name)
        verify_extracted(extracted)
        hashes = ((APP, sha256(assets[APP]).hexdigest()), (ARCHIVE, sha256(bundle.read_bytes()).hexdigest()))
        sums.write_bytes("".join(f"{digest}  {name}\n" for name, digest in hashes).encode("ascii"))
        require((release / APP).read_bytes() == assets[APP], "HTML changed while packaging. Run again.")
        target = release / ARCHIVE
        previous = target.read_bytes() if target.exists() else None
        bundle.replace(target)
        try:
            sums.replace(release / SUMS)
        except OSError:
            if previous is None:
                target.unlink()
            else:
                bundle.write_bytes(previous)
                bundle.replace(target)
            raise
    print(f"Verified {len(assets)} files and {links} local references. Wrote release/{ARCHIVE} and {SUMS}.")


if __name__ == "__main__":
    build(ROOT / "release")
