# State
Phase: 2 — Gate 0 (Worker)       Updated: 2026-11-29
Branch: claude/pensive-williams-51e2d7 (holds the analysis commits 50eab61, c2fad4e + origin/main merged). Push target: the same name on origin.
PR: none
Worker: https://elicks21-ib.oreothehyena.workers.dev (second deploy 2026-11-29, version 9bb4db01: the reviewed live fix)                    Owner checks pending: none yet (the port's plan comes first)

## Next step
Q8 answered: "Try a Vercel Function". The preview test passed (TESTING, Q8 test): from Vercel, Inkbunny keeps the session. Next: plan the port of the API and website routes to Next route handlers (PLAN §3 rewrite: rate limits need a new home, since Vercel has no Rate Limiting binding; the sealed session, origin checks and result rules carry over), then the review rounds and the owner's deploy yes, as for the Worker. Pictures stay on the Worker. Delete `/dev/ib-probe` with the port.

## Checklist
- [x] Phase 1: read PLAN, code, e6-sync, CF docs; re-grep P6 (ENGINEERING.md); OBLIGATIONS.md. Gate met 2026-11-29: no new questions.
- [ ] Gate 0: [x] Worker written + 60 tests (0e1ac0c); [x] round 1 (20 findings, REVIEWS.md); [x] round 2 (9 findings, 1 material, fixed; 78 tests); [x] dev page; [x] round 3 (12 findings, 2 material status bugs, fixed; 91 tests); [x] round 4 (8 findings, 2 material, fixed; 99 tests) — closed by the owner (Q7); [x] owner `wrangler login` + `JAR_KEY` secret; [x] first deploy (Q7 closed, owner yes); [x] live checks G1–G17 run: G4, G7–G9 (screen), G12–G15, G17 pass; G1–G3 flaky (empty 200s), G6 full file 302 → fix written; fix round 1 (9 findings, 1 material, fixed; 112 tests); [x] fix round 2 (9 findings, 1 material, fixed; 124 tests); [x] fix round 3 (10 findings, 4 material, 8 fixed, 2 accepted; 136 tests); [x] fix round 4 (clean; minors deferred); [x] second deploy (9bb4db01, owner yes); [x] live checks found Inkbunny ends sessions used through the Worker (Q8); [x] Q8: Vercel Function, preview test passed; [ ] port the API and website routes to Vercel; live guest checks (P2, P4, P5); owner sign-in + fav/unfav on dev page; P7 field settled
- [ ] Phase 3: ENGINEERING.md + UX.md reviewed; owner OK on UX artifact
- [ ] S1 Guest (obligations: P1, P4, P5, P6, P12)
- [ ] S2 Signed in (P3, P7, decisions 3–5)
- [ ] S3 Bridge (P9 linking, P10, P11)
- [ ] S4 Both (P8, P9 dropping)
- [ ] Phase 5: manual pass
- [ ] Phase 6: draft PR, local URL handed over

## Blocked on
Nothing. (Done 2026-11-29: `wrangler login`; `JAR_KEY` secret; first deploy 2669b52f; second deploy 9bb4db01; Q8 answered, Vercel preview test passed.)

## Notes for a fresh session
- Worker: `pnpm -C worker install --ignore-workspace` (the root pnpm-workspace.yaml would claim it), then
  `pnpm -C worker typecheck && pnpm -C worker test`. `npx wrangler deploy --dry-run --outdir <tmp>` builds
  without an account.
- Work branch is `claude/pensive-williams-51e2d7` (worktree `pensive-williams-51e2d7`), per the session
  that started this run; the analysis branch stays as it was.
- main moved: #61 took first load from 200.0 to 190.7 KB, so PLAN §6's "199.5, 0.5 KB headroom" is stale
  (see DECISIONS 2026-11-29 budget entry).
