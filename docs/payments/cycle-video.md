# Mentorship video pilot

This feature defaults to hidden. Apply the cycle_video migration in an isolated preview database first. Configure the following server environment variables for the preview only.

- FC_VIDEO_PILOT_IDS lists the two approved Supabase Auth UUIDs separated by a comma. Both participants must be listed.
- FC_DAILY_KEY belongs to a dedicated Daily domain. Disable recording, transcription, dial-in and any other billable add-ons. Check room expiry, recording settings and two-device behaviour before enabling users.
- SUPABASE_SERVICE_ROLE_KEY must match NEXT_PUBLIC_SUPABASE_URL. Never expose the service role key or provider keys to clients.
- FC_VIDEO_PAYMENT_MODE must be test for the pilot. FC_VIDEO_PAYSTACK_KEY must match that mode. Set NEXT_PUBLIC_APP_URL to the HTTPS deployment origin. Leave the payment settings unset to block extra calls.
- Keep live and test environments on separate databases. Disable by removing FC_VIDEO_PILOT_IDS and redeploying. Already issued tokens expire with the room.

## Acceptance checks

Use two accounts on the same active cycle. Open the workboard, start a free call and refresh the other workboard to join. Check camera, audio, sharing, rejoining, the 5-minute and 1-minute warnings and automatic ejection. Verify that a third account cannot join. Recheck DAD. Each new free room reserves 60 participant-minutes, including early departures. A crossing room counts in both UTC months. Daily bills actual usage across free and paid rooms. Reconcile DAD reservations with the Daily dashboard. This is an application limit, not a provider spending cap.

Use Paystack test checkout after the first session. Either participant can pay R10 to FC for a shared session. Verify on return or via Check payment. An existing checkout can be resumed only by its creator. A second participant cannot replace a pending checkout. If a checkout cannot be resumed, reconcile its reference with Paystack before releasing it. No automated refunds or recurring debits. An unused paid credit remains tied to that cycle. Review unused credits before closing a cycle.

Room time starts on reservation. A failed setup with no issued token is reclaimed on the next request after 90 seconds. After token issuance, reconnect within the original window. Reconcile failed calls manually before issuing refunds. Run tests/cycle-video.sql only in a disposable database with mock tables as documented in the test.
