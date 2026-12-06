; theorem: url_probe_fail_closed
; pins: scripts/validate-skills.mjs::probeNeedsGetFallback, scripts/validate-skills.mjs::isLiveStatus, scripts/validate-skills.mjs::urlProbeVerdict
; anchor: scripts/validate-skills.mjs::probeNeedsGetFallback ~ return status === 405 || status === 403;
; anchor: scripts/validate-skills.mjs::isLiveStatus ~ return Number.isInteger(status) && status >= 200 && status <= 299;
; anchor: scripts/validate-skills.mjs::urlProbeVerdict ~ if (probeNeedsGetFallback(headStatus)) return getStatus !== null && isLiveStatus(getStatus);
; anchor: scripts/validate-skills.mjs::urlProbeVerdict ~ return isLiveStatus(headStatus);
; expect: sat unsat unsat unsat unsat
;
; head/get are integer HTTP statuses; gotGet is false when no GET request was sent (null).
(set-logic ALL)
(declare-const head Int)
(declare-const get Int)
(declare-const get2 Int)
(declare-const gotGet Bool)
(declare-const gotGet2 Bool)
(define-fun fallback ((s Int)) Bool (or (= s 405) (= s 403)))
(define-fun live ((s Int)) Bool (and (>= s 200) (<= s 299)))
(define-fun verdict ((h Int) (g Int) (got Bool)) Bool
  (ite (fallback h) (and got (live g)) (live h)))

; Non-vacuity: both the direct path and the GET-fallback path can accept, and both can reject.
(push)
(declare-const h2 Int)
(declare-const h3 Int)
(assert (and (verdict head get gotGet) (not (fallback head))))
(assert (and (verdict h2 get2 gotGet2) (fallback h2)))
(assert (not (verdict h3 get gotGet)))
(check-sat)
(pop)

; Soundness: an accepted probe's final inspected status is 2xx.
(push)
(assert (verdict head get gotGet))
(assert (not (live (ite (fallback head) get head))))
(check-sat)
(pop)

; A 403/405 HEAD is never accepted without a GET response.
(push)
(assert (fallback head))
(assert (not gotGet))
(assert (verdict head get gotGet))
(check-sat)
(pop)

; Redirect leftovers, client errors other than 403/405, and server errors are always rejected.
(push)
(assert (or (< head 200) (> head 299)))
(assert (not (fallback head)))
(assert (verdict head get gotGet))
(check-sat)
(pop)

; Non-interference: when no fallback is needed, the GET inputs cannot change the verdict.
(push)
(assert (not (fallback head)))
(assert (not (= (verdict head get gotGet) (verdict head get2 gotGet2))))
(check-sat)
(pop)
