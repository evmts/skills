import SkillsSpec.Probe

/-!
# URL probe verdict is fail-closed

A URL is reported live only when the final response that was actually inspected has a 2xx
status. A `403`/`405` HEAD is never live on its own, and no non-2xx status is ever accepted.
-/
namespace SkillsVerify
open SkillsSpec

theorem fallback_not_live {s : Nat} (h : needsGetFallback s = true) : isLiveStatus s = false := by
  simp [needsGetFallback] at h
  cases h with
  | inl e => subst e; decide
  | inr e => subst e; decide

/-- Soundness: an accepted probe ends on a live status. -/
theorem probeVerdict_sound {head : Nat} {get : Option Nat} (h : probeVerdict head get = true) :
    (needsGetFallback head = false ∧ isLiveStatus head = true) ∨
      (needsGetFallback head = true ∧ ∃ g, get = some g ∧ isLiveStatus g = true) := by
  unfold probeVerdict at h
  by_cases hf : needsGetFallback head = true
  · rw [ite_eq_left hf] at h
    cases get with
    | none => exact absurd h (by decide)
    | some g => exact Or.inr ⟨hf, g, rfl, h⟩
  · rw [ite_eq_right hf] at h
    exact Or.inl ⟨by simpa using hf, h⟩

/-- The final inspected status of an accepted probe is in `200..299`. -/
theorem probeVerdict_final_2xx {head : Nat} {get : Option Nat} (h : probeVerdict head get = true) :
    ∃ s, (s = head ∨ get = some s) ∧ 200 ≤ s ∧ s ≤ 299 := by
  cases probeVerdict_sound h with
  | inl hh =>
    have hl := hh.2
    simp [isLiveStatus] at hl
    exact ⟨head, Or.inl rfl, hl.1, hl.2⟩
  | inr hh =>
    obtain ⟨_, g, hg, hl⟩ := hh
    simp [isLiveStatus] at hl
    exact ⟨g, Or.inr hg, hl.1, hl.2⟩

/-- A fallback status without a GET response is rejected. -/
theorem fallback_without_get_rejected {head : Nat} (h : needsGetFallback head = true) :
    probeVerdict head none = false := by
  unfold probeVerdict
  rw [ite_eq_left h]

/-- Any HEAD status outside `200..299` that is not a fallback status is rejected, whatever the GET says. -/
theorem non_2xx_head_rejected {head : Nat} (get : Option Nat)
    (hf : needsGetFallback head = false) (hr : head < 200 ∨ 299 < head) :
    probeVerdict head get = false := by
  unfold probeVerdict
  rw [ite_eq_right (by simp [hf])]
  simp [isLiveStatus]
  omega

/-! ## Non-vacuity -/

example : probeVerdict 200 none = true := by decide
example : probeVerdict 404 (some 200) = false := by decide
example : probeVerdict 403 none = false := by decide
example : probeVerdict 405 (some 204) = true := by decide
example : probeVerdict 403 (some 404) = false := by decide
example : probeVerdict 500 none = false := by decide

end SkillsVerify
