# Market — private first-stage foundation

Market is the user-facing name for the Skillz-4-Hire marketplace. During this stage, only Kevin Masindi and Anton Mas have access, via the profile dropdown on mobile and desktop. Membership is enforced by database RLS, not display names at runtime.

Listings may be products (Buy) or services (Hire), with an optional related existing skill, price, description and one photo. Listings support create, edit, delete and discovery. Images are stored privately; the initial technical upload format is JPG, PNG or WebP up to 10 MB. Listing photos and skill portfolio photos remain separate for now.

No checkout, seller verification or additional eligibility rule is included in this phase. No other account navigation or workflows change.

## Agreed Market commercial model

Both Hire and Buy: 8% FieldsConnect gross commission, 92% seller share, with FieldsConnect bearing Paystack processing fees. No listing fees or seller subscriptions initially. Mentorship remains 15%/85% and has its own existing policy.

The Market policy is stored separately in `market_payment_policies` (version 1; ZAR; 800 basis points; platform fee bearer). `calculate_market_payment_split_v1` calculates the commission in integer cents, rounding the platform share to the nearest cent (half up) and assigning the residual to the seller. For checkout integration, the server will recompute from the authoritative order amount and snapshot the applicable policy and calculated amounts. Paystack's per-transaction `transaction_charge` will be the platform gross fee in cents, with `bearer: "account"` and the seller's subaccount. Do not change an existing mentorship subaccount's percentage to implement Market. See https://paystack.com/docs/payments/split-payments/.

This foundation does not initiate payments. Actual checkout, settlement and refund flow still need implementation and testing; the expanded merchant offering has not been confirmed with Paystack. Existing Market preview access remains unchanged. No minimum sale amount is imposed by this migration; low-value fees can exceed commission and provider constraints may affect later checkout implementation.

## Market reviews

Both goods and services use a single 1–5 star rating with an optional written review. Listings display average and count; tapping opens the reviews panel. No category scoring. Each completed transaction can be reviewed once by its buyer, not the seller. Completion records are written by trusted server fulfilment code, not by clients. Until the transaction workflow is implemented, no actual review submission is available without a genuine completed transaction. No test data is seeded. Reviews are listing-level only. The existing private Market access and payment policies remain unchanged.
