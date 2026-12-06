; theorem: line_count_newline_model
; pins: scripts/validate-skills.mjs::countLines, scripts/validate-skills.mjs::DEFAULT_SKILL_BUDGET
; anchor: scripts/validate-skills.mjs::DEFAULT_SKILL_BUDGET ~ maxLines: 500,
; anchor: scripts/validate-skills.mjs::countLines ~ if (content.length === 0) return 0;
; anchor: scripts/validate-skills.mjs::countLines ~ return content.charCodeAt(content.length - 1) === 10 ? newlines : newlines + 1;
; expect: sat sat unsat unsat unsat unsat
;
; len   = UTF-16 code units, nl = number of "\n", term = content ends with "\n",
; bytes = UTF-8 byte length (len <= bytes <= 3 * len, proved in Lean: utf8Go_bounds).
; lines  = countLines (fixed), legacy = content.split(/\r?\n/).length (pre-fix).
(set-logic ALL)
(declare-const len Int)
(declare-const nl Int)
(declare-const term Bool)
(declare-const bytes Int)
(define-fun lines () Int (ite (= len 0) 0 (ite term nl (+ nl 1))))
(define-fun legacy () Int (ite (= len 0) 0 (+ nl 1)))
; Structural facts about any string.
(assert (and (>= len 0) (>= nl 0) (<= nl len)))
(assert (=> term (and (>= len 1) (>= nl 1))))
(assert (=> (and (not term) (>= len 1)) (<= (+ nl 1) len)))
(assert (and (<= len bytes) (<= bytes (* 3 len))))

; Non-vacuity: the structural facts are consistent.
(push)
(assert (and (> len 0) term))
(check-sat)
(pop)

; Witness of the fixed off-by-one: a newline-terminated 500-line file was counted as 501.
(push)
(assert (and (= lines 500) (= legacy 501) term))
(check-sat)
(pop)

; lines <= code units <= bytes: the line budget can never exceed the byte count.
(push)
(assert (not (and (<= lines len) (<= lines bytes))))
(check-sat)
(pop)

; The fix only widens acceptance: every file the legacy count accepted is still accepted.
(push)
(assert (<= legacy 500))
(assert (not (<= lines 500)))
(check-sat)
(pop)

; The legacy count over-reports by exactly one, and only for newline-terminated content.
(push)
(assert (not (and (=> term (= legacy (+ lines 1))) (=> (not term) (= legacy lines)))))
(check-sat)
(pop)

; nl <= lines <= nl + 1 (matches Lean: countLines_bounds).
(push)
(assert (not (and (<= nl lines) (<= lines (+ nl 1)))))
(check-sat)
(pop)
