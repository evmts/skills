/-!
# URL probe verdict specification

Model of `probeNeedsGetFallback`, `isLiveStatus`, and `urlProbeVerdict` in
`scripts/validate-skills.mjs`. `none` for the GET status means no GET request was sent.
-/
namespace SkillsSpec

def isLiveStatus (s : Nat) : Bool := decide (200 ≤ s) && decide (s ≤ 299)

def needsGetFallback (s : Nat) : Bool := decide (s = 405) || decide (s = 403)

def probeVerdict (head : Nat) (get : Option Nat) : Bool :=
  if needsGetFallback head then
    match get with
    | some g => isLiveStatus g
    | none => false
  else isLiveStatus head

end SkillsSpec
