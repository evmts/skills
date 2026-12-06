; theorem: slug_charset_path_safety
; pins: scripts/validate-skills.mjs::SLUG_RE, scripts/validate-skills.mjs::isSkillSlug
; anchor: scripts/validate-skills.mjs::SLUG_RE ~ export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
; anchor: scripts/validate-skills.mjs::isSkillSlug ~ return typeof name === "string" && SLUG_RE.test(name);
; expect: sat unsat unsat unsat unsat
;
; Character classes of SLUG_RE over UTF-16 code units. An accepted skill name is used as a
; directory name and compared case-insensitively for duplicates.
(set-logic QF_BV)
(declare-const c (_ BitVec 16))
(define-fun head ((x (_ BitVec 16))) Bool
  (or (and (bvuge x #x0061) (bvule x #x007A)) (and (bvuge x #x0030) (bvule x #x0039))))
(define-fun tail ((x (_ BitVec 16))) Bool (or (head x) (= x #x002D)))
(define-fun asciiLower ((x (_ BitVec 16))) (_ BitVec 16)
  (ite (and (bvuge x #x0041) (bvule x #x005A)) (bvadd x #x0020) x))

; Non-vacuity: letters, digits, and the dash are all accepted somewhere.
(push)
(declare-const d (_ BitVec 16))
(assert (and (head c) (tail d) (not (head d))))
(check-sat)
(pop)

; No slug character is a path separator, dot, NUL, percent, colon, tilde, underscore, or whitespace.
(push)
(assert (tail c))
(assert (or (= c #x002F) (= c #x005C) (= c #x002E) (= c #x0000) (= c #x0025) (= c #x003A)
            (= c #x007E) (= c #x005F) (= c #x0020) (= c #x0009) (= c #x000A) (= c #x000D)
            (= c #x2028) (= c #x2029)))
(check-sat)
(pop)

; Every slug character is 7-bit ASCII (no homoglyphs, no Unicode case folding surprises).
(push)
(assert (tail c))
(assert (not (bvult c #x0080)))
(check-sat)
(pop)

; Lowercasing is the identity on slug characters: exact-match duplicate detection is case-insensitive.
(push)
(assert (tail c))
(assert (not (= (asciiLower c) c)))
(check-sat)
(pop)

; The first character is never a dash, so a skill name cannot be mistaken for a CLI flag.
(push)
(assert (head c))
(assert (= c #x002D))
(check-sat)
(pop)
