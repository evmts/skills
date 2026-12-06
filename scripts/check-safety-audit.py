#!/usr/bin/env python3
"""Zero-drift linter for `SAFETY.md`, the safety-boundary audit of `evmts/skills`.

The linter scans every production JavaScript, TypeScript, and Python file for safety
boundaries (filesystem reads and writes, network requests, process spawns, process control,
dynamic code, regular expressions, and CI sandbox jobs), groups them by `(file, scope)`, and
requires `SAFETY.md` to carry exactly one registry row per scope with:

  * the exact operation signature found in the source (any added, removed, or moved
    boundary changes the signature and fails CI until the row is re-audited);
  * proof tiers from the 4-tier hierarchy `[FV]` > `[FUZZ]` > `[TEST]` > `[ARG]`, where
    `[ARG]` is mandatory and every higher tier must cite an existing evidence file of the
    matching kind;
  * a written safety argument of at least 80 characters.

It also verifies that the summary table in `SAFETY.md` matches the computed counts, so the
document cannot quote a number the scan does not produce.

Usage:
    python3 scripts/check-safety-audit.py              # lint, exit 1 on any drift
    python3 scripts/check-safety-audit.py --stats      # lint and print tier coverage
    python3 scripts/check-safety-audit.py --dump-json  # print the scanned inventory
    python3 scripts/check-safety-audit.py --self-test  # embedded unit and mutation tests
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]

PROD_GLOBS = [
    "scripts/*.mjs",
    "scripts/*.py",
    "bench/*.mjs",
    "test/fuzz/*.mjs",
    "verify/fuzz/*.mjs",
    "verify/smt/*.py",
    ".agents/uphill/metrics/*.mjs",
    ".smithers/workflows/*.ts",
]
EXCLUDE_SUFFIXES = (".test.mjs",)

JS_OPS = {
    "fs-read": re.compile(r"\b(?:readFileSync|readdirSync|statSync|lstatSync|existsSync|realpathSync)\("),
    "fs-write": re.compile(r"\b(?:writeFileSync|appendFileSync|mkdirSync|mkdtempSync|rmSync|unlinkSync|renameSync|symlinkSync)\("),
    "net": re.compile(r"(?<![.\w])fetch\("),
    "spawn": re.compile(r"(?<![.\w])(?:spawnSync|spawn|execFileSync|execSync|execFile)\("),
    "proc": re.compile(r"\bprocess\.(?:exit|argv|env|stdout|stderr|stdin|execPath)\b"),
    "dyn": re.compile(r"(?<![.\w])eval\(|\bnew Function\(|(?<![.\w])import\("),
    "regex": re.compile(r"\x00RE\x00|\bnew RegExp\("),
    "ci-job": re.compile(r"\bCiJob\.make\("),
}
PY_OPS = {
    "fs-read": re.compile(r"\.read_text\(|\.is_file\(|\.is_dir\(|\.exists\(|\.glob\(|\.rglob\(|\.iterdir\(|(?<![.\w])open\("),
    "fs-write": re.compile(r"\.write_text\(|\.unlink\(|\.mkdir\(|\bshutil\.(?:copy|copytree|rmtree)\(|\bmkdtemp\("),
    "spawn": re.compile(r"\bsubprocess\.(?:run|Popen|check_output|call)\("),
    "proc": re.compile(r"\bsys\.(?:exit\(|argv\b)|\bos\.environ\b"),
    "dyn": re.compile(r"(?<![.\w])(?:eval|exec|__import__)\("),
    "regex": re.compile(r"\bre\.(?:compile|search|match|fullmatch|findall|finditer|sub|split)\("),
}
OP_ORDER = ["fs-read", "fs-write", "net", "spawn", "proc", "dyn", "regex", "ci-job"]
TIERS = ["FV", "FUZZ", "TEST", "ARG"]
MIN_ARG_CHARS = 80

REGISTRY_BEGIN = "<!-- SAFETY-REGISTRY:BEGIN -->"
REGISTRY_END = "<!-- SAFETY-REGISTRY:END -->"
SUMMARY_BEGIN = "<!-- SAFETY-SUMMARY:BEGIN -->"
SUMMARY_END = "<!-- SAFETY-SUMMARY:END -->"

REGEX_PREV = set("(,=:[!&|?{};+-*%<>~^")
REGEX_KEYWORDS = ("return", "typeof", "case", "of", "in")


def blank_js(src: str) -> str:
    """Blanks comments and string/template contents, and replaces each regex literal with a
    `\\x00RE\\x00` marker. Newlines are preserved so line numbers stay valid."""
    out: list[str] = []
    i = 0
    n = len(src)
    prev_sig = ""
    word = ""
    if src.startswith("#!"):
        while i < n and src[i] != "\n":
            out.append(" ")
            i += 1
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            while i < n and src[i] != "\n":
                out.append(" ")
                i += 1
            continue
        if ch == "/" and nxt == "*":
            while i < n and not (src[i] == "*" and i + 1 < n and src[i + 1] == "/"):
                out.append("\n" if src[i] == "\n" else " ")
                i += 1
            out.append("  ")
            i += 2
            continue
        if ch in "\"'`":
            quote = ch
            out.append(quote)
            i += 1
            while i < n and src[i] != quote:
                if src[i] == "\\" and i + 1 < n:
                    out.append("  ")
                    i += 2
                    continue
                if src[i] == "\n" and quote != "`":
                    break
                out.append("\n" if src[i] == "\n" else " ")
                i += 1
            out.append(quote)
            i += 1
            prev_sig = quote
            word = ""
            continue
        if ch == "/" and (prev_sig == "" or prev_sig in REGEX_PREV or word in REGEX_KEYWORDS):
            j = i + 1
            in_class = False
            closed = False
            while j < n and src[j] != "\n":
                if src[j] == "\\":
                    j += 2
                    continue
                if src[j] == "[":
                    in_class = True
                elif src[j] == "]":
                    in_class = False
                elif src[j] == "/" and not in_class:
                    closed = True
                    break
                j += 1
            if closed:
                j += 1
                while j < n and src[j].isalpha():
                    j += 1
                out.append("\x00RE\x00")
                i = j
                prev_sig = ")"
                word = ""
                continue
        out.append(ch)
        if ch.isalnum() or ch in "_$":
            word = word + ch if (prev_sig.isalnum() or prev_sig in "_$") and word else ch
            prev_sig = ch
        elif not ch.isspace():
            prev_sig = ch
            word = ""
        i += 1
    return "".join(out)


def blank_py(src: str) -> str:
    """Blanks Python comments and string contents (including triple-quoted strings)."""
    out: list[str] = []
    i = 0
    n = len(src)
    while i < n:
        ch = src[i]
        if ch == "#":
            while i < n and src[i] != "\n":
                out.append(" ")
                i += 1
            continue
        if ch in "\"'":
            quote = src[i : i + 3] if src[i : i + 3] in ('"""', "'''") else ch
            out.append(" " * len(quote))
            i += len(quote)
            while i < n and src[i : i + len(quote)] != quote:
                if src[i] == "\\" and i + 1 < n:
                    out.append("  ")
                    i += 2
                    continue
                if src[i] == "\n" and len(quote) == 1:
                    break
                out.append("\n" if src[i] == "\n" else " ")
                i += 1
            out.append(" " * len(quote))
            i += len(quote)
            continue
        out.append(ch)
        i += 1
    return "".join(out)


