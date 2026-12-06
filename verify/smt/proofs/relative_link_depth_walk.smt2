; theorem: relative_link_depth_walk
; pins: scripts/validate-skills.mjs::resolveRelativeLink
; anchor: scripts/validate-skills.mjs::resolveRelativeLink ~ const localTarget = resolve(fileDir, cleanTarget);
; anchor: scripts/validate-skills.mjs::resolveRelativeLink ~ const relFromRoot = relative(repoRoot, localTarget);
; anchor: scripts/validate-skills.mjs::resolveRelativeLink ~ const escapes = relFromRoot === ".." || relFromRoot.startsWith(`..${sep}`) || isAbsolute(relFromRoot);
; expect: sat unsat unsat unsat
;
; Bounded (6-segment) depth walk of path.resolve for a file directory f levels below the
; repository root. kind: 0 = "..", 1 = name, 2 = "." or empty. d_i is the depth relative to the
; root after i segments; a negative depth means the walk is outside the root. The unbounded
; statement over arbitrary segment lists is the Lean theorem resolved_link_containment.
(set-logic ALL)
(declare-const f Int)
(declare-const k1 Int) (declare-const k2 Int) (declare-const k3 Int)
(declare-const k4 Int) (declare-const k5 Int) (declare-const k6 Int)
(define-fun kind ((k Int)) Bool (and (>= k 0) (<= k 2)))
(define-fun delta ((k Int)) Int (ite (= k 0) (- 1) (ite (= k 1) 1 0)))
(define-fun up ((k Int)) Int (ite (= k 0) 1 0))
(define-fun d1 () Int (+ f (delta k1)))
(define-fun d2 () Int (+ d1 (delta k2)))
(define-fun d3 () Int (+ d2 (delta k3)))
(define-fun d4 () Int (+ d3 (delta k4)))
(define-fun d5 () Int (+ d4 (delta k5)))
(define-fun d6 () Int (+ d5 (delta k6)))
(define-fun ups () Int (+ (up k1) (up k2) (up k3) (up k4) (up k5) (up k6)))
(assert (>= f 0))
(assert (and (kind k1) (kind k2) (kind k3) (kind k4) (kind k5) (kind k6)))

; Non-vacuity: some link leaves the root and some link stays inside.
(push)
(declare-const g Int)
(assert (< d6 0))
(assert (and (>= g 0) (>= (+ g (delta k1)) 0)))
(check-sat)
(pop)

; No false positive: a link with at most f ".." segments never leaves the root at any step.
(push)
(assert (<= ups f))
(assert (not (and (>= d1 0) (>= d2 0) (>= d3 0) (>= d4 0) (>= d5 0) (>= d6 0))))
(check-sat)
(pop)

; No false negative: a link made only of ".." and no-op segments with more than f ".." ends outside.
(push)
(assert (and (not (= k1 1)) (not (= k2 1)) (not (= k3 1)) (not (= k4 1)) (not (= k5 1)) (not (= k6 1))))
(assert (> ups f))
(assert (not (< d6 0)))
(check-sat)
(pop)

; The final depth is f + names - ups: no segment order can hide a net escape.
(push)
(assert (not (= d6 (- (+ f (- 6 ups (ite (= k1 2) 1 0) (ite (= k2 2) 1 0) (ite (= k3 2) 1 0)
                              (ite (= k4 2) 1 0) (ite (= k5 2) 1 0) (ite (= k6 2) 1 0))) ups))))
(check-sat)
(pop)
