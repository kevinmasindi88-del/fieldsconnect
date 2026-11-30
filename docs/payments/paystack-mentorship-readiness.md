# FieldsConnect — Paystack paid-mentorship implementation gates (internal)

**Status — 30 November 2026:** Paystack Reviews confirmed FieldsConnect merchant activation (request 2046311). The provider-approval milestone is complete; verify the actual dashboard and account-specific capabilities. Public paid checkout remains disabled pending policy/legal review, isolated sandbox testing, settlement validation and explicit production release. The 22 November production freeze remains intact.

## First implementation stage — test/live isolation

- Existing deployed functions: initialize-mentorship-payment v5, mentor-payment-settings v4, paystack-mentorship-webhook v1. Existing live pause triggers remain in place. Development changes in this branch are not deployed.
- Require explicit server-only `FC_PAYSTACK_MODE` (test or live) and a matching standard secret key. Verified provider transaction domain must match the configured mode. Keep test and live credentials, data and webhook destinations separate. Never log or commit secrets.
- Before live enablement, persist the expected provider mode on each payment order and scope subaccount identifiers by mode; reject order/provider mode mismatches. Historical test orders must not be fulfilled as live. Verify actual provider signing configuration and settlement access. A key prefix is a consistency check, not evidence of account activation.
- Existing initializer passes `transaction_charge` as an amount derived from the order's percentage, while this design prefers a percentage-based split. Do not remove the override or change settlement routing until account-specific capability, fee responsibility and the agreed FC-to-mentor payment arrangement have been confirmed and tested.
- Run `node --experimental-strip-types --test tests/paystack-mode.test.mjs` for the pure mode-guard tests; isolated end-to-end tests remain mandatory.

## Financial model already approved internally

- Mentor sets the mentorship price (including free programmes); a paid mentorship has a single clear ZAR price and disclosed scope before checkout.
- For a paid transaction: **15% gross platform allocation to FieldsConnect, 85% gross mentor allocation**, before the payment processor charges.
- **FieldsConnect bears Paystack processing charges**, using the Paystack-supported main-account fee-bearer configuration. Therefore net funds received by FieldsConnect may be less than 15% of the gross amount. Do not misrepresent 15% as net profit.
- Prefer **one verified mentor Paystack subaccount** and a percentage split with the correct interpretation of Paystack's subaccount/main-account share. Validate a real R100 test transaction before enabling this configuration broadly; never assume the subaccount's configured percentage refers to the same party across all Paystack endpoints.
- Do not use the `transaction_charge` flat-fee override in place of a true percentage split unless explicitly designing a flat model.
- Avoid escrow, internal wallet, or off-processor automated distributions at initial launch.

## Preconditions and operational controls

1. Paystack business account activated for live transactions in South Africa; production credentials stored **server-side only**, never as NEXT_PUBLIC or in repository files.
2. Confirm business availability of Paystack split payments / subaccounts for FieldsConnect's actual account, supported ZAR channels and fee bearer.
3. Mentor bank/subaccount onboarding and verification completed before charging; reject missing or unverified account data.
4. Authoritative order record records mentee, mentor, mentorship cycle, agreed gross price, processor reference, proposed split, currency, consented terms version, and immutable audit timestamps.
5. Initialize transaction server-side. Validate payment via signature-verified webhook **and** server-side transaction verification and reconcile amount, currency and unique reference; never trust browser redirect alone.
6. Activation must be **idempotent**: one paid reference cannot activate a mentorship twice or be attributed to another mentorship.
7. Record processor charge, actual allocations, settlement IDs and payout events separately; reconcile against Paystack transactions and payouts.
8. Prevent user roles for moderation from directly issuing refunds. Moderator records responsibility recommendation and evidence; authorised finance operator makes a separately logged refund decision/execution.

## Refund flow: approved outcome does not equal processed refund

