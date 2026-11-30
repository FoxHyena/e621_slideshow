# Questions

## Q1–Q4 — answered 2026-11-29 (the Phase 1 batch, asked early)

| id | Question | Answer |
|---|---|---|
| Q1 | First sign-in with 1,911 unread: what counts as New? | **Last 7 days are New**; older sits below the caught-up divider. |
| Q2 | The Worker's address | **`workers.dev` for now.** The owner prefers a subdomain of their own domain later (a follow-up: move or forward to a new domain; needs the domain's DNS on Cloudflare). Keep the Worker origin in one env var so the switch is config only. |
| Q3 | Where Inkbunny sign-in lives | **Its own row in Settings** (not under e621 in Account). |
| Q4 | Allowed origins | **Production, localhost 3630/3640, Vercel previews of this project, and the LAN.** The phone opens the Mac's server, so the LAN origin is the Mac's (192.168.1.21 on 2026-11-29). It can change with DHCP, so allow any private IPv4 origin on port 3640 (`LAN_ORIGIN_RE`, e.g. `^http://(192\.168|10|172\.(1[6-9]|2\d|3[01]))\.[\d.]+:3640$`). Check it with `ipconfig getifaddr en0` at Phase 6. |

## Q7 — answered 2026-11-29

| id | Question | Answer |
|---|---|---|
| Q7 | Round 4 (the last GOAL allows) found two material problems, both fixed with tests: close the Worker review, or run a fifth round? | **Close it** (owner, in chat: "Yes to both", which also approved the first deploy). |

## Open

- **Q8 (blocking)**: Inkbunny ends any session used through the Cloudflare Worker (TESTING, second
  deploy). Guest browsing, Following and the heart all need a session, so the Worker can't carry the API
  or the website routes. Pictures need no session and work through it. Options:
  1. **(recommended)** Keep the Worker for pictures only; move the API and website routes to a Vercel
     Function in this app (Node runtime, the same code moved over; the app is already on Vercel). First a
     test from a preview deploy: one guest sign-in and three searches, paced. If Inkbunny ends those
     sessions too, stop and come back here. Cost: the app gains its first server route; Hobby limits are
     far above one user's use.
  2. Pause Inkbunny: leave the Worker deployed with `IB_OFF=1` (or delete it) until there is another way.
  3. Something of the owner's own (a home server, a VPS). Out of this goal's scope as written.

  Not an option: anything to hide that the requests come from Cloudflare. Inkbunny chose to treat them
  this way.

- Q5 (follow-up, not blocking): move the Worker to a subdomain of the owner's domain. It would also allow
  a Cloudflare WAF rate rule in front of the Worker, which `workers.dev` can't have (REVIEWS round 1 #18).
- Q6 (proposal, not blocking, outside this goal): drop `'unsafe-inline'` from the app's `script-src`
  (a nonce or hash CSP). The Inkbunny sid joins e621's key in browser storage; sealing protects the
  website session, not the sid. Recommendation: a later, separate change; it touches Next's bootstrap
  (DECISIONS slice 8 chose `'unsafe-inline'` to keep pages static).
