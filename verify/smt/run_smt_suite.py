#!/usr/bin/env python3
"""Fail-closed SMT-LIB2 proof suite for the `evmts/skills` validator kernels.

Every `verify/smt/proofs/*.smt2` file models one decision kernel of
`scripts/validate-skills.mjs` and carries a machine-read header:

    ; theorem: <name>                       (must equal the file stem)
    ; pins: <file>::<decl>, <file>::<decl>  (production declarations the model encodes)
    ; anchor: <file>::<decl> ~ <source line> (a line the pinned declaration must contain)
    ; expect: sat unsat unsat ...           (one verdict per (check-sat), in order)

By convention the first `(check-sat)` is a non-vacuity query (expected `sat`) and the
remaining ones are negated goals (expected `unsat`).

`verify/smt/model_pins.json` stores a SHA-256 prefix of the exact source span of every pinned
declaration. The suite fails closed when:

  * a pinned declaration changed (hash drift), disappeared, or has no pin;
  * a pin exists that no proof references (stale pin);
  * an anchor line is no longer inside its pinned declaration;
  * a proof has a malformed header, no pins, or no non-vacuity query;
  * the solver is missing, times out, errors, answers `unknown`, or disagrees with `expect`;
  * the pin file is missing (only `--update-pins` creates it).

After a source change, re-review the affected `.smt2` model, then run `--update-pins`.

Usage:
    python3 verify/smt/run_smt_suite.py              # pins + anchors + all proofs (z3)
    python3 verify/smt/run_smt_suite.py --check      # pins + anchors + header lint only (no solver)
    python3 verify/smt/run_smt_suite.py --update-pins
    python3 verify/smt/run_smt_suite.py --self-test  # mutation tests: drift must be rejected
"""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

REPO = pathlib.Path(__file__).resolve().parents[2]
SMT_REL = pathlib.Path("verify/smt")
VERDICTS = {"sat", "unsat", "unknown"}

DECL_RE = r"^(?:export\s+)?(?:async\s+)?(?:function\s+{name}\s*\(|const\s+{name}\s*=)"


def extract_decl(source: str, name: str) -> str | None:
    """Returns the source span of a top-level JS declaration, or None when it is absent.

    The span runs from the declaration line through the first later line that is exactly
    `}`, `};`, or `});` in column 0; a declaration whose first line ends with `;` is a one-line span.
    """
    lines = source.split("\n")
    pattern = re.compile(DECL_RE.format(name=re.escape(name)))
    starts = [i for i, line in enumerate(lines) if pattern.match(line)]
    if len(starts) != 1:
        return None
    start = starts[0]
    if lines[start].rstrip().endswith(";"):
        return lines[start].rstrip()
    for end in range(start + 1, len(lines)):
        if lines[end].rstrip() in ("}", "};", "});"):
            return "\n".join(line.rstrip() for line in lines[start : end + 1])
    return None


def span_hash(span: str) -> str:
    return hashlib.sha256(span.encode("utf-8")).hexdigest()[:16]


class Proof:
    def __init__(self, path: pathlib.Path):
        self.path = path
        self.name = path.stem
        self.text = path.read_text(encoding="utf-8")
        self.theorem: str | None = None
        self.pins: list[str] = []
        self.anchors: list[tuple[str, str]] = []
        self.expect: list[str] = []
        self.errors: list[str] = []
        for line in self.text.split("\n"):
            if not line.startswith(";"):
                continue
            body = line[1:].strip()
            if body.startswith("theorem:"):
                self.theorem = body[len("theorem:") :].strip()
            elif body.startswith("pins:"):
                self.pins += [p.strip() for p in body[len("pins:") :].split(",") if p.strip()]
            elif body.startswith("anchor:"):
                key, sep, needle = body[len("anchor:") :].partition(" ~ ")
                if not sep or not needle.strip():
                    self.errors.append(f"malformed anchor line: {line!r}")
                else:
                    self.anchors.append((key.strip(), needle.strip()))
            elif body.startswith("expect:"):
                self.expect += body[len("expect:") :].split()
        self._lint()

    def _lint(self) -> None:
        if self.theorem != self.name:
            self.errors.append(f"'; theorem:' header ({self.theorem!r}) must equal the file stem")
        if not self.pins:
            self.errors.append("no '; pins:' header: every proof must pin production source")
        if len(set(self.pins)) != len(self.pins):
            self.errors.append("duplicate entries in '; pins:' header")
        for pin in self.pins:
            if "::" not in pin:
                self.errors.append(f"malformed pin {pin!r} (expected <file>::<declaration>)")
        for key, _ in self.anchors:
            if key not in self.pins:
                self.errors.append(f"anchor references {key!r}, which is not in the '; pins:' header")
        for pin in self.pins:
            if not any(key == pin for key, _ in self.anchors):
                self.errors.append(f"pin {pin!r} has no '; anchor:' line tying the model to its source")
        code = "\n".join(l for l in self.text.split("\n") if not l.lstrip().startswith(";"))
        checks = len(re.findall(r"\(check-sat\)", code))
        if not self.expect or any(v not in ("sat", "unsat") for v in self.expect):
            self.errors.append("'; expect:' header must list sat/unsat verdicts")
        elif checks != len(self.expect):
            self.errors.append(f"{checks} (check-sat) commands but {len(self.expect)} expected verdicts")
        elif self.expect[0] != "sat":
            self.errors.append("first query must be a non-vacuity check expected to be sat")
        elif "unsat" not in self.expect:
            self.errors.append("proof has no unsat goal")
        if re.search(r"\(\s*(get-model|set-option\s+:timeout|exit)\b", code):
            self.errors.append("proofs must not contain get-model, exit, or timeout overrides")


