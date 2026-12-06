/-!
# Relative-link containment specification

Model of `resolveRelativeLink` in `scripts/validate-skills.mjs`, which composes Node's POSIX
`path.resolve` and `path.relative`. Paths are lists of segments over any type with decidable
equality; `up` is the `..` segment and `skip` recognizes the no-op segments (`.` and the empty
segment). The resolver keeps its stack reversed (top of stack = head).
-/
namespace SkillsSpec

variable {α : Type} [DecidableEq α]

/-- One step of `path.resolve`: skip no-ops, pop on `..` (clamped at the filesystem root), else push. -/
def step (up : α) (skip : α → Bool) (acc : List α) (seg : α) : List α :=
  if skip seg then acc else if seg = up then acc.tail else seg :: acc

/-- `path.resolve(base, link)` on segment lists. -/
def resolveSegs (up : α) (skip : α → Bool) (base link : List α) : List α :=
  (link.foldl (step up skip) base.reverse).reverse

/-- `path.relative(root, target)`: drop the common prefix, then one `..` per remaining root segment. -/
def relativeSegs (up : α) : List α → List α → List α
  | [], t => t
  | _ :: rs, [] => List.replicate (rs.length + 1) up
  | r :: rs, t :: ts =>
    if r = t then relativeSegs up rs ts else List.replicate (rs.length + 1) up ++ (t :: ts)

def headIsUp (up : α) : List α → Bool
  | [] => false
  | s :: _ => decide (s = up)

/-- The fixed escape check: the first segment of the relative path is exactly `..`. -/
def escapesRoot (up : α) (root target : List α) : Bool :=
  headIsUp up (relativeSegs up root target)

/-- `root` is a segment-wise prefix of `target`. -/
def isPrefixB : List α → List α → Bool
  | [], _ => true
  | _ :: _, [] => false
  | r :: rs, t :: ts => if r = t then isPrefixB rs ts else false

/-- The pre-fix check: the first relative segment merely *looks like* `..` (string prefix test). -/
def legacyEscapes (up : α) (looksUp : α → Bool) (root target : List α) : Bool :=
  match relativeSegs up root target with
  | [] => false
  | s :: _ => looksUp s

end SkillsSpec
