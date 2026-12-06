import SkillsSpec.Budget

/-!
# Budget soundness

* `countLines` is within one of the newline count and never exceeds the code-unit length.
* The UTF-8 byte length is between 1× and 3× the UTF-16 code-unit length.
* Therefore a `SKILL.md` that passes the budget gate has at most `maxBytes` code units, and
  any content with `3 * length ≤ maxBytes` and `length ≤ maxLines` always passes.
-/
namespace SkillsVerify
open SkillsSpec

theorem maxSkillBytes_eq : maxSkillBytes = 24576 := by decide

theorem countLinesGo_bounds (s : List Nat) :
    ∀ p, countNewlines s ≤ countLinesGo p s ∧ countLinesGo p s ≤ countNewlines s + 1 := by
  induction s with
  | nil => intro p; cases p <;> simp [countLinesGo, countNewlines]
  | cons c rest ih =>
    intro p
    have h1 := ih false
    have h2 := ih true
    by_cases hc : c = 10
    · have e1 : countLinesGo p (c :: rest) = 1 + countLinesGo false rest := by
        simp only [countLinesGo]; exact ite_eq_left hc
      have e2 : countNewlines (c :: rest) = 1 + countNewlines rest := by
        simp only [countNewlines]; rw [ite_eq_left hc]
      omega
    · have e1 : countLinesGo p (c :: rest) = countLinesGo true rest := by
        simp only [countLinesGo]; exact ite_eq_right hc
      have e2 : countNewlines (c :: rest) = 0 + countNewlines rest := by
        simp only [countNewlines]; rw [ite_eq_right hc]
      omega

/-- The line count is the newline count, plus at most one for an unterminated last line. -/
theorem countLines_bounds (s : List Nat) :
    countNewlines s ≤ countLines s ∧ countLines s ≤ countNewlines s + 1 :=
  countLinesGo_bounds s false

theorem countLinesGo_le_length (s : List Nat) :
    ∀ p, countLinesGo p s ≤ s.length + (if p then 1 else 0) := by
  induction s with
  | nil => intro p; cases p <;> simp [countLinesGo]
  | cons c rest ih =>
    intro p
    have h1 : countLinesGo false rest ≤ rest.length := by simpa using ih false
    have h2 : countLinesGo true rest ≤ rest.length + 1 := by simpa using ih true
    by_cases hc : c = 10
    · have e1 : countLinesGo p (c :: rest) = 1 + countLinesGo false rest := by
        simp only [countLinesGo]; exact ite_eq_left hc
      rw [e1, List.length_cons]; omega
    · have e1 : countLinesGo p (c :: rest) = countLinesGo true rest := by
        simp only [countLinesGo]; exact ite_eq_right hc
      rw [e1, List.length_cons]; omega

theorem countLines_le_length (s : List Nat) : countLines s ≤ s.length := by
  simpa [countLines] using countLinesGo_le_length s false

theorem unitCost_bounds (c : Nat) : 1 ≤ unitCost c ∧ unitCost c ≤ 3 := by
  unfold unitCost
  by_cases h1 : c < 128
  · rw [ite_eq_left h1]; omega
  · rw [ite_eq_right h1]
    by_cases h2 : c < 2048
    · rw [ite_eq_left h2]; omega
    · rw [ite_eq_right h2]; omega

theorem utf8Go_bounds (s : List Nat) :
    ∀ b, s.length ≤ utf8Go b s ∧ utf8Go b s ≤ 3 * s.length := by
  induction s with
  | nil => intro b; simp [utf8Go]
  | cons c rest ih =>
    intro b
    have hc := unitCost_bounds c
    have h1 := ih false
    have h2 := ih (isHighSurrogate c)
    by_cases hp : (b && isLowSurrogate c) = true
    · have e : utf8Go b (c :: rest) = 1 + utf8Go false rest := by
        simp only [utf8Go]; exact ite_eq_left hp
      rw [e, List.length_cons]; omega
    · have e : utf8Go b (c :: rest) = unitCost c + utf8Go (isHighSurrogate c) rest := by
        simp only [utf8Go]; exact ite_eq_right hp
      rw [e, List.length_cons]; omega

/-- `content.length ≤ Buffer.byteLength(content)`. -/
theorem length_le_utf8Len (s : List Nat) : s.length ≤ utf8Len s := (utf8Go_bounds s false).1

/-- `Buffer.byteLength(content) ≤ 3 * content.length`. -/
theorem utf8Len_le (s : List Nat) : utf8Len s ≤ 3 * s.length := (utf8Go_bounds s false).2

theorem countLines_le_utf8Len (s : List Nat) : countLines s ≤ utf8Len s :=
  Nat.le_trans (countLines_le_length s) (length_le_utf8Len s)

/-- The gate is downward closed: shrinking a file never turns an accepted file into a rejected one. -/
theorem withinBudget_mono {l b l' b' ml mb : Nat} (hl : l' ≤ l) (hb : b' ≤ b)
    (h : withinBudget l b ml mb = true) : withinBudget l' b' ml mb = true := by
  simp [withinBudget] at h ⊢
  omega

theorem withinBudget_iff (l b ml mb : Nat) : withinBudget l b ml mb = true ↔ l ≤ ml ∧ b ≤ mb := by
  simp [withinBudget]

/-- An accepted file has at most `maxBytes` UTF-16 code units. -/
theorem budget_bounds_length {s : List Nat} {ml mb : Nat}
    (h : withinBudget (countLines s) (utf8Len s) ml mb = true) : s.length ≤ mb := by
  have h1 := length_le_utf8Len s
  simp [withinBudget] at h
  omega

/-- Small files always pass: no false rejection below a third of the byte budget. -/
theorem small_file_within_budget {s : List Nat} {ml mb : Nat}
    (hb : 3 * s.length ≤ mb) (hl : s.length ≤ ml) :
    withinBudget (countLines s) (utf8Len s) ml mb = true := by
  have h1 := countLines_le_length s
  have h2 := utf8Len_le s
  simp [withinBudget]
  omega

/-- Under the default budget every accepted `SKILL.md` has at most 24576 code units and 500 lines. -/
theorem default_budget_bounds {s : List Nat}
    (h : withinBudget (countLines s) (utf8Len s) maxSkillLines maxSkillBytes = true) :
    s.length ≤ 24576 ∧ countLines s ≤ 500 := by
  have h1 := length_le_utf8Len s
  have h2 := (withinBudget_iff _ _ _ _).mp h
  have e1 : maxSkillLines = 500 := rfl
  have e2 := maxSkillBytes_eq
  omega

/-! ## Non-vacuity and regression witnesses -/

/-- `"a\nb\n"` has 2 lines (the pre-fix `split`-based count returned 3). -/
example : countLines [97, 10, 98, 10] = 2 := by decide
example : countLines [97, 10, 98] = 2 := by decide
example : countLines [] = 0 := by decide
/-- `"é"` is 2 bytes, `"€"` is 3 bytes, a surrogate pair is 4 bytes, a lone surrogate is 3 bytes. -/
example : utf8Len [233] = 2 ∧ utf8Len [8364] = 3 ∧ utf8Len [55357, 56832] = 4 ∧ utf8Len [55357] = 3 := by decide
/-- Boundary: exactly 500 lines and 24576 bytes pass; one more of either fails. -/
example : withinBudget 500 24576 maxSkillLines maxSkillBytes = true := by decide
example : withinBudget 501 24576 maxSkillLines maxSkillBytes = false := by decide
example : withinBudget 500 24577 maxSkillLines maxSkillBytes = false := by decide

end SkillsVerify
