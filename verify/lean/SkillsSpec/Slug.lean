/-!
# Skill slug specification

Model of `SLUG_RE = /^[a-z0-9][a-z0-9-]*$/` and `isSkillSlug` in
`scripts/validate-skills.mjs`, over UTF-16 code units (`Nat`).
-/
namespace SkillsSpec

/-- `[a-z0-9]`. -/
def isSlugHead (c : Nat) : Bool :=
  (decide (97 ≤ c) && decide (c ≤ 122)) || (decide (48 ≤ c) && decide (c ≤ 57))

/-- `[a-z0-9-]`. -/
def isSlugTail (c : Nat) : Bool :=
  isSlugHead c || decide (c = 45)

/-- `^[a-z0-9][a-z0-9-]*$` (JavaScript `$` without the `m` flag: end of input only). -/
def isSlug : List Nat → Bool
  | [] => false
  | c :: rest => isSlugHead c && rest.all isSlugTail

/-- ASCII lowercasing of one code unit. -/
def asciiLower (c : Nat) : Nat :=
  if 65 ≤ c ∧ c ≤ 90 then c + 32 else c

end SkillsSpec