1. Mentee requests cancellation/refund (support or in-product case) and provides payment reference, reason, available evidence. Apply consumer rights and original mentorship-specific terms.
2. Moderation examines evidence and may determine mentor/mentee/both/neither responsibility; this finding **cannot** call the Paystack Refund API by itself.
3. Finance reviews original Paystack transaction, previous refunds, legal eligibility, amount in smallest currency unit, and available refund funding. Require privileged approval and distinct audit entries.
4. Paystack supports full or partial refunds; initiate only once with transaction reference and the approved amount; use idempotent application controls to prevent duplicates and cumulative over-refunds.
5. Observe refund status **Pending / Processing / Processed / Failed** and use verified event notifications plus periodic reconciliation. Do not tell the user the funds were returned until processed.
6. Paystack refunds are funded from pending payout or eligible Registered Business balance; insufficient funds can block the refund. Paystack transaction charges are not returned. Establish a merchant refund reserve and recovery procedure before live launch.
7. **Retained FC policy — mentor-funded refund administration contribution:** When a full refund is approved after moderation finds the mentor responsible, FC retains its original 15% platform allocation and seeks recovery from the mentor of **the original 85% mentor allocation plus an additional contribution equal to at least 15% of the mentee's original payment**, so the mentee receives a 100% refund. The additional 15% is **not extra FC revenue**: it covers the amount needed to fund the mentee's refund while FC retains its platform allocation. A full customer refund must not be conditional on an unverified automated recovery mechanism. This financial rule is subject to a signed and legally reviewed mentor agreement, enforceable collection process, authorised finance approval, and actual Paystack funding/settlement capabilities. Paystack does **not** guarantee that settled mentor proceeds can be clawed back. Do not auto-debit a mentor's account or promise automatic recovery. For partial refunds, mixed responsibility, mentee responsibility, or other outcomes, calculate and approve charges case-by-case under published customer rights and agreed mentor terms; do not apply the full-refund contribution mechanically.
8. Paystack has a 1-year technical refund eligibility window for new refund requests starting 15 October 2026, but this does not replace statutory obligations. Escalate cases that cannot be processed via Paystack to authorised finance/legal review of lawful alternatives.

## Pre-launch test matrix

- Gross ZAR 100.00 payment: expected gross split ZAR 15.00 FC, ZAR 85.00 mentor, **Paystack processing fee from FC share**, compare actual statements.
- Invalid subaccount, bank validation failure, fee borne by wrong party and amount mismatch: **payment/activation blocked**.
- Success redirect without verified webhook, duplicate webhook, delayed webhook, expired session, stolen/mismatched reference: **no unverified or duplicate cycle activation**.
- Full refund before settlement, full refund after settlement, partial refund, repeat refund, funds insufficient, refund failed, and reconciliation of statuses.
- Refusal/appeal and moderator/finance separation; audit trails for every decision.
- Do not activate the administration contribution as an automatic charge before mentor notice/contract acceptance, legality review, collection design, and Paystack reconciliation tests.
- No paid buttons/routes/API execution in production before merchant approval, documented terms sign-off, and user-authorised go-live.

## Paystack references (reviewed 5 November 2026)

- https://paystack.com/docs/payments/split-payments/
- https://paystack.com/docs/payments/multi-split-payments/
- https://paystack.com/docs/payments/refunds/
- https://support.paystack.com/en/articles/2127106
- https://support.paystack.com/en/articles/2130434

## Live cutover — 30 November 2026

- Dashboard screenshots confirm Live/Approved, corporate settlement account linked, available subaccount/split UI; prior test subaccount 15:85 remains unverified. Existing sandbox success is historical evidence; do not repeat full sandbox campaign.
- Live callback remains transaction-specific. Separate live webhook endpoint: /functions/v1/paystack-mentorship-live-webhook; requires FC_PAYSTACK_LIVE_SECRET_KEY. Keep existing PAYSTACK_SECRET_KEY and test webhook unchanged. No keys in repository or chat.
- New nullable provider_mode columns on orders and mentor accounts distinguish legacy/unclassified from explicitly live records; no historical reclassification. Live webhook verifies HMAC, provider domain, reference namespace FCM-LIVE- plus 32 lowercase hex characters, and matches only explicitly live orders before existing fulfillment RPC. Unknown live mentorship references return non-2xx for retry/investigation.
- Public freeze stays active. Before live checkout: bind mode in trusted order creation/initialization, ensure verified live subaccounts and separate credentials, agree settlement model with provider, targeted regression, controlled live transaction and reconciliation. Live webhook only covers successful charges; refund/dispute event reconciliation still required. No live transactions authorized by this document.

## Controlled real-money pilot implementation

- Original mentor banking/pricing, request, acceptance/counterproposal, payment-order card and hosted checkout UI restored behind an authenticated database-backed pilot gate; free mentorship and other users remain unchanged.
- Live subaccount API uses FC_PAYSTACK_LIVE_SECRET_KEY only. Account must be live, ZAR, active and is_verified with a 15% main-account share. Refresh verification from profile after dashboard verification. Legacy provider references archived when replaced by a live account; no full banking details stored.
- Live orders tagged at insert and limited to ZAR 100.00 each during pilot. Preserve existing immutable economics, transaction_charge calculated from each order's agreed 15%, bearer account, 48-hour expiry, original fulfillment and live reference prefix FCM-LIVE-. Transaction-specific acceptance is recorded on the immutable order. Existing test webhook can fulfill only non-live records.
- Only enroll the existing two QA accounts after reviewed deployment. Public rollout requires financial terms review, settlement agreement alignment, real transaction and refund/reconciliation verification. No automatic funds movement by deployment.
