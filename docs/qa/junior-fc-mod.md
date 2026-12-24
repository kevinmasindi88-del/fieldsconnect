# Junior FC Mod pilot — issue #87

## Intended experience

Private, supervised workspace only. Practice activities are fictional and do not link
to real posts, conversations, reports, account details or mentorship records. Junior
members submit short feedback to their assigned adult supervisor through a dedicated
table; only their own submissions are visible to them. No public badge identifies
junior members. No existing moderation, FC team, analytics, payments or storage
privileges are granted; `platform_roles` remains unchanged.

## Activation gate

No member is automatically enrolled by this migration. Before enrolment:

1. Confirm the exact existing account identity and private profile, its active
   standard-user status, and the adult supervisor's admin status.
2. Review and record the guardian's approval via the platform's approved guardian
   process. The existing signup declaration is a self-attestation and alone is not
   identity verification. Correct any missing declaration through an approved
   authenticated consent workflow; never manufacture or backdate a declaration.
3. After verified guardian consent, use Admin access > Junior FC Mod; enter the
   verified profile UUID, attest to the documented review and enable access. The
   database checks the consent record, active private standard account, supervising
   administrator and generates an audit entry. The supervisor may revoke access.
4. Test the child and supervisor views with synthetic identities in staging before
   any production enrolment. Do not give a minor access to developer/admin accounts.

If consent is withdrawn, revoke the membership immediately and handle the guardian
record through the authorised consent procedure. Deletion of a guardian declaration
removes the membership and its associated feedback; ordinary revocation preserves
feedback for the supervisor, but removes junior access.

This role does not redesign ordinary FC account features or make the entire live
platform age-restricted. Review minor account safeguards and supervise normal platform
use separately. Do not treat a junior as operational moderation staff.

## Test

Run the migration and isolated permissions test against the synthetic PGlite
Postgres fixture. Install reviewed @electric-sql/pglite@0.6.4 in a temporary tooling
directory; use its absolute entrypoint as PGLITE_MODULE.

```sh
PGLITE_MODULE=/path/to/node_modules/@electric-sql/pglite/dist/index.js node --test tests/junior-fc-mod.test.mjs
```

Checks: no-consent denial, supervisor binding, other member/admin isolation,
restricted submission keys, no spoofed authors, no junior self-enrolment, revocation
and consent deletion, unchanged actual moderator role and admin audit entries.
The synthetic test cannot substitute for staging Supabase and actual device QA.

Before production: apply and verify in staging, run the existing FC authorization
and security tests, verify the live app navigation and database advisors, then
obtain approval to promote. Production grant is a separate audited action after
guardian consent; no real account ID belongs in the repository.