def load_proofs(repo: pathlib.Path) -> list[Proof]:
    return [Proof(p) for p in sorted((repo / SMT_REL / "proofs").glob("*.smt2"))]


def compute_pins(repo: pathlib.Path, proofs: list[Proof]) -> tuple[dict[str, str], dict[str, str], list[str]]:
    """Returns (hashes, spans, errors) for every pin referenced by a proof."""
    hashes: dict[str, str] = {}
    spans: dict[str, str] = {}
    errors: list[str] = []
    for proof in proofs:
        for pin in proof.pins:
            if pin in hashes or "::" not in pin:
                continue
            rel, name = pin.split("::", 1)
            path = repo / rel
            if not path.is_file():
                errors.append(f"{pin}: source file {rel} does not exist")
                continue
            span = extract_decl(path.read_text(encoding="utf-8"), name)
            if span is None:
                errors.append(f"{pin}: declaration not found exactly once in {rel}")
                continue
            hashes[pin] = span_hash(span)
            spans[pin] = span
    return hashes, spans, errors


def check_static(repo: pathlib.Path, update: bool) -> tuple[list[str], list[Proof], dict[str, str]]:
    """Header lint, pin drift, and anchor checks. Returns (errors, proofs, current hashes)."""
    proofs = load_proofs(repo)
    errors: list[str] = []
    if not proofs:
        errors.append(f"no proofs found under {SMT_REL / 'proofs'}")
    for proof in proofs:
        errors += [f"{proof.path.name}: {e}" for e in proof.errors]
    hashes, spans, pin_errors = compute_pins(repo, proofs)
    errors += pin_errors

    for proof in proofs:
        for key, needle in proof.anchors:
            if key in spans and needle not in spans[key]:
                errors.append(f"{proof.path.name}: anchor not found in {key}: {needle!r}")

    pins_file = repo / SMT_REL / "model_pins.json"
    if update:
        if errors:
            return errors, proofs, hashes
        pins_file.write_text(json.dumps(dict(sorted(hashes.items())), indent=2) + "\n", encoding="utf-8")
        return errors, proofs, hashes
    if not pins_file.is_file():
        errors.append(f"{SMT_REL / 'model_pins.json'} is missing; review the SMT models and run --update-pins")
        return errors, proofs, hashes
    try:
        stored = json.loads(pins_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"{SMT_REL / 'model_pins.json'} is not valid JSON: {exc}")
        return errors, proofs, hashes
    if not isinstance(stored, dict):
        errors.append(f"{SMT_REL / 'model_pins.json'} must be a JSON object")
        return errors, proofs, hashes
    for key, digest in sorted(hashes.items()):
        if key not in stored:
            errors.append(f"{key}: no pin; review the model and run --update-pins")
        elif stored[key] != digest:
            errors.append(
                f"{key}: source drift (pinned {stored[key]}, now {digest}); "
                "re-review the SMT model against the new source, then run --update-pins"
            )
    for key in sorted(stored):
        if key not in hashes:
            errors.append(f"{key}: stale pin (no proof references it); run --update-pins")
    return errors, proofs, hashes


