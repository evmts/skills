#!/usr/bin/env python3
"""Lean 4 proof hygiene gate for `verify/lean`.

Static mode (default) fails when any `.lean` file contains `sorry`, `admit`, a user `axiom`,
`native_decide`, `unsafe`, `implemented_by`, or `extern`, and when a theorem in
`SkillsVerify/` is missing from the axiom audit list in `SkillsVerify/Audit.lean`.

`--axioms` additionally compiles `SkillsVerify/Audit.lean` with `lake env lean` and fails
unless every audited theorem depends only on Lean's standard axioms.

Usage:
    python3 scripts/check-lean-hygiene.py [--stats]
    python3 scripts/check-lean-hygiene.py --axioms      # needs a prior `lake build`
    python3 scripts/check-lean-hygiene.py --self-test
"""

from __future__ import annotations

import argparse
import pathlib
import re
import subprocess
import sys

REPO = pathlib.Path(__file__).resolve().parents[1]
LEAN_DIR = REPO / "verify" / "lean"
ALLOWED_AXIOMS = {"propext", "Classical.choice", "Quot.sound"}
FORBIDDEN = [
    (re.compile(r"\bsorry\b"), "sorry"),
    (re.compile(r"\badmit\b"), "admit"),
    (re.compile(r"^\s*(?:private\s+|protected\s+)?axiom\s"), "axiom declaration"),
    (re.compile(r"\bnative_decide\b"), "native_decide"),
    (re.compile(r"\bunsafe\b"), "unsafe"),
    (re.compile(r"\bimplemented_by\b"), "implemented_by"),
    (re.compile(r"@\[\s*extern\b"), "extern"),
]
THEOREM_RE = re.compile(r"^\s*(?:private\s+|protected\s+)?(?:theorem|lemma)\s+([A-Za-z_][\w'.]*)")


def strip_comments(src: str) -> str:
    """Blanks nested `/- -/` block comments, `--` line comments, and string literals."""
    out: list[str] = []
    depth = 0
    i = 0
    in_string = False
    while i < len(src):
        ch = src[i]
        nxt = src[i + 1] if i + 1 < len(src) else ""
        if in_string:
            if ch == "\\":
                out.append("  ")
                i += 2
                continue
            if ch == '"':
                in_string = False
            out.append("\n" if ch == "\n" else " ")
            i += 1
        elif depth == 0 and ch == '"':
            in_string = True
            out.append(" ")
            i += 1
        elif ch == "/" and nxt == "-":
            depth += 1
            out.append("  ")
            i += 2
        elif depth > 0 and ch == "-" and nxt == "/":
            depth -= 1
            out.append("  ")
            i += 2
        elif depth > 0:
            out.append("\n" if ch == "\n" else " ")
            i += 1
        elif ch == "-" and nxt == "-":
            while i < len(src) and src[i] != "\n":
                out.append(" ")
                i += 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def scan_source(rel: str, src: str) -> tuple[list[str], list[str]]:
    """Returns (violations, theorem names) for one Lean source file."""
    violations: list[str] = []
    theorems: list[str] = []
    for lineno, line in enumerate(strip_comments(src).split("\n"), start=1):
        for pattern, label in FORBIDDEN:
            if pattern.search(line):
                violations.append(f"{rel}:{lineno}: forbidden `{label}`")
        match = THEOREM_RE.match(line)
        if match:
            theorems.append(match.group(1))
    return violations, theorems


def audited_names(audit_src: str) -> list[str]:
    return re.findall(r"^#print axioms\s+([\w'.]+)", strip_comments(audit_src), flags=re.M)


def check_static() -> tuple[list[str], dict[str, int]]:
    errors: list[str] = []
    files = sorted(p for p in LEAN_DIR.rglob("*.lean") if ".lake" not in p.parts)
    if not files:
        return [f"no Lean sources under {LEAN_DIR.relative_to(REPO)}"], {}
    verify_theorems: list[str] = []
    total_theorems = 0
    for path in files:
        rel = str(path.relative_to(REPO))
        violations, theorems = scan_source(rel, path.read_text(encoding="utf-8"))
        errors += violations
        total_theorems += len(theorems)
        if "SkillsVerify" in path.parts:
            verify_theorems += theorems
    audit_path = LEAN_DIR / "SkillsVerify" / "Audit.lean"
    audited = audited_names(audit_path.read_text(encoding="utf-8")) if audit_path.is_file() else []
    if not audited:
        errors.append("SkillsVerify/Audit.lean has no `#print axioms` audit entries")
    for name in verify_theorems:
        if name not in audited:
            errors.append(f"theorem `{name}` is missing from the SkillsVerify/Audit.lean axiom audit")
    for name in audited:
        if name not in verify_theorems:
            errors.append(f"SkillsVerify/Audit.lean audits `{name}`, which is not a theorem in SkillsVerify/")
    if len(set(audited)) != len(audited):
        errors.append("SkillsVerify/Audit.lean lists a theorem more than once")
    examples = sum(
        len(re.findall(r"^\s*example\b", strip_comments(p.read_text(encoding="utf-8")), flags=re.M)) for p in files
    )
    modules = [p for p in files if p.name != "Audit.lean"]
    stats = {"files": len(files), "modules": len(modules), "theorems": total_theorems,
             "examples": examples, "audited": len(audited)}
    return errors, stats


