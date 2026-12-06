import SkillsVerify.Slug
import SkillsVerify.Budget
import SkillsVerify.Path
import SkillsVerify.Probe

/-!
# Axiom audit

`scripts/check-lean-hygiene.py --axioms` compiles this file and fails unless every theorem
in `SkillsVerify/` is listed here and depends only on Lean's standard axioms
(`propext`, `Classical.choice`, `Quot.sound`).
-/
open SkillsVerify

#print axioms slugTail_ascii
#print axioms slugTail_not_special
#print axioms slugTail_not_upper
#print axioms slugHead_not_dash
#print axioms slugHead_tail
#print axioms slugTail_lower_fixed
#print axioms isSlug_nonempty
#print axioms isSlug_all_tail
#print axioms isSlug_head_not_dash
#print axioms isSlug_no_path_chars
#print axioms isSlug_ascii
#print axioms map_lower_of_all_tail
#print axioms isSlug_lower_fixed
#print axioms maxSkillBytes_eq
#print axioms countLinesGo_bounds
#print axioms countLines_bounds
#print axioms countLinesGo_le_length
#print axioms countLines_le_length
#print axioms unitCost_bounds
#print axioms utf8Go_bounds
#print axioms length_le_utf8Len
#print axioms utf8Len_le
#print axioms countLines_le_utf8Len
#print axioms withinBudget_mono
#print axioms withinBudget_iff
#print axioms budget_bounds_length
#print axioms small_file_within_budget
#print axioms default_budget_bounds
#print axioms mem_of_mem_tail'
#print axioms step_noUp
#print axioms foldl_step_noUp
#print axioms resolveSegs_noUp
#print axioms isPrefixB_iff
#print axioms escapesRoot_iff
#print axioms resolved_link_containment
#print axioms legacy_check_false_positive
#print axioms fallback_not_live
#print axioms probeVerdict_sound
#print axioms probeVerdict_final_2xx
#print axioms fallback_without_get_rejected
#print axioms non_2xx_head_rejected