def run_proof(proof: Proof, solver: str, timeout: int) -> tuple[bool, str]:
    try:
        res = subprocess.run(
            [solver, f"-T:{timeout}", str(proof.path)],
            capture_output=True,
            text=True,
            timeout=timeout + 10,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, "solver timed out"
    out = [line.strip() for line in res.stdout.split("\n") if line.strip()]
    if res.returncode != 0 or res.stderr.strip() or any(line not in VERDICTS for line in out):
        detail = (res.stderr.strip() or " | ".join(out))[:300]
        return False, f"solver error (exit {res.returncode}): {detail}"
    if out != proof.expect:
        return False, f"expected [{' '.join(proof.expect)}] but solver answered [{' '.join(out)}]"
    return True, " ".join(out)


def run_suite(repo: pathlib.Path, args: argparse.Namespace) -> int:
    errors, proofs, hashes = check_static(repo, args.update_pins)
    if errors:
        print("SMT suite FAILED (static checks):")
        for err in errors:
            print(f"  - {err}")
        return 1
    if args.update_pins:
        print(f"updated {SMT_REL / 'model_pins.json'}: {len(hashes)} source pins")
        return 0
    anchors = sum(len(p.anchors) for p in proofs)
    if args.check:
        print(f"OK (--check): {len(proofs)} proofs, {len(hashes)} source pins, {anchors} anchors, 0 drift")
        return 0

    solver = shutil.which(args.solver)
    if solver is None:
        print(f"SMT suite FAILED: solver {args.solver!r} not found on PATH (fail closed)")
        return 1
    selected = [p for p in proofs if re.search(args.only, p.name)]
    if not selected:
        print(f"SMT suite FAILED: --only {args.only!r} matches no proof (fail closed)")
        return 1
    failed = 0
    queries = 0
    goals = 0
    for proof in selected:
        ok, detail = run_proof(proof, solver, args.timeout)
        queries += len(proof.expect)
        goals += proof.expect.count("unsat")
        print(f"  {'PASS' if ok else 'FAIL'}  {proof.name}: {detail}")
        failed += 0 if ok else 1
    version = subprocess.run([solver, "--version"], capture_output=True, text=True, check=False).stdout.strip()
    if failed:
        print(f"SMT suite FAILED: {failed}/{len(selected)} proofs failed ({version})")
        return 1
    print(
        f"OK: {len(selected)} proofs ({goals} unsat goals, {queries - goals} non-vacuity queries), "
        f"{len(hashes)} source pins, {anchors} anchors, 0 drift ({version})"
    )
    return 0


def self_test(args: argparse.Namespace) -> int:
    """Mutation tests on a temporary copy of the repository: every drift must be rejected."""
    failures: list[str] = []
    cases = 0

    def fresh() -> pathlib.Path:
        tmp = pathlib.Path(tempfile.mkdtemp(prefix="skills-smt-selftest-"))
        (tmp / "scripts").mkdir()
        shutil.copy(REPO / "scripts/validate-skills.mjs", tmp / "scripts/validate-skills.mjs")
        shutil.copytree(REPO / SMT_REL, tmp / SMT_REL, ignore=shutil.ignore_patterns("__pycache__"))
        return tmp

    def expect_static(label: str, mutate, needle: str) -> None:
        nonlocal cases
        cases += 1
        tmp = fresh()
        try:
            mutate(tmp)
            errors, _, _ = check_static(tmp, update=False)
            if not any(needle in e for e in errors):
                failures.append(f"{label}: expected an error containing {needle!r}, got {errors}")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def edit(rel: str, old: str, new: str):
        def apply(tmp: pathlib.Path) -> None:
            path = tmp / rel
            text = path.read_text(encoding="utf-8")
            if old not in text:
                raise AssertionError(f"self-test fixture drift: {old!r} not in {rel}")
            path.write_text(text.replace(old, new, 1), encoding="utf-8")
        return apply

    src = "scripts/validate-skills.mjs"
    baseline_errors, proofs, hashes = check_static(REPO, update=False)
    cases += 1
    if baseline_errors:
        failures.append(f"baseline must be clean, got {baseline_errors}")

    expect_static("budget constant drift", edit(src, "maxLines: 500,", "maxLines: 600,"), "source drift")
    expect_static("budget constant anchor", edit(src, "maxLines: 500,", "maxLines: 600,"), "anchor not found")
    expect_static("slug regex drift", edit(src, "/^[a-z0-9][a-z0-9-]*$/", "/^[a-z0-9][a-z0-9-_]*$/"), "source drift")
    expect_static("probe status drift", edit(src, "status === 405 || status === 403", "status === 405 || status === 401"), "source drift")
    expect_static("budget gate weakened", edit(src, "lineCount <= maxLines && byteCount <= maxBytes", "lineCount <= maxLines || byteCount <= maxBytes"), "source drift")
    expect_static("escape check weakened", edit(src, 'relFromRoot === ".." || ', ""), "source drift")
    expect_static("whitespace-only body edit", edit(src, "  return lineCount <= maxLines", "    return lineCount <= maxLines"), "source drift")
    expect_static("declaration removed", edit(src, "export function countLines(", "export function countLinesRenamed("), "declaration not found")
    expect_static("pin file deleted", lambda t: (t / SMT_REL / "model_pins.json").unlink(), "is missing")
    expect_static("pin file corrupted", lambda t: (t / SMT_REL / "model_pins.json").write_text("{", encoding="utf-8"), "not valid JSON")

    def drop_pin(tmp: pathlib.Path) -> None:
        path = tmp / SMT_REL / "model_pins.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data.pop(sorted(data)[0])
        path.write_text(json.dumps(data), encoding="utf-8")

    def add_stale(tmp: pathlib.Path) -> None:
        path = tmp / SMT_REL / "model_pins.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["scripts/validate-skills.mjs::removedFunction"] = "0" * 16
        path.write_text(json.dumps(data), encoding="utf-8")

    expect_static("pin removed", drop_pin, "no pin")
    expect_static("stale pin", add_stale, "stale pin")
    proof_rel = str(SMT_REL / "proofs/skill_budget_gate_exact.smt2")
    expect_static("expect header shortened", edit(proof_rel, "; expect: sat unsat unsat unsat", "; expect: sat unsat unsat"), "expected verdicts")
    expect_static("vacuity query dropped", edit(proof_rel, "; expect: sat unsat unsat unsat", "; expect: unsat unsat unsat unsat"), "non-vacuity")
    expect_static("pins header removed", edit(proof_rel, "; pins: ", "; unpinned: "), "no '; pins:' header")
    expect_static("theorem renamed", edit(proof_rel, "; theorem: skill_budget_gate_exact", "; theorem: other"), "must equal the file stem")

    solver = shutil.which(args.solver)
    if solver is None:
        failures.append(f"solver {args.solver!r} not found: solver mutation tests cannot run (fail closed)")
    else:
        def expect_solver(label: str, rel: str, old: str, new: str, needle: str) -> None:
            nonlocal cases
            cases += 1
            tmp = fresh()
            try:
                edit(rel, old, new)(tmp)
                proof = Proof(tmp / rel)
                ok, detail = run_proof(proof, solver, args.timeout)
                if ok or needle not in detail:
                    failures.append(f"{label}: expected failure containing {needle!r}, got ok={ok} {detail!r}")
            finally:
                shutil.rmtree(tmp, ignore_errors=True)

        expect_solver("false theorem (boundary off by one)", proof_rel, "(>= l 501)", "(>= l 502)", "expected [")
        expect_solver("weakened model no longer proves goal", str(SMT_REL / "proofs/url_probe_fail_closed.smt2"),
                      "(ite (fallback h) (and got (live g)) (live h))", "(ite (fallback h) true (live h))", "expected [")
        expect_solver("contradictory hypotheses fail non-vacuity", str(SMT_REL / "proofs/line_count_newline_model.smt2"),
                      "(assert (and (>= len 0) (>= nl 0) (<= nl len)))", "(assert (and (>= len 0) (>= nl 0) (<= nl len) (< len 0)))", "expected [")
        expect_solver("syntax error", proof_rel, "(define-fun MAX_LINES () Int 500)", "(define-fun MAX_LINES () Int 500", "solver error")

    if failures:
        print("SMT self-test FAILED:")
        for failure in failures:
            print(f"  - {failure}")
        return 1
    print(f"OK (--self-test): {cases} mutation cases; every source, pin, header, and proof mutation was rejected")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--solver", default="z3", help="SMT solver binary (default: z3)")
    ap.add_argument("--only", default="", help="regex; run only matching proofs")
    ap.add_argument("--timeout", type=int, default=60, help="per-proof solver timeout in seconds")
    ap.add_argument("--check", action="store_true", help="pins, anchors, and header lint only (no solver)")
    ap.add_argument("--update-pins", action="store_true", help="rewrite model_pins.json after a human re-review")
    ap.add_argument("--self-test", action="store_true", help="run mutation tests that must all be rejected")
    args = ap.parse_args()
    if args.self_test:
        return self_test(args)
    return run_suite(REPO, args)


if __name__ == "__main__":
    sys.exit(main())
