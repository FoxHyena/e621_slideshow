# State
Phase: 2 — Gate 0 (Worker)       Updated: 2026-11-30
Branch: claude/pensive-williams-51e2d7 (holds the analysis commits 50eab61, c2fad4e + origin/main merged). Push target: the same name on origin.
PR: none
Worker: https://elicks21-ib.oreothehyena.workers.dev (second deploy 2026-11-29, version 9bb4db01: the reviewed live fix)                    Owner checks pending: O1–O7 on the preview

## Next step
The port is written and reviewed (PLAN §3b): `src/server/ib/` behind one same-origin route,
`POST /ib/...` (`src/app/ib/[...path]`). Reviewed: rounds 1 and 2 fixed, round 3 clean (1d43cff; REVIEWS). After the rounds,
the owner's morning steps below. Nothing goes to production before Phase 6 without the owner's yes.

### Owner's morning steps (about 15 minutes)
1. **Q9** (QUESTIONS.md): pick where the rate limits live. Recommendation: a Vercel WAF rule for the
   sign-ins, with the in-memory limits kept. Needed before production only.
2. **Set `IB_JAR_KEY` on Vercel** (the website session's sealing key; without it the heart's sign-in
   answers `off`):
   1. In your own terminal: `openssl rand -base64 32` and copy the output. Don't paste it in chat.
   2. Vercel dashboard → project e621_slideshow → Settings → Environment Variables → Add:
      name `IB_JAR_KEY`, value the copied text, environments **Preview** and **Production**, type Secret.
   3. Tell the agent; it pushes, and that push builds a preview with the key (a key reaches only
      deployments built after it's added).
3. **The sign-in and heart test from Vercel** (TESTING "Gate 0 — owner", O1–O7): open that preview's
   URL + `/dev/ib-check` (signed in to Vercel; the page exists on previews and in dev, never
   production). Sign in, heart and un-heart a submission you pick, sign out. Tell the agent when it's
   done; it reads only the page's result text.
Done 2026-11-30: the guest checks on the preview (TESTING "Preview guest run"): all pass.

Later, at launch (Phase 6, not now): production stays off until `IB_ON=1` is set on Vercel for
Production; that's the owner's switch along with the merge, and only after Q9 is answered and done.
The Origin check holds on previews (the guest run got through); on a LAN address it is still unchecked.

## Checklist
- [x] Phase 1: read PLAN, code, e6-sync, CF docs; re-grep P6 (ENGINEERING.md); OBLIGATIONS.md. Gate met 2026-11-29: no new questions.
- [ ] Gate 0: [x] Worker written + 60 tests (0e1ac0c); [x] round 1 (20 findings, REVIEWS.md); [x] round 2 (9 findings, 1 material, fixed; 78 tests); [x] dev page; [x] round 3 (12 findings, 2 material status bugs, fixed; 91 tests); [x] round 4 (8 findings, 2 material, fixed; 99 tests) — closed by the owner (Q7); [x] owner `wrangler login` + `JAR_KEY` secret; [x] first deploy (Q7 closed, owner yes); [x] live checks G1–G17 run: G4, G7–G9 (screen), G12–G15, G17 pass; G1–G3 flaky (empty 200s), G6 full file 302 → fix written; fix round 1 (9 findings, 1 material, fixed; 112 tests); [x] fix round 2 (9 findings, 1 material, fixed; 124 tests); [x] fix round 3 (10 findings, 4 material, 8 fixed, 2 accepted; 136 tests); [x] fix round 4 (clean; minors deferred); [x] second deploy (9bb4db01, owner yes); [x] live checks found Inkbunny ends sessions used through the Worker (Q8); [x] Q8: Vercel Function, preview test passed; [x] port written (src/server/ib, /ib routes; 122 tests); [x] port review round 1 (security none; 12 minors, fixed; d182925); [x] port review round 2 (3 material, fixed); [x] port review round 3 (clean; minors deferred); [x] preview guest checks (G1–G5 pass from Vercel; Origin check holds on previews; 4129bee); [x] owner sign-in on the preview: O1 pass, O6 pass (P7: `unread_datetime`), O2 `off` (no key yet); [ ] owner: Q9, IB_JAR_KEY on Vercel, production yes; live guest checks (P2, P4, P5); owner sign-in + fav/unfav on dev page; P7 field settled
- [ ] Phase 3: ENGINEERING.md + UX.md reviewed; owner OK on UX artifact
- [ ] S1 Guest (obligations: P1, P4, P5, P6, P12)
- [ ] S2 Signed in (P3, P7, decisions 3–5)
- [ ] S3 Bridge (P9 linking, P10, P11)
- [ ] S4 Both (P8, P9 dropping)
- [ ] Phase 5: manual pass
- [ ] Phase 6: draft PR, local URL handed over

## Blocked on
The owner's morning steps above (Q9, `IB_JAR_KEY` on Vercel, the O1–O7 test). Done earlier:
`wrangler login`; `JAR_KEY` secret; Worker deploys 2669b52f and 9bb4db01; Q8 answered.

## Notes for a fresh session
- Worker: `pnpm -C worker install --ignore-workspace` (the root pnpm-workspace.yaml would claim it), then
  `pnpm -C worker typecheck && pnpm -C worker test`. `npx wrangler deploy --dry-run --outdir <tmp>` builds
  without an account.
- Work branch is `claude/pensive-williams-51e2d7` (worktree `pensive-williams-51e2d7`), per the session
  that started this run; the analysis branch stays as it was.
- main moved: #61 took first load from 200.0 to 190.7 KB, so PLAN §6's "199.5, 0.5 KB headroom" is stale
  (see DECISIONS 2026-11-29 budget entry).
