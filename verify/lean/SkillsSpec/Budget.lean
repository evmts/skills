/-!
# SKILL.md size budget specification

Models of `countLines`, `Buffer.byteLength(content, "utf8")`, `isWithinSkillBudget`, and
`DEFAULT_SKILL_BUDGET` in `scripts/validate-skills.mjs`. Content is a list of UTF-16 code units.
-/
namespace SkillsSpec

/-- `DEFAULT_SKILL_BUDGET.maxLines`. -/
def maxSkillLines : Nat := 500

/-- `DEFAULT_SKILL_BUDGET.maxBytes` (`24 * 1024`). -/
def maxSkillBytes : Nat := 24 * 1024

/-- Number of `\n` code units. -/
def countNewlines : List Nat → Nat
  | [] => 0
  | c :: rest => (if c = 10 then 1 else 0) + countNewlines rest

/-- `pending` is true when code units were seen since the last `\n`. -/
def countLinesGo (pending : Bool) : List Nat → Nat
  | [] => if pending then 1 else 0
  | c :: rest => if c = 10 then 1 + countLinesGo false rest else countLinesGo true rest

/-- One line per `\n`, plus one for a non-empty unterminated tail. -/
def countLines (s : List Nat) : Nat := countLinesGo false s

/-- UTF-8 bytes for a code unit that is not the low half of a surrogate pair. -/
def unitCost (c : Nat) : Nat :=
  if c < 128 then 1 else if c < 2048 then 2 else 3

def isHighSurrogate (c : Nat) : Bool := decide (55296 ≤ c) && decide (c ≤ 56319)

def isLowSurrogate (c : Nat) : Bool := decide (56320 ≤ c) && decide (c ≤ 57343)

/--
UTF-8 length of a UTF-16 string. A high surrogate costs 3 bytes when seen; a low surrogate
that completes the pair adds 1 more (4 bytes per pair). Lone surrogates encode as U+FFFD (3 bytes).
-/
def utf8Go (pendingHigh : Bool) : List Nat → Nat
  | [] => 0
  | c :: rest =>
    if pendingHigh && isLowSurrogate c then 1 + utf8Go false rest
    else unitCost c + utf8Go (isHighSurrogate c) rest

def utf8Len (s : List Nat) : Nat := utf8Go false s

/-- `isWithinSkillBudget`. -/
def withinBudget (lines bytes maxLines maxBytes : Nat) : Bool :=
  decide (lines ≤ maxLines) && decide (bytes ≤ maxBytes)

end SkillsSpec