JS_SCOPE_RE = re.compile(r"^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s+(\w+)|const\s+(\w+)\s*=)")
PY_SCOPE_RE = re.compile(r"^(?:def|class)\s+(\w+)")
JS_SCOPE_END = ("}", "};", "});", "})")


def scan_source(rel: str, text: str) -> dict[str, dict[str, int]]:
    """Returns {scope: {op: count}} for one source file."""
    is_py = rel.endswith(".py")
    code = blank_py(text) if is_py else blank_js(text)
    ops = PY_OPS if is_py else JS_OPS
    scopes: dict[str, dict[str, int]] = {}
    current = "<module>"
    for raw, line in zip(text.split("\n"), code.split("\n")):
        if is_py:
            match = PY_SCOPE_RE.match(line)
            if match:
                current = match.group(1)
            elif line[:1].strip() and not line.startswith((")", "]", "}", "@")):
                current = "<module>"
        else:
            match = JS_SCOPE_RE.match(line)
            if match and not raw.rstrip().endswith(";"):
                current = match.group(1) or match.group(2)
        for op, pattern in ops.items():
            hits = len(pattern.findall(line))
            if hits:
                bucket = scopes.setdefault(current, {})
                bucket[op] = bucket.get(op, 0) + hits
        if not is_py and current != "<module>" and raw.rstrip() in JS_SCOPE_END:
            current = "<module>"
    return scopes


def collect_prod_files(repo: pathlib.Path) -> list[str]:
    files: set[str] = set()
    for pattern in PROD_GLOBS:
        for path in repo.glob(pattern):
            rel = path.relative_to(repo).as_posix()
            if path.is_file() and not rel.endswith(EXCLUDE_SUFFIXES):
                files.add(rel)
    return sorted(files)


