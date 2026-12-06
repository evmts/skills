import SkillsSpec.Slug
import SkillsSpec.Budget
import SkillsSpec.Path
import SkillsSpec.Probe

/-!
# `skills-lean-ref`: streaming differential-fuzz oracle

Reads one query per line from stdin and prints one answer per line. Every token is a decimal
natural number; the first token selects the operation:

* `1 u…`            → `isSlug` of the code units (`0`/`1`)
* `2 u…`            → `countLines`
* `3 u…`            → `utf8Len`
* `4 l b ml mb`     → `withinBudget` (`0`/`1`)
* `5 nr nb r… b… l…` → `escapesRoot` followed by the resolved segments
                      (segment ids: `0` = `..`, `1` = `.`, `2` = empty, `≥ 3` = names)
* `6 head get`      → `probeVerdict` (`get = 0` means no GET was sent)
-/
open SkillsSpec

def splitTokens (cs : List Char) : List (List Char) :=
  let (cur, acc) := cs.foldr
    (fun c (p : List Char × List (List Char)) => if c = ' ' then ([], p.1 :: p.2) else (c :: p.1, p.2))
    ([], [])
  (cur :: acc).filter (fun t => !t.isEmpty)

def parseNat (cs : List Char) : Nat :=
  cs.foldl (fun n c => n * 10 + (c.toNat - 48)) 0

def bit (b : Bool) : String := if b then "1" else "0"

def answer (nums : List Nat) : String :=
  match nums with
  | 1 :: units => bit (isSlug units)
  | 2 :: units => toString (countLines units)
  | 3 :: units => toString (utf8Len units)
  | [4, l, b, ml, mb] => bit (withinBudget l b ml mb)
  | 5 :: nr :: nb :: rest =>
    let root := rest.take nr
    let base := (rest.drop nr).take nb
    let link := rest.drop (nr + nb)
    let target := resolveSegs 0 (fun s => s == 1 || s == 2) base link
    String.intercalate " " (bit (escapesRoot 0 root target) :: target.map toString)
  | [6, head, get] => bit (probeVerdict head (if get = 0 then none else some get))
  | _ => "error"

partial def loop (stdin : IO.FS.Stream) (stdout : IO.FS.Stream) : IO Unit := do
  let line ← stdin.getLine
  if line.isEmpty then
    return
  let chars := line.toList.filter (fun c => c != '\n' && c != '\r')
  stdout.putStrLn (answer ((splitTokens chars).map parseNat))
  loop stdin stdout

def main : IO Unit := do
  let stdout ← IO.getStdout
  loop (← IO.getStdin) stdout
  stdout.flush
