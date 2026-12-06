import SkillsSpec.Path

/-!
# Relative-link containment soundness and completeness

For a base directory without `..` segments, the escape check on a resolved link is exact:
`escapesRoot = false` if and only if the resolved target is `root ++ rest` for some `rest`.
The pre-fix string-prefix check is strictly weaker: it rejects in-root targets such as `..notes`.
-/
namespace SkillsVerify
open SkillsSpec

variable {α : Type} [DecidableEq α]

omit [DecidableEq α] in
theorem mem_of_mem_tail' {a : α} : ∀ {l : List α}, a ∈ l.tail → a ∈ l
  | [], h => by simp at h
  | _ :: _, h => List.mem_cons_of_mem _ h

theorem step_noUp (up : α) (skip : α → Bool) (acc : List α) (seg : α)
    (h : ∀ s ∈ acc, s ≠ up) : ∀ s ∈ step up skip acc seg, s ≠ up := by
  unfold step
  by_cases hs : skip seg = true
  · rw [ite_eq_left hs]; exact h
  · rw [ite_eq_right hs]
    by_cases hu : seg = up
    · rw [ite_eq_left hu]; intro s hm; exact h s (mem_of_mem_tail' hm)
    · rw [ite_eq_right hu]
      intro s hm
      cases List.mem_cons.mp hm with
      | inl e => rw [e]; exact hu
      | inr m => exact h s m

theorem foldl_step_noUp (up : α) (skip : α → Bool) (link : List α) :
    ∀ acc : List α, (∀ s ∈ acc, s ≠ up) → ∀ s ∈ link.foldl (step up skip) acc, s ≠ up := by
  induction link with
  | nil => intro acc h; exact h
  | cons seg rest ih => intro acc h; exact ih (step up skip acc seg) (step_noUp up skip acc seg h)

/-- Resolution never leaves a `..` segment in its result. -/
theorem resolveSegs_noUp (up : α) (skip : α → Bool) (base link : List α)
    (hb : ∀ s ∈ base, s ≠ up) : ∀ s ∈ resolveSegs up skip base link, s ≠ up := by
  intro s hs
  unfold resolveSegs at hs
  rw [List.mem_reverse] at hs
  exact foldl_step_noUp up skip link base.reverse (fun x hx => hb x (List.mem_reverse.mp hx)) s hs

theorem isPrefixB_iff (r : List α) : ∀ t : List α, isPrefixB r t = true ↔ ∃ s, t = r ++ s := by
  induction r with
  | nil => intro t; simp [isPrefixB]
  | cons a as ih =>
    intro t
    cases t with
    | nil => simp [isPrefixB]
    | cons b bs =>
      by_cases hab : a = b
      · subst hab
        have e : isPrefixB (a :: as) (a :: bs) = isPrefixB as bs := by simp [isPrefixB]
        rw [e, ih bs]
        constructor
        · intro ⟨s, hs⟩; exact ⟨s, by subst hs; rfl⟩
        · intro ⟨s, hs⟩; exact ⟨s, by simpa using hs⟩
      · have e : isPrefixB (a :: as) (b :: bs) = false := by simp [isPrefixB, hab]
        rw [e]
        constructor
        · intro h; exact absurd h (by decide)
        · intro ⟨s, hs⟩
          simp at hs
          exact absurd hs.1.symm hab

/-- For a target without `..` segments, the escape check fires exactly when `root` is not a prefix. -/
theorem escapesRoot_iff (up : α) (root : List α) :
    ∀ target : List α, (∀ s ∈ target, s ≠ up) →
      (escapesRoot up root target = true ↔ isPrefixB root target = false) := by
  induction root with
  | nil =>
    intro target h
    cases target with
    | nil => simp [escapesRoot, relativeSegs, headIsUp, isPrefixB]
    | cons t ts =>
      have ht : t ≠ up := h t (by simp)
      simp [escapesRoot, relativeSegs, headIsUp, isPrefixB, ht]
  | cons r rs ih =>
    intro target h
    cases target with
    | nil => simp [escapesRoot, relativeSegs, headIsUp, isPrefixB, List.replicate_succ]
    | cons t ts =>
      by_cases hrt : r = t
      · subst hrt
        have e1 : escapesRoot up (r :: rs) (r :: ts) = escapesRoot up rs ts := by
          simp [escapesRoot, relativeSegs]
        have e2 : isPrefixB (r :: rs) (r :: ts) = isPrefixB rs ts := by simp [isPrefixB]
        rw [e1, e2]
        exact ih ts (fun s hs => h s (List.mem_cons_of_mem _ hs))
      · have e1 : escapesRoot up (r :: rs) (t :: ts) = true := by
          simp [escapesRoot, relativeSegs, headIsUp, hrt, List.replicate_succ]
        have e2 : isPrefixB (r :: rs) (t :: ts) = false := by simp [isPrefixB, hrt]
        rw [e1, e2]
        simp

/--
**Containment theorem.** A resolved link is accepted (`escapesRoot = false`) if and only if the
resolved target lies under the repository root.
-/
theorem resolved_link_containment (up : α) (skip : α → Bool) (root base link : List α)
    (hb : ∀ s ∈ base, s ≠ up) :
    escapesRoot up root (resolveSegs up skip base link) = false ↔
      ∃ rest, resolveSegs up skip base link = root ++ rest := by
  have h1 := escapesRoot_iff up root _ (resolveSegs_noUp up skip base link hb)
  rw [← isPrefixB_iff root (resolveSegs up skip base link)]
  cases he : escapesRoot up root (resolveSegs up skip base link) <;>
    cases hp : isPrefixB root (resolveSegs up skip base link) <;> simp_all

/--
**Pre-fix false positive.** Any segment `x ≠ ..` that merely looks like `..` (for example
`..notes.md`, which starts with the two characters `..`) was reported as an escape by the old
string-prefix check even though the target is inside the root. The fixed check accepts it.
-/
theorem legacy_check_false_positive (up r x : α) (looksUp : α → Bool)
    (hx : x ≠ up) (hl : looksUp x = true) :
    legacyEscapes up looksUp [r] [r, x] = true ∧ escapesRoot up [r] [r, x] = false ∧
      isPrefixB [r] [r, x] = true := by
  refine ⟨?_, ?_, ?_⟩
  · simp [legacyEscapes, relativeSegs, hl]
  · simp [escapesRoot, relativeSegs, headIsUp, hx]
  · simp [isPrefixB]

/-! ## Non-vacuity on concrete segment ids (`0` = `..`, `1` = `.`, `2` = empty, `≥ 3` = names) -/

def skipNoOps (s : Nat) : Bool := s == 1 || s == 2

/-- `/r/skill` + `../skill/x.md` resolves inside `/r`. -/
example : resolveSegs 0 skipNoOps [3, 4] [0, 4, 5] = [3, 4, 5] := by decide
example : escapesRoot 0 [3] (resolveSegs 0 skipNoOps [3, 4] [0, 4, 5]) = false := by decide
/-- `/r/skill` + `../../etc/passwd` escapes `/r`. -/
example : escapesRoot 0 [3] (resolveSegs 0 skipNoOps [3, 4] [0, 0, 6, 7]) = true := by decide
/-- `/r/skill` + `../../r/x` leaves and re-enters `/r`: the target is inside, so it is accepted. -/
example : escapesRoot 0 [3] (resolveSegs 0 skipNoOps [3, 4] [0, 0, 3, 5]) = false := by decide
/-- `..` at the filesystem root is clamped. -/
example : resolveSegs 0 skipNoOps [3] [0, 0, 0, 5] = [5] := by decide

end SkillsVerify