def scan_repo(repo: pathlib.Path) -> dict[tuple[str, str], dict[str, int]]:
    inventory: dict[tuple[str, str], dict[str, int]] = {}
    for rel in collect_prod_files(repo):
        for scope, counts in scan_source(rel, (repo / rel).read_text(encoding="utf-8")).items():
            inventory[(rel, scope)] = counts
    return inventory


def format_sig(counts: dict[str, int]) -> str:
    return " ".join(f"{op}×{counts[op]}" for op in OP_ORDER if counts.get(op))


def section(text: str, begin: str, end: str) -> str | None:
    if text.count(begin) != 1 or text.count(end) != 1:
        return None
    return text.split(begin, 1)[1].split(end, 1)[0]


def table_rows(block: str) -> list[list[str]]:
    rows: list[list[str]] = []
    for line in block.split("\n"):
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in re.split(r"(?<!\\)\|", line.strip("|"))]
        if all(re.fullmatch(r":?-{3,}:?", c) for c in cells):
            continue
        rows.append(cells)
    return rows[1:] if rows else []


def evidence_kind(path: str) -> set[str]:
    kinds: set[str] = set()
    if path.startswith(("verify/lean/", "verify/smt/")):
        kinds.add("FV")
    if path.startswith(("test/fuzz/", "verify/fuzz/")) or path == "test/adversarial-fuzz.test.mjs":
        kinds.add("FUZZ")
    if path.endswith(".test.mjs") or path.startswith((".github/workflows/", "scripts/check-", "verify/smt/run_smt_suite.py", "bench/")):
        kinds.add("TEST")
    return kinds


def compute_summary(inventory: dict[tuple[str, str], dict[str, int]], tiers_by_key: dict[tuple[str, str], set[str]]) -> dict[str, str]:
    total = len(inventory)
    ops = sum(sum(c.values()) for c in inventory.values())
    files = len({f for f, _ in inventory})

    def tier(name: str) -> str:
        count = sum(1 for key in inventory if name in tiers_by_key.get(key, set()))
        return f"{count} / {total}"

    per_op = {op: sum(c.get(op, 0) for c in inventory.values()) for op in OP_ORDER}
    return {
        "Production files with safety boundaries": str(files),
        "Audited `(file, scope)` entries": str(total),
        "Tracked boundary operations": str(ops),
        "Operations by kind": ", ".join(f"{op} {per_op[op]}" for op in OP_ORDER if per_op[op]),
        "Scopes backed by `[FV]` (Lean 4 / SMT-LIB2)": tier("FV"),
        "Scopes backed by `[FUZZ]` (seeded and differential fuzzing)": tier("FUZZ"),
        "Scopes backed by `[TEST]` (deterministic tests, self-tests, CI gates)": tier("TEST"),
        "Scopes backed by `[ARG]` (written safety argument)": tier("ARG"),
    }


