# FieldsConnect Android release groundwork

**Status: preflight only — not an APK, AAB, or Play Store release.**

Production baseline: `b82c2080195420fddc2836c999526519f613efc8`. The existing
Next.js web app is the source of truth; retain its server routes, authentication,
Supabase policies, and production data. Android uses Chrome's Trusted Web Activity
(TWA), not a second user database or a remotely loaded Capacitor WebView.

## 1. Check the public origin

From the repository root on a connected machine with current Node.js:

```sh
node --test mobile/android/prepare.test.mjs
node mobile/android/prepare.mjs preflight
```

Checks the public manifest, same-origin start URL, PNG dimensions, service worker,
and privacy policy reachability. This does not prove offline behavior, the correctness
of the privacy policy, notification delivery, or store compliance.

## 2. Reserve the company package ID

Proposed Android ID: `app.fieldsconnect.mobile` (not yet reserved or final).
The published package ID cannot be changed without creating a new app listing.
Confirm availability and company ownership before naming the generated project.
Use the existing FieldsConnect name only after checking conflicting names/trademarks.

Register or verify the organization Play Console account and D-U-N-S number.
Use a company-controlled Google account with appropriate access and 2FA.
Do not supply passwords, keys, or payment credentials in chat or Git.

## 3. Generate and build the Android project

On a trusted workstation or reviewed Android CI runner, create a private clean
working directory **outside the repository**. Install the Android SDK/JDK required
by the reviewed Bubblewrap release, and verify the CLI version. Version 1.25.0
exists on npm and is a candidate, not a release approval. Review the CLI and
dependencies first; if another version is selected, record the exact version.

```sh
cd /path/to/private/android-working-directory
npx --package=@bubblewrap/cli@1.25.0 bubblewrap init --manifest=https://fieldsconnect.app/manifest.webmanifest
```

During init set the confirmed application ID, FC app name, origin and launcher
icons; do not enable Play Billing until all SKUs have been reviewed. Use the agreed
version name/code, and store signing files outside Git. Review the generated source
before building. The generated Gradle project must target Android API 36 or higher
(as of 21 Dec 2026); verify the requirement again at submission, and check that
its compile SDK/Gradle/JDK are compatible before running the build.

```sh
npx --package=@bubblewrap/cli@1.25.0 bubblewrap build
```

Confirm Android App Bundle output and inspect its signing/target SDK. Install an APK
on a controlled test device or distribute it via the Play internal testing track.
Never commit signing keys, passwords, signed release artifacts, auth tokens, or
generated files containing private paths or secrets. Commit a reviewed, sanitized
native project separately once generated.

## 4. Establish ownership

Play App Signing's app-signing certificate is not necessarily the upload
certificate. Obtain the real SHA-256 public signing certificate fingerprint from
Play Console, then generate and review the association file:

```sh
node mobile/android/prepare.mjs assetlinks "$CONFIRMED_PACKAGE_ID" "$PLAY_SIGNING_SHA256" > /tmp/assetlinks.json
```

Never publish placeholder or unverified certificates. Use a separately reviewed
production change to serve the exact approved association at
`https://fieldsconnect.app/.well-known/assetlinks.json`, returning JSON with no
redirect. Verify domain association on the Play-signed build: it must launch
without browser UI. Do not associate test keys with the production domain.

## 5. Test before distribution

- Signup, password reset, session restore/logout, private profiles and account deletion.
- Connections, timeline, reports/blocking, messaging, mentorship, upload/download.
- Back navigation, external URLs, link handling, offline/error recovery, keyboard,
  font scaling, permission denial, and safe-area behavior.
- Push notification opt-in/out and routing; do not claim native push delivery until
  verified on the Play-installed build.
- Camera/microphone permission, video pilot guardrails and any approved payment flows.
- Store review of age/guardian consent, user-generated content, privacy and payments.
- Real signed AAB, internal device QA, owner approval, staged release/rollback plan.

References:
- https://developer.chrome.com/docs/android/trusted-web-activity/quick-start
- https://developer.chrome.com/docs/android/trusted-web-activity/android-for-web-devs
- https://support.google.com/googleplay/android-developer/answer/11926878
- https://support.google.com/googleplay/android-developer/answer/6112435
