import SkillsSpec.Slug

/-!
# Slug soundness

A name accepted by `isSlug` is ASCII-only, cannot contain a path separator, a dot, a NUL, a
percent sign, or whitespace, cannot start with `-`, and is a fixed point of lowercasing. So a
validated skill name is safe to use as a directory name and exact-match duplicate detection
is already case-insensitive.
-/
namespace SkillsVerify
open SkillsSpec

theorem slugTail_ascii {c : Nat} (h : isSlugTail c = true) : c < 128 := by
  simp [isSlugTail, isSlugHead] at h
  omega

theorem slugTail_not_special {c : Nat} (h : isSlugTail c = true) :
    c ≠ 47 ∧ c ≠ 92 ∧ c ≠ 46 ∧ c ≠ 0 ∧ c ≠ 37 ∧ c ≠ 32 ∧ c ≠ 10 ∧ c ≠ 13 ∧ c ≠ 9 ∧ c ≠ 95 := by
  simp [isSlugTail, isSlugHead] at h
  omega

theorem slugTail_not_upper {c : Nat} (h : isSlugTail c = true) : ¬ (65 ≤ c ∧ c ≤ 90) := by
  simp [isSlugTail, isSlugHead] at h
  omega

theorem slugHead_not_dash {c : Nat} (h : isSlugHead c = true) : c ≠ 45 := by
  simp [isSlugHead] at h
  omega

theorem slugHead_tail {c : Nat} (h : isSlugHead c = true) : isSlugTail c = true := by
  simp [isSlugTail, h]

theorem slugTail_lower_fixed {c : Nat} (h : isSlugTail c = true) : asciiLower c = c := by
  have hu := slugTail_not_upper h
  unfold asciiLower
  exact ite_eq_right hu

theorem isSlug_nonempty {s : List Nat} (h : isSlug s = true) : s ≠ [] := by
  cases s with
  | nil => simp [isSlug] at h
  | cons a rest => simp

theorem isSlug_all_tail {s : List Nat} (h : isSlug s = true) : ∀ c ∈ s, isSlugTail c = true := by
  cases s with
  | nil => simp [isSlug] at h
  | cons a rest =>
    simp only [isSlug, Bool.and_eq_true, List.all_eq_true] at h
    intro c hc
    cases List.mem_cons.mp hc with
    | inl e => rw [e]; exact slugHead_tail h.1
    | inr m => exact h.2 c m

theorem isSlug_head_not_dash {c : Nat} {rest : List Nat} (h : isSlug (c :: rest) = true) : c ≠ 45 := by
  simp only [isSlug, Bool.and_eq_true] at h
  exact slugHead_not_dash h.1

/-- No accepted slug contains `/`, `\`, `.`, or NUL: it cannot traverse or terminate a path. -/
theorem isSlug_no_path_chars {s : List Nat} (h : isSlug s = true) :
    47 ∉ s ∧ 92 ∉ s ∧ 46 ∉ s ∧ 0 ∉ s := by
  have hall := isSlug_all_tail h
  refine ⟨?_, ?_, ?_, ?_⟩ <;> intro hm <;> exact absurd (hall _ hm) (by decide)

theorem isSlug_ascii {s : List Nat} (h : isSlug s = true) : ∀ c ∈ s, c < 128 :=
  fun c hc => slugTail_ascii (isSlug_all_tail h c hc)

theorem map_lower_of_all_tail (s : List Nat) (h : ∀ c ∈ s, isSlugTail c = true) :
    s.map asciiLower = s := by
  induction s with
  | nil => rfl
  | cons a rest ih =>
    have ha : asciiLower a = a := slugTail_lower_fixed (h a (by simp))
    have hr : rest.map asciiLower = rest := ih (fun c hc => h c (List.mem_cons_of_mem _ hc))
    simp only [List.map_cons, ha, hr]

/-- Lowercasing an accepted slug is the identity, so `fm.name.toLowerCase()` equals `fm.name`. -/
theorem isSlug_lower_fixed {s : List Nat} (h : isSlug s = true) : s.map asciiLower = s :=
  map_lower_of_all_tail s (isSlug_all_tail h)

/-! ## Non-vacuity: concrete accepted and rejected names -/

/-- `voltaire-effect` is accepted. -/
example : isSlug [118, 111, 108, 116, 97, 105, 114, 101, 45, 101, 102, 102, 101, 99, 116] = true := by decide
/-- `-a` (leading dash) is rejected. -/
example : isSlug [45, 97] = false := by decide
/-- `Bad` (uppercase) is rejected. -/
example : isSlug [66, 97, 100] = false := by decide
/-- `a/b` (path separator) is rejected. -/
example : isSlug [97, 47, 98] = false := by decide
/-- `a\n` (trailing newline, which a Python-style `$` would accept) is rejected. -/
example : isSlug [97, 10] = false := by decide
/-- The empty name is rejected. -/
example : isSlug [] = false := by decide

end SkillsVerify
