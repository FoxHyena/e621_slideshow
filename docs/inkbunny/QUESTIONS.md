# Questions

## Q1–Q4 — answered 2026-11-29 (the Phase 1 batch, asked early)

| id | Question | Answer |
|---|---|---|
| Q1 | First sign-in with 1,911 unread: what counts as New? | **Last 7 days are New**; older sits below the caught-up divider. |
| Q2 | The Worker's address | **`workers.dev` for now.** The owner prefers a subdomain of their own domain later (a follow-up: move or forward to a new domain; needs the domain's DNS on Cloudflare). Keep the Worker origin in one env var so the switch is config only. |
| Q3 | Where Inkbunny sign-in lives | **Its own row in Settings** (not under e621 in Account). |
| Q4 | Allowed origins | **Production, localhost 3630/3640, Vercel previews of this project, and the LAN.** The phone opens the Mac's server, so the LAN origin is the Mac's (192.168.1.21 on 2026-11-29). It can change with DHCP, so allow any private IPv4 origin on port 3640 (`LAN_ORIGIN_RE`, e.g. `^http://(192\.168|10|172\.(1[6-9]|2\d|3[01]))\.[\d.]+:3640$`). Check it with `ipconfig getifaddr en0` at Phase 6. |

## Open

- **Q7 (blocking Gate 0's review gate): close the Worker review after round 4?** GOAL §4 allows four
  rounds. Round 4 found two material problems, both now fixed with tests (REVIEWS round 4):
  1. `NEXT_PUBLIC_IB_WORKER` could carry `;`, `,`, `'` or `*` into the CSP (owner-set at build time,
     so a typo, not an attack); now only a plain DNS name passes.
  2. Round 3's username skeleton also called `guest_` or `G.u.e.s.t` the guest, letting such a member
     skip the per-name limit; now only the exact guest does.
  Options: (a) **accept the fixes and close the gate** (recommended: both fixes are small, each has
  tests, and the other two round-4 reviewers found nothing material); (b) run a fifth round on just the
  round-4 diff first. Either way the deploy itself still needs your separate yes.

- Q5 (follow-up, not blocking): move the Worker to a subdomain of the owner's domain. It would also allow
  a Cloudflare WAF rate rule in front of the Worker, which `workers.dev` can't have (REVIEWS round 1 #18).
- Q6 (proposal, not blocking, outside this goal): drop `'unsafe-inline'` from the app's `script-src`
  (a nonce or hash CSP). The Inkbunny sid joins e621's key in browser storage; sealing protects the
  website session, not the sid. Recommendation: a later, separate change; it touches Next's bootstrap
  (DECISIONS slice 8 chose `'unsafe-inline'` to keep pages static).
