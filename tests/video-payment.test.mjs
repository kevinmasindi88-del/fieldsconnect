import { test } from "node:test";
import assert from "node:assert/strict";
import { verifiedVideoPayment } from "../lib/video-payment.ts";

const tx = {
  reference: "fc-video-abc",
  amount: 1000,
  currency: "ZAR",
  domain: "live",
  status: "success",
};
test("only accept a verified R10 transaction in the correct mode for this order", () => {
  const verify = (result) => verifiedVideoPayment(result, tx.reference, "live");
  assert.equal(verify({ status: true, data: tx }), true);
  for (const change of [
    { amount: 999 },
    { amount: 1001 },
    { amount: "1000" },
    { domain: "test" },
    { currency: "USD" },
    { reference: "other" },
    { status: "pending" },
    { status: "reversed" },
  ]) {
    assert.equal(verify({ status: true, data: { ...tx, ...change } }), false);
  }
  for (const result of [null, {}, { status: false, data: tx }])
    assert.equal(verify(result), false);
});
