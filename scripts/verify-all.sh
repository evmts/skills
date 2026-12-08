#!/usr/bin/env bash
set -uo pipefail
# Runs every quality gate of evmts/skills in one pass and exits non-zero if any gate fails.
# Requires node >= 22, python3, z3, and Lean 4.35.0 (`lake`) on PATH.
#
# Usage: bash scripts/verify-all.sh [--quick]
#   --quick  smaller fuzz campaigns and the benchmark smoke run only
cd "$(dirname "$0")/.."
quick=0; [ "${1:-}" = "--quick" ] && quick=1
if [ $quick -eq 1 ]; then diff_iters=5000; fuzz_iters=20000; else diff_iters=50000; fuzz_iters=200000; fi
copy_tree() { local tmp; tmp=$(mktemp -d); tar --exclude=./.git --exclude=./.jj --exclude=.lake --exclude=node_modules -cf - . | tar -xf - -C "$tmp"; echo "$tmp"; }
fail=0
step() { echo; echo "##### GATE: $1"; shift; if "$@"; then echo "##### PASS"; else echo "##### FAIL"; fail=1; fi; }
export PYTHONDONTWRITEBYTECODE=1
echo "toolchain: node $(node --version), $(python3 --version), $(z3 --version), $(lean --version | cut -c1-21)"
step tests node --test scripts/validate-skills.test.mjs test/validate-skills.test.mjs test/adversarial-fuzz.test.mjs test/skill-exports.test.mjs
step skill-exports node scripts/check-skill-exports.mjs
step structural node scripts/validate-skills.mjs
step safety-selftest python3 scripts/check-safety-audit.py --self-test
step safety-audit python3 scripts/check-safety-audit.py --stats
step lean-hygiene-selftest python3 scripts/check-lean-hygiene.py --self-test
step lean-hygiene python3 scripts/check-lean-hygiene.py --stats
step smt-check python3 verify/smt/run_smt_suite.py --check
step smt-suite python3 verify/smt/run_smt_suite.py
step smt-selftest python3 verify/smt/run_smt_suite.py --self-test
lake_build() { (cd verify/lean && lake build > /tmp/lake.log 2>&1); local rc=$?; tail -3 /tmp/lake.log; echo "lake exit=$rc warnings=$(grep -c '^warning' /tmp/lake.log) errors=$(grep -c '^error' /tmp/lake.log)"; [ $rc -eq 0 ] && ! grep -q '^warning\|^error' /tmp/lake.log; }
step lean-build lake_build
step lean-axioms python3 scripts/check-lean-hygiene.py --axioms
step lean-differential node verify/fuzz/lean-differential.mjs --iterations "$diff_iters" --json
step fuzz-campaign node test/fuzz/campaign.mjs --iterations "$fuzz_iters" --json
# Mutation gates run on a throwaway copy of the tree: a drifted source must be rejected.
pin_mutation() { local tmp; tmp=$(copy_tree); sed -i.bak 's/maxLines: 500,/maxLines: 501,/' "$tmp/scripts/validate-skills.mjs"; python3 "$tmp/verify/smt/run_smt_suite.py" --check; local rc=$?; rm -rf "$tmp"; [ $rc -ne 0 ]; }
step smt-pin-mutation-rejected pin_mutation
audit_mutation() { local tmp; tmp=$(copy_tree); printf '\nexport function extra(p) { return readFileSync(p, "utf8"); }\n' >> "$tmp/scripts/validate-skills.mjs"; python3 "$tmp/scripts/check-safety-audit.py"; local rc=$?; rm -rf "$tmp"; [ $rc -ne 0 ]; }
step safety-audit-mutation-rejected audit_mutation
step bench-smoke node bench/validate-bench.mjs --smoke
if [ $quick -eq 0 ]; then step bench-full node bench/validate-bench.mjs; fi
uphill_metrics() { rm -f /tmp/m.txt; for s in verification safety skills documentation; do UPHILL_METRICS=/tmp/m.txt node .agents/uphill/metrics/quality.mjs $s || return 1; done; grep -v ' pass$' /tmp/m.txt; echo "metric lines=$(wc -l < /tmp/m.txt) fail=$(grep -c ' fail' /tmp/m.txt)"; ! grep -q ' fail' /tmp/m.txt; }
step uphill-metrics uphill_metrics
echo; echo "##### GATE: live-urls (network dependent, reported separately)"; node scripts/validate-skills.mjs --check-urls && echo "##### PASS" || echo "##### LIVE-URL-FAIL"
echo; if [ $fail -eq 0 ]; then echo "ALL GATES GREEN"; else echo "SOME GATES FAILED"; fi
exit $fail