def check_axioms(expected: int) -> list[str]:
    try:
        res = subprocess.run(
            ["lake", "env", "lean", "SkillsVerify/Audit.lean"],
            cwd=LEAN_DIR, capture_output=True, text=True, timeout=900, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return [f"could not run `lake env lean SkillsVerify/Audit.lean`: {exc}"]
    output = res.stdout + res.stderr
    if res.returncode != 0:
        return [f"axiom audit failed to compile (exit {res.returncode}): {output[-400:]}"]
    return parse_axiom_report(output, expected)


def parse_axiom_report(output: str, expected: int) -> list[str]:
    errors: list[str] = []
    joined = re.sub(r"\s+", " ", output)
    entries = re.findall(r"'([\w'.]+)' (does not depend on any axioms|depends on axioms: \[([^\]]*)\])", joined)
    if len(entries) != expected:
        errors.append(f"axiom audit reported {len(entries)} theorems, expected {expected}")
    for name, _, axioms in entries:
        used = {a.strip() for a in axioms.split(",") if a.strip()}
        extra = used - ALLOWED_AXIOMS
        if extra:
            errors.append(f"{name} depends on non-standard axioms: {sorted(extra)}")
    return errors


def self_test() -> int:
    failures: list[str] = []

    def expect(label: str, cond: bool) -> None:
        if not cond:
            failures.append(label)

    clean = "theorem ok : True := by\n  trivial -- sorry in a comment\n/- admit axiom native_decide -/\n"
    expect("clean source", scan_source("x", clean) == ([], ["ok"]))
    for bad, label in [
        ("theorem t : False := by sorry", "sorry"),
        ("theorem t : False := by\n  admit", "admit"),
        ("axiom cheat : False", "axiom declaration"),
        ("example : 1 = 1 := by native_decide", "native_decide"),
        ("unsafe def f := 1", "unsafe"),
        ('@[implemented_by g] def f := 1', "implemented_by"),
        ('@[extern "c_f"] def f : Nat := 1', "extern"),
    ]:
        violations, _ = scan_source("x", bad)
        expect(f"detects {label}", any(label in v for v in violations))
    expect("string literal is not code", scan_source("x", 'def s := "sorry axiom"')[0] == [])
    expect("nested block comment", scan_source("x", "/- a /- sorry -/ sorry -/\ntheorem t : True := trivial")[0] == [])
    good = "info: 'A.b' depends on axioms: [propext,\n Quot.sound]\ninfo: 'A.c' does not depend on any axioms\n"
    expect("standard axioms accepted", parse_axiom_report(good, 2) == [])
    expect("count mismatch rejected", parse_axiom_report(good, 3) != [])
    bad_report = "info: 'A.b' depends on axioms: [propext, sorryAx]\n"
    expect("sorryAx rejected", any("sorryAx" in e for e in parse_axiom_report(bad_report, 1)))
    custom = "info: 'A.b' depends on axioms: [A.cheat]\n"
    expect("custom axiom rejected", any("A.cheat" in e for e in parse_axiom_report(custom, 1)))
    expect("audit list parsed", audited_names("#print axioms foo\n-- #print axioms bar\n#print axioms baz'") == ["foo", "baz'"])
    if failures:
        print("Lean hygiene self-test FAILED: " + "; ".join(failures))
        return 1
    print("OK (--self-test): 15 Lean hygiene cases")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--stats", action="store_true", help="print module, theorem, and example counts")
    ap.add_argument("--axioms", action="store_true", help="also compile the axiom audit with lake")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()
    if args.self_test:
        return self_test()
    errors, stats = check_static()
    if not errors and args.axioms:
        errors += check_axioms(stats["audited"])
    if errors:
        print("Lean hygiene FAILED:")
        for err in errors:
            print(f"  - {err}")
        return 1
    suffix = " and depend only on propext/Classical.choice/Quot.sound" if args.axioms else ""
    print(
        f"OK: {stats['files']} Lean files ({stats['modules']} modules), {stats['theorems']} theorems, "
        f"{stats['examples']} non-vacuity examples, 0 sorry/admit/axiom/native_decide; "
        f"{stats['audited']} theorems are axiom-audited{suffix}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
