# Junior FC Mod pilot: release gate

This role is a private, supervised practice workspace. Do not assign a real moderator, FC Team, analytics, payment or administrator role. No public title or badge, real reports, private messages, content review, user records, enforcement decisions, contact with strangers, or privileged API. Practice answers only exist in local UI memory; examples are fictional. No members are assigned in source code.

## Before production
- Confirm the existing guardian approval record and pilot-specific consent using a secure administrative process. Do not fabricate or bypass consent, ask a child to consent, or collect contact details in the repository.
- Review the existing ordinary account access separately: this pilot does not itself restrict timeline, messaging, connections, mentorship, discovery or payments for an existing learner. Verify appropriate child-account protections before allowing unsupervised use.
- Use the Supabase CLI to create a real migration from the proposed schema in docs/security/junior-fc-mod-schema.sql; test on a non-production database. Do not promote an inactive or untested pilot as complete.
- With synthetic test accounts, verify: approved guardian record required via FK; expired/revoked membership not returned; deleting guardian declaration removes grant; anonymous cannot select; non-member cannot select another membership even with a known UUID; members may select only their own active user_id; no client can insert, update, delete or select any guardian fields; no moderator permission is granted.
- Verify the private (M) mark appears beside the active member's own name in desktop and mobile account menus, never in search, timelines, public profiles or other users' views. Verify it disappears on logout, account switch, expiry or revocation.
- Verify the menu is visible only to active members; direct navigation as anonymous/non-member/expired/revoked account fails closed; safe sample activities work; logout and focus refresh remove stale access.
- Verify that existing moderator permissions and routes are unchanged. Run production build, security advisors and test authenticated denial at the API.
- Once those gates pass, a trusted operator can grant time-limited access for one approved learner; verify post-grant and provide a revocation process. Never give an underage learner actual moderation duties.
