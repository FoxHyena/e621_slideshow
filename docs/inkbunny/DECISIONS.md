# Decisions

Append-only. The owner's earlier decisions (Cloudflare Worker, no email to Inkbunny, username + password,
the heart favorites on Inkbunny) are in PLAN.md §7.

## 2026-11-29 — Phase 1 answers (owner)

- **First sign-in: the last 7 days are New** (PLAN §7.5 confirmed). Why: 1,911 unread can't all be New.
- **Worker on `workers.dev` for now.** Owner prefers their own subdomain later; tracked as Q5. Why now:
  works today without moving DNS. Rejected for now: a custom domain (needs DNS on Cloudflare first).
- **Inkbunny sign-in gets its own row in Settings.** Rejected: nesting it under e621 in Account.
- **Allowed origins: production, localhost 3630/3640, this project's Vercel previews, and private LAN
  addresses on port 3640.** Why the LAN range rather than one IP: the Mac's address (192.168.1.21 today)
  can change. Cost: any page served from a private address on 3640 counts as ours, which is acceptable for
  a personal app; Origin checks are hygiene, not security (PLAN §3).
