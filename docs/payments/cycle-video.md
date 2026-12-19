# Free video pilot

The only accepted actions are status and start. No checkout, paid credits or service role key are used. Configure FC_VIDEO_SERVER_KEY and FC_DAILY_KEY as sensitive variables scoped to the pilot preview branch. The private video_pilot_access row binds the SHA-256 fingerprint of the server key to one cycle and both participants. Delete that row to revoke new joins. Existing tickets expire with the room.

Use a dedicated Daily domain with recording and paid add-ons disabled. Test camera, audio, screen sharing, reconnect and expiry on two devices. Verify a third account cannot join. Each free session reserves 60 participant-minutes with a rolling seven-day cycle cooldown and 9,000 monthly platform limit. Failed reservations with no token issued are reclaimed on a later request after 90 seconds. DAD shows reservations. Check actual usage on Daily.
Production shows a read-only preview until FC_VIDEO_ENABLED is true and both server credentials are configured. DAD usage stays hidden during review.
