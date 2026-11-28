import Link from 'next/link';
import BizInfo, { Contact } from '@/components/BizInfo.tsx';

export const title = 'Refund Policy · tayou';

export default function Refund() {
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ Me</Link>
      <h1>Refund Policy</h1>
      <p className="muted">If this translation differs from the Korean version, the Korean version applies.</p>
      <p className="muted">Effective November 28, 2026</p>
      <p>This policy covers refunds for paid passes and subscriptions of Tayou (the &lsquo;Service&rsquo;). Other conditions follow the <Link href="/terms">Terms of Service</Link>.</p>

      <h2>1. What it covers</h2>
      <p>Time-limited paid passes (for example a 1-week pass) and recurring subscriptions sold by the Service. Nothing is shipped: it is an online service applied to your account as soon as you pay. Prices and periods are shown on the checkout screen.</p>

      <h2>2. Before you use it</h2>
      <p>Within 7 days of payment, if you have not used any paid feature, you get a full refund.</p>

      <h2>3. After you start using it</h2>
      <p>Once you use a paid feature (adding more alerts or favorites, using the Service without ads, etc.), the digital service counts as delivered and is not refundable.
        The checkout screen tells you this before you pay (Article 17, Korean Act on Consumer Protection in Electronic Commerce).</p>

      <h2>4. If the Service fails</h2>
      <ul>
        <li>If you cannot use paid features for more than 24 hours because of our fault, we extend your pass by that time. If you prefer, we refund the remaining days pro rata.</li>
        <li>Duplicate charges and payment errors are refunded in full.</li>
        <li>Arrival times come from public data and may differ from reality. Late or different arrival information alone is not a reason for a refund.</li>
      </ul>

      <h2>5. Cancelling a subscription</h2>
      <p>You can cancel a subscription at any time. After cancelling you are not charged again, and you can keep using the period you already paid for.
        Subscriptions bought through Google Play in the Android app are cancelled in the Play Store, and their refunds follow Google Play&rsquo;s refund policy.</p>

      <h2>6. How to ask for a refund</h2>
      <p>Send the email of your account, the payment date and the payment method to <Contact lang="en" />. We reply within 3 business days.
        Approved refunds go back to the original payment method; depending on your card issuer this can take 3&ndash;7 business days.</p>

      <BizInfo lang="en" />
    </div>
  );
}
