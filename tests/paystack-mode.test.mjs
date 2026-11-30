import test from "node:test";
import assert from "node:assert/strict";
import { resolvePaystackMode, matchesVerifiedPaystackMode } from "../supabase/functions/_shared/paystack-mode.ts";

test("explicit test and live modes require matching standard keys", () => {
  assert.equal(resolvePaystackMode("test", "sk_test_example123"), "test");
  assert.equal(resolvePaystackMode("live", "sk_live_example123"), "live");
  assert.equal(resolvePaystackMode("test", "sk_live_example123"), null);
  assert.equal(resolvePaystackMode("live", "sk_test_example123"), null);
});

test("missing, invalid or ambiguous configuration fails closed", () => {
  for (const mode of [undefined, null, "", "TEST", "production"]) {
    assert.equal(resolvePaystackMode(mode, "sk_test_example123"), null);
  }
  for (const key of [undefined, null, "", "pk_test_example123", "sk_test_", "sk_test_bad key", "sk_live_example123"]) {
    assert.equal(resolvePaystackMode("test", key), null);
  }
});

test("verification rejects transactions from the other mode or missing domain", () => {
  assert.equal(matchesVerifiedPaystackMode("test", "test"), true);
  assert.equal(matchesVerifiedPaystackMode("live", "live"), true);
  assert.equal(matchesVerifiedPaystackMode("live", "test"), false);
  assert.equal(matchesVerifiedPaystackMode("test", "live"), false);
  assert.equal(matchesVerifiedPaystackMode("test", undefined), false);
  assert.equal(matchesVerifiedPaystackMode("live", null), false);
  assert.equal(matchesVerifiedPaystackMode("live", "LIVE"), false);
});
