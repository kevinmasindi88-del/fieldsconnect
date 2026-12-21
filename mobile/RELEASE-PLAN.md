# FieldsConnect mobile release plan

Status as at 21 December 2026: initial Android groundwork only. Tracking issue #85.
No production deployment, store submission, signing key or paid registration has
been made by this change.

## Architecture and release sequence

1. Android: existing first-party PWA using verified Trusted Web Activity, tested
   with a company-owned Play Console internal track.
2. iOS: native-capable client with native navigation/notifications, secure auth,
   approved deep links, accessibility, and device share/file/camera integrations.
   Keep server routes on Vercel; use current Supabase authorization and storage
   rather than duplicating data. Evaluate a locally bundled Capacitor client or
   native React Native client around the existing APIs, not a thin remote wrapper.
   Build, sign and test on Xcode/macOS and TestFlight. Confirm Apple's minimum
   functionality requirements before submission.
3. No store listing should advertise untested native features, disabled video
   functionality, or paid features not cleared for store distribution.

## Organization enrollment

- Google Play: one-time US$25 full distribution registration fee.
- Apple Developer Program: US$99 annually (local prices may differ).
- Confirm the legal entity's exact name, D-U-N-S number, business website/email
  and authorized enrolment contact. Register as an organization, not a personal
  account; do not use an employee's private identity as the business publisher.
- Reserve the store names and app IDs and review any potential trademark conflict.
- The proposed name is FieldsConnect. If unavailable, evaluate a distinct listing
  title such as FieldsConnect: Mentorship, subject to owner and store approval.

## Store-review release gates

| Gate | Required outcome |
|---|---|
| Account deletion | Easy-to-find in-app initiation and accessible public web option; delete the account and associated data except legally justified retention; verify identity and completion. Do not assume profile deactivation meets policy. |
| Data safety | Audit all actual data collection, vendors, optional notifications, account/guardian data, user content and permissions; complete Play Data safety and Apple privacy disclosures. |
| Safety | Report/block, filtering and timely moderation, support contact, social app child safety standards and guardian/age controls match the actual product. Complete a youth-safety and age-rating review, rather than declaring an arbitrary age range. |
| Billing | Review each SKU and market; real-time one-to-one mentorship/video may qualify for alternative payment rules (Google also requires no replay). Existing asynchronous cycles, stored digital material and marketplace offerings must be classified separately. Exclude incompatible purchases from distributed builds through an approved implementation. Existing Paystack web flow remains unchanged until reviewed. |
| Device QA | Sign-in, secure private content, notifications, deep links, attachments, back navigation, payment, accessibility, offline/error states and camera/microphone permissions where enabled. |
| Review access | Store reviewers receive a controlled test account and synthetic data; no real private user data or production admin credentials. |
| Production | Owner approval, correct company accounts, signed Android AAB/iOS build, screenshots from the tested apps, clear support/privacy/deletion links, and staged rollout. |

## Draft store listing

Name: FieldsConnect (subject to availability)
Short description: Connect with mentors, develop skills and grow professionally.
Long description: FieldsConnect helps learners and professionals discover mentors,
build professional connections and work towards goals through structured mentorship.
Explore skills, share knowledge, collaborate on milestones and stay connected with
your community.
Category candidate: Education (verify against deployed features).
Privacy policy: https://fieldsconnect.app/privacy-policy (reachability checked;
contents still require review for mobile distribution).

## Sources

- https://support.google.com/googleplay/android-developer/answer/6112435
- https://support.google.com/googleplay/android-developer/answer/13628312
- https://developer.apple.com/help/account/membership/program-enrollment
- https://developer.apple.com/app-store/review/guidelines/
- https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion
- https://support.google.com/googleplay/android-developer/answer/13327111
- https://support.google.com/googleplay/android-developer/answer/10281818
