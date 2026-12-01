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

## Q8 — answered 2026-11-29

| id | Question | Answer |
|---|---|---|
| Q8 | Inkbunny ends any session used through the Cloudflare Worker: where do the API and website routes run? (Options: a Vercel Function in this app, tested from a preview first; pause Inkbunny; something of the owner's own.) | **Try a Vercel Function** (owner, in chat). Test from a preview first; pictures stay on the Worker. DECISIONS 2026-11-29 Q8. |

## Open

- **Q10 (asked by S2b, ENGINEERING §3's rule; not blocking the build)**: does the 200 KB first-load budget cover a
  user who has Inkbunny on and a kept sign-in? Measured on a production build with the Worker set, a cold
  `/following` with Inkbunny on and signed in loads the Inkbunny core and its inbox screen as well: **about
  245 KB** transferred (the e621-only load is 198 KB, 2 KB of it S2b's own rows). The core is ~47 KB (client,
  queue, adapt, every Inkbunny screen S1 built, the sign-in sheet, the inbox screen), loaded only for users who
  turned Inkbunny on, and idle-prefetched for them. It cannot fit under 200 KB without dropping features.
  Options: (1) the budget is for everyone else; Inkbunny-on users pay for the Inkbunny chunk (recommended: nothing
  e621-only gets slower, and the e621-only load is still measured ≤ 200); (2) split the core so Following loads
  only what the inbox needs (client, queue, adapt, the inbox screen: ~25 KB?), one more lazy chunk whose name list
  costs the first load ~0.5 KB, and measure again; (3) raise the budget for Inkbunny-on to a number the owner picks.
  Until answered, `e2e/budgets.spec.ts` logs the Inkbunny-on number and asserts only a ceiling (260 KB) so it can't
  grow unnoticed.

- **Q9 (not blocking tonight; before production)**: where the app's rate limits live. Vercel has no
  Rate Limiting binding, so the port counts in memory per function instance (PLAN §3b): fine for one
  user, weak against someone hammering sign-ins (Inkbunny's own sign-in slowdown also applies).
  Each instance counts on its own, so the real limits grow with how many instances Vercel runs (port
  review round 1).
  Options: (1) accept in-memory for now; (2) a Vercel WAF rate-limit rule on `/ib/api/login.php` and
  `/ib/web/*` (a project Firewall setting the owner adds); (3) a shared store from the Vercel
  Marketplace (e.g. Upstash Redis) behind the same interface. Recommendation: (2) for sign-ins, with
  the in-memory limiters kept as a second layer.

- Q5 (follow-up, not blocking): move the Worker to a subdomain of the owner's domain. It would also allow
  a Cloudflare WAF rate rule in front of the Worker, which `workers.dev` can't have (REVIEWS round 1 #18).
- Q6 (proposal, not blocking, outside this goal): drop `'unsafe-inline'` from the app's `script-src`
  (a nonce or hash CSP). The Inkbunny sid joins e621's key in browser storage; sealing protects the
  website session, not the sid. Recommendation: a later, separate change; it touches Next's bootstrap
  (DECISIONS slice 8 chose `'unsafe-inline'` to keep pages static).
- **Q10 update (S4b, for the owner)**: with both accounts signed in, Both is the default, so a cold /following now loads the Both screen too: 262.2 KB (was 258.3 KB for Inkbunny alone). The test's ceiling moved from 260 to 265 KB so it still catches growth; e621-only is 199.3 KB. The answer to Q10 (does 200 KB cover an Inkbunny-on user?) is still yours.
