; theorem: skill_budget_gate_exact
; pins: scripts/validate-skills.mjs::DEFAULT_SKILL_BUDGET, scripts/validate-skills.mjs::isWithinSkillBudget
; anchor: scripts/validate-skills.mjs::DEFAULT_SKILL_BUDGET ~ maxLines: 500,
; anchor: scripts/validate-skills.mjs::DEFAULT_SKILL_BUDGET ~ maxBytes: 24 * 1024,
; anchor: scripts/validate-skills.mjs::isWithinSkillBudget ~ return lineCount <= maxLines && byteCount <= maxBytes;
; expect: sat unsat unsat unsat
;
; The SKILL.md budget gate accepts exactly the (lines, bytes) pairs with lines <= 500 and
; bytes <= 24576, it is downward closed, and 24 * 1024 does not wrap in 32-bit arithmetic.
(set-logic ALL)
(define-fun MAX_LINES () Int 500)
(define-fun MAX_BYTES () Int (* 24 1024))
(define-fun within ((l Int) (b Int)) Bool (and (<= l MAX_LINES) (<= b MAX_BYTES)))
(declare-const l Int)
(declare-const b Int)
(declare-const l2 Int)
(declare-const b2 Int)
(assert (and (>= l 0) (>= b 0) (>= l2 0) (>= b2 0)))

; Non-vacuity: the gate both accepts and rejects.
(push)
(assert (within l b))
(assert (not (within l2 b2)))
(check-sat)
(pop)

; Downward closed: a smaller file is never rejected when a larger one is accepted.
(push)
(assert (within l b))
(assert (and (<= l2 l) (<= b2 b)))
(assert (not (within l2 b2)))
(check-sat)
(pop)

; Exact boundary: rejected iff lines >= 501 or bytes >= 24577.
(push)
(assert (not (= (within l b) (not (or (>= l 501) (>= b 24577))))))
(check-sat)
(pop)

; 24 * 1024 = 24576 without wrapping in 32-bit two's complement.
(push)
(assert (not (and (= (bvmul (_ bv24 32) (_ bv1024 32)) (_ bv24576 32))
                  (bvumul_noovfl (_ bv24 32) (_ bv1024 32))
                  (= MAX_BYTES 24576))))
(check-sat)
(pop)
