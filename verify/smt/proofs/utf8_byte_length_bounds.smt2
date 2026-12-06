; theorem: utf8_byte_length_bounds
; pins: scripts/validate-skills.mjs::utf8ByteLength
; anchor: scripts/validate-skills.mjs::utf8ByteLength ~ return Buffer.byteLength(content, "utf8");
; expect: sat unsat unsat unsat unsat
;
; One step of the UTF-8 length automaton over a UTF-16 code unit c with a "previous unit was a
; high surrogate" flag (the Lean model utf8Go). Differentially tested against Buffer.byteLength.
(set-logic QF_BV)
(declare-const c (_ BitVec 16))
(declare-const pending Bool)
(define-fun isHigh ((x (_ BitVec 16))) Bool (and (bvuge x #xD800) (bvule x #xDBFF)))
(define-fun isLow ((x (_ BitVec 16))) Bool (and (bvuge x #xDC00) (bvule x #xDFFF)))
(define-fun unitCost ((x (_ BitVec 16))) (_ BitVec 8)
  (ite (bvult x #x0080) #x01 (ite (bvult x #x0800) #x02 #x03)))
(define-fun stepCost ((x (_ BitVec 16)) (p Bool)) (_ BitVec 8)
  (ite (and p (isLow x)) #x01 (unitCost x)))

; Non-vacuity: all three unit costs and the pair-completion step are reachable.
(push)
(declare-const c1 (_ BitVec 16))
(declare-const c2 (_ BitVec 16))
(declare-const c3 (_ BitVec 16))
(assert (and (= (unitCost c1) #x01) (= (unitCost c2) #x02) (= (unitCost c3) #x03)))
(assert (and pending (isLow c)))
(check-sat)
(pop)

; Every code unit contributes between 1 and 3 bytes: length <= bytes <= 3 * length.
(push)
(assert (not (and (bvuge (stepCost c pending) #x01) (bvule (stepCost c pending) #x03))))
(check-sat)
(pop)

; Every surrogate half costs 3 bytes on first sight, so a pair costs 3 + 1 = 4 bytes
; and a lone surrogate costs 3 (U+FFFD).
(push)
(assert (or (isHigh c) (isLow c)))
(assert (not (= (unitCost c) #x03)))
(check-sat)
(pop)

; ASCII costs exactly one byte, pending flag or not.
(push)
(assert (bvult c #x0080))
(assert (not (= (stepCost c pending) #x01)))
(check-sat)
(pop)

; High and low surrogate ranges are disjoint, so a unit never both opens and closes a pair.
(push)
(assert (and (isHigh c) (isLow c)))
(check-sat)
(pop)
