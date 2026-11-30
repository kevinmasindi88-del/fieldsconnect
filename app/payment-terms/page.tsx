import Link from "next/link";

export const metadata = { title: "Paid Mentorship Payment Terms | FieldsConnect" };

export default function PaymentTermsPage() {
  return <main className="mx-auto max-w-3xl space-y-5 p-6 sm:p-10">
    <h1 className="text-2xl font-bold">FieldsConnect Payment Terms and Conditions</h1>
    <p className="text-sm text-gray-600">Controlled live pilot · Version 2026-11-30-live-pilot-v1</p>
    <p>This controlled pilot uses real ZAR payments, not simulated transactions. Participation is limited to authorised pilot accounts. The mentorship field, programme duration, contact frequency, agreed objective and total price are those accepted in the mentorship request and payment order. Payment is a single charge within the displayed 48-hour window. The cycle activates only after verified payment.</p>
    <p>Payments are processed securely by Paystack. FieldsConnect receives a gross allocation of 15% and the mentor receives 85%; ordinary Paystack processing fees are borne by FieldsConnect. Payout timing depends on verification and processor settlement. Do not send full bank or payment card details through chat or email.</p>
    <p>Cancellation, refund and dispute requests are assessed under the <Link className="underline" href="/refund-policy">Paid Mentorship: Cancellations &amp; Refunds policy</Link>. A request does not automatically reverse a charge. Approved refunds are confirmed by the payment processor. Applicable mandatory consumer rights remain unaffected.</p>
    <p>These transaction terms supplement the <Link className="underline" href="/terms-of-use">Terms of Use</Link> and <Link className="underline" href="/privacy-policy">Privacy Policy</Link>. Contact support@fieldsconnect.app for payment assistance.</p>
    <Link className="underline" href="/mentorships">Return to mentorships</Link>
  </main>;
}