def check_safety_md(repo: pathlib.Path, md_rel: str = "SAFETY.md") -> tuple[list[str], dict[str, str]]:
    errors: list[str] = []
    inventory = scan_repo(repo)
    md_path = repo / md_rel
    if not md_path.is_file():
        return [f"{md_rel} is missing"], {}
    text = md_path.read_text(encoding="utf-8")
    registry = section(text, REGISTRY_BEGIN, REGISTRY_END)
    if registry is None:
        return [f"{md_rel}: registry markers {REGISTRY_BEGIN} / {REGISTRY_END} must each appear exactly once"], {}

    seen: dict[tuple[str, str], list[str]] = {}
    tiers_by_key: dict[tuple[str, str], set[str]] = {}
    for cells in table_rows(registry):
        if len(cells) != 6:
            errors.append(f"registry row has {len(cells)} cells, expected 6: {cells[:2]}")
            continue
        file_cell, scope_cell, sig, tiers_cell, evidence_cell, argument = cells
        key = (file_cell.strip("`"), scope_cell.strip("`"))
        label = f"{key[0]} :: {key[1]}"
        if key in seen:
            errors.append(f"{label}: duplicate registry row")
            continue
        seen[key] = cells
        if key not in inventory:
            errors.append(f"{label}: stale row (no such scope with safety boundaries in the source)")
            continue
        expected_sig = format_sig(inventory[key])
        if sig != expected_sig:
            errors.append(f"{label}: operation signature drift (SAFETY.md `{sig}`, source `{expected_sig}`); re-audit this scope")
        tiers = set(re.findall(r"\[(\w+)\]", tiers_cell))
        tiers_by_key[key] = tiers
        unknown = tiers - set(TIERS)
        if unknown:
            errors.append(f"{label}: unknown proof tiers {sorted(unknown)}")
        if "ARG" not in tiers:
            errors.append(f"{label}: the `[ARG]` tier is mandatory")
        if len(argument) < MIN_ARG_CHARS:
            errors.append(f"{label}: safety argument is too short ({len(argument)} < {MIN_ARG_CHARS} characters)")
        evidence = re.findall(r"`([^`]+)`", evidence_cell)
        kinds: set[str] = set()
        for path in evidence:
            if not (repo / path).exists():
                errors.append(f"{label}: evidence path `{path}` does not exist")
            kinds |= evidence_kind(path)
        for tier in ("FV", "FUZZ", "TEST"):
            if tier in tiers and tier not in kinds:
                errors.append(f"{label}: tier `[{tier}]` claimed without a matching evidence file")
    for key in sorted(inventory):
        if key not in seen:
            errors.append(f"{key[0]} :: {key[1]}: unaudited safety boundary (`{format_sig(inventory[key])}`); add a registry row")

    summary = compute_summary(inventory, tiers_by_key)
    summary_block = section(text, SUMMARY_BEGIN, SUMMARY_END)
    if summary_block is None:
        errors.append(f"{md_rel}: summary markers {SUMMARY_BEGIN} / {SUMMARY_END} must each appear exactly once")
    else:
        documented = {cells[0]: cells[1].strip("*") for cells in table_rows(summary_block) if len(cells) == 2}
        for metric, value in summary.items():
            if documented.get(metric) != value:
                errors.append(f"summary drift: `{metric}` is documented as {documented.get(metric)!r} but computed as {value!r}")
        for metric in documented:
            if metric not in summary:
                errors.append(f"summary drift: unknown metric row `{metric}`")
    return errors, summary


def self_test() -> int:
    import tempfile

    failures: list[str] = []
    cases = 0

    def expect(label: str, cond: bool) -> None:
        nonlocal cases
        cases += 1
        if not cond:
            failures.append(label)

    js = (
        'import { readFileSync } from "node:fs";\n'
        "// readFileSync( in a comment\n"
        'const note = "fetch( and process.exit in a string";\n'
        "export function load(p) {\n"
        "  const text = readFileSync(p, 'utf8');\n"
        "  return text.split(/\\r?\\n/).filter((l) => /^[a-z]+$/.test(l));\n"
        "}\n"
        "export async function probe(u) {\n"
        "  const res = await fetch(u);\n"
        "  return res.status / 2 / 1;\n"
        "}\n"
        "if (process.argv[2]) process.exit(1);\n"
    )
    scanned = scan_source("x.mjs", js)
    expect("js: fs-read and regex literals attributed to load", scanned.get("load") == {"fs-read": 1, "regex": 2})
    expect("js: fetch attributed to probe, division is not a regex", scanned.get("probe") == {"net": 1})
    expect("js: module-level process use", scanned.get("<module>") == {"proc": 2})
    expect("js: comment and string contents ignored", len(scanned) == 3)
    expect("js: shebang is not a regex", scan_source("x.mjs", "#!/usr/bin/env node\nconst a = 1;\n") == {})
    expect("js: member .exec( is not a spawn", scan_source("x.mjs", "const m = re.exec(s);\n") == {})
    expect("js: spawnSync detected", scan_source("x.mjs", "spawnSync('z3');\n") == {"<module>": {"spawn": 1}})
    expect("js: regex containing quotes and slash class", scan_source("x.mjs", "const r = /[\"'`/]+/g;\nconst s = \"fetch(\";\n") == {"<module>": {"regex": 1}})
    py = (
        "import subprocess\n"
        "# subprocess.run( in a comment\n"
        'DOC = """open( and sys.exit( in a docstring"""\n'
        "def run(p):\n"
        "    text = p.read_text()\n"
        "    return subprocess.run(['z3'], check=False)\n"
        "\n"
        "sys.exit(run(1))\n"
    )
    scanned_py = scan_source("x.py", py)
    expect("py: read and spawn attributed to run", scanned_py.get("run") == {"fs-read": 1, "spawn": 1})
    expect("py: module-level exit", scanned_py.get("<module>") == {"proc": 1})
    expect("signature formatting is ordered", format_sig({"regex": 2, "fs-read": 1}) == "fs-read×1 regex×2")

    def run_case(label: str, mutate, needle: str | None) -> None:
        with tempfile.TemporaryDirectory(prefix="skills-safety-selftest-") as tmp_name:
            tmp = pathlib.Path(tmp_name)
            (tmp / "scripts").mkdir()
            (tmp / "test").mkdir()
            (tmp / "scripts/tool.mjs").write_text(js, encoding="utf-8")
            (tmp / "scripts/tool.test.mjs").write_text("readFileSync('x');\n", encoding="utf-8")
            (tmp / "test/tool.test.mjs").write_text("// test\n", encoding="utf-8")
            arg = "The path comes from a trusted caller and the read is bounded by the file size; errors propagate to the caller."
            rows = [
                ("scripts/tool.mjs", "<module>", "proc×2", "[TEST] [ARG]", "`test/tool.test.mjs`", arg),
                ("scripts/tool.mjs", "load", "fs-read×1 regex×2", "[TEST] [ARG]", "`test/tool.test.mjs`", arg),
                ("scripts/tool.mjs", "probe", "net×1", "[ARG]", "none", arg),
            ]
            rows = mutate(rows)
            inventory = scan_repo(tmp)
            tiers = {(r[0], r[1]): set(re.findall(r"\[(\w+)\]", r[3])) for r in rows}
            summary = compute_summary(inventory, tiers)
            if label == "summary drift":
                summary["Tracked boundary operations"] = "999"
            body = "\n".join(f"| `{r[0]}` | `{r[1]}` | {r[2]} | {r[3]} | {r[4]} | {r[5]} |" for r in rows)
            summary_rows = "\n".join(f"| {k} | **{v}** |" for k, v in summary.items())
            (tmp / "SAFETY.md").write_text(
                f"{SUMMARY_BEGIN}\n| Metric | Value |\n| --- | ---: |\n{summary_rows}\n{SUMMARY_END}\n"
                f"{REGISTRY_BEGIN}\n| File | Scope | Ops | Tiers | Evidence | Argument |\n| --- | --- | --- | --- | --- | --- |\n{body}\n{REGISTRY_END}\n",
                encoding="utf-8",
            )
            errors, _ = check_safety_md(tmp)
            if needle is None:
                expect(label, errors == [])
            else:
                expect(label, any(needle in e for e in errors))

    def replace(index: int, column: int, value: str):
        def apply(rows):
            rows = [list(r) for r in rows]
            rows[index][column] = value
            return rows
        return apply

    run_case("clean registry passes", lambda r: r, None)
    run_case("missing row", lambda r: r[:-1], "unaudited safety boundary")
    run_case("stale row", lambda r: r + [("scripts/tool.mjs", "gone", "net×1", "[ARG]", "none", r[0][5])], "stale row")
    run_case("duplicate row", lambda r: r + [r[0]], "duplicate registry row")
    run_case("signature drift", replace(1, 2, "fs-read×1"), "operation signature drift")
    run_case("missing ARG tier", replace(2, 3, "[TEST]"), "`[ARG]` tier is mandatory")
    run_case("weak argument", replace(2, 5, "Safe."), "too short")
    run_case("broken evidence path", replace(1, 4, "`test/missing.test.mjs`"), "does not exist")
    run_case("tier without evidence kind", replace(1, 3, "[FV] [TEST] [ARG]"), "claimed without a matching evidence file")
    run_case("unknown tier", replace(2, 3, "[MAGIC] [ARG]"), "unknown proof tiers")
    run_case("summary drift", lambda r: r, "summary drift")

    if failures:
        print("Safety audit self-test FAILED: " + "; ".join(failures))
        return 1
    print(f"OK (--self-test): {cases} safety audit scanner and drift cases")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--safety-md", default="SAFETY.md", help="path to SAFETY.md relative to the repo root")
    ap.add_argument("--stats", action="store_true", help="print coverage and proof-tier statistics")
    ap.add_argument("--dump-json", action="store_true", help="dump the scanned inventory as JSON and exit 0")
    ap.add_argument("--self-test", action="store_true", help="run embedded unit and mutation tests")
    args = ap.parse_args()
    if args.self_test:
        return self_test()
    if args.dump_json:
        inventory = scan_repo(REPO)
        print(json.dumps([{"file": f, "scope": s, "ops": format_sig(c)} for (f, s), c in sorted(inventory.items())], indent=2))
        return 0
    errors, summary = check_safety_md(REPO, args.safety_md)
    if errors:
        print(f"Safety audit FAILED: {len(errors)} drift error(s)")
        for err in errors:
            print(f"  - {err}")
        return 1
    if args.stats:
        for metric, value in summary.items():
            print(f"  {metric}: {value}")
    print(
        f"OK: {summary['Audited `(file, scope)` entries']} audited scopes, "
        f"{summary['Tracked boundary operations']} boundary operations, 0 drift"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
