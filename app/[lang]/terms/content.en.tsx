import Link from 'next/link';
import BizInfo, { Contact } from '@/components/BizInfo.tsx';

export const title = 'Terms of Service · tayou';

export default function Terms() {
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ Me</Link>
      <h1>Terms of Service</h1>
      <p className="muted">If this translation differs from the Korean version, the Korean version applies.</p>
      <p className="muted">Effective November 28, 2026</p>

      <h2>Article 1 (Purpose)</h2>
      <p>These terms set the conditions for using the bus and subway arrival information, alerts and Town (street stories) features that Tayou (the &lsquo;Service&rsquo;) provides on its website (tayou.co.kr) and apps.</p>

      <h2>Article 2 (Definitions)</h2>
      <ul>
        <li><b>User</b>: anyone using the Service under these terms</li>
        <li><b>Member</b>: a user who signed in and created an account</li>
        <li><b>Paid features</b>: features available with a time-limited pass or a subscription (more alerts and favorites, no ads, etc.)</li>
      </ul>

      <h2>Article 3 (Effect and changes)</h2>
      <p>These terms take effect when posted in the Service. We announce changes in the Service 7 days before they take effect (30 days if they are unfavorable to users).
        If you do not agree with the new terms, you can stop using the Service and delete your account.</p>

      <h2>Article 4 (Joining and leaving)</h2>
      <p>Members join with a sign-in method the Service offers. You can leave at any time with <b>Me &rarr; Delete account</b>; your account data is then deleted as described in the <Link href="/privacy">Privacy Policy</Link>.</p>

      <h2>Article 5 (What the Service provides)</h2>
      <ul>
        <li>Bus and subway arrival information, stop and station search, maps</li>
        <li>Arrival, last-train and get-off alerts, and commute routines</li>
        <li>Town posts and reports (under the <Link href="/community-rules">Town rules</Link>)</li>
      </ul>
      <p>We may change or stop features for operational or technical reasons, and we announce it in advance when paid features are affected.</p>

      <h2>Article 6 (Accuracy)</h2>
      <p>Arrival information comes from public data such as data.go.kr, Seoul Open Data Plaza and Gyeonggi bus information. Depending on delays or errors in the source data, network conditions and device settings (notifications off, battery saver, etc.),
        information may differ from reality and alerts may arrive late or not at all. Please check actual service conditions for important trips.</p>

      <h2>Article 7 (Paid features)</h2>
      <ul>
        <li>Price, period and what you get are shown on the checkout screen.</li>
        <li>Subscriptions renew automatically at the same interval until cancelled.</li>
        <li>Refunds and cancellations follow the <Link href="/refund">Refund Policy</Link>.</li>
      </ul>

      <h2>Article 8 (Your obligations)</h2>
      <ul>
        <li>Do not use someone else&rsquo;s account or payment method without permission.</li>
        <li>Do not scrape data in bulk with automated tools or put excessive load on the Service.</li>
        <li>Do not post false reports, abuse, ads, other people&rsquo;s personal information or anything else against the <Link href="/community-rules">Town rules</Link>.</li>
      </ul>
      <p>If you break these rules, we may hide posts or limit your use.</p>

      <h2>Article 9 (Limitation of liability)</h2>
      <p>We are not liable for damage caused by events beyond our control, such as natural disasters, interruptions of public data or network failures.
        Unless caused by our intent or gross negligence, we are not liable for indirect damage such as being late or missing a transfer because you relied only on arrival information or alerts.
        Authors are responsible for the content of their own posts.</p>

      <h2>Article 10 (Disputes)</h2>
      <p>Send questions and complaints to <Contact lang="en" />. These terms are governed by the laws of the Republic of Korea, and disputes go to the competent court under the Korean Civil Procedure Act.</p>

      <BizInfo lang="en" />
    </div>
  );
}
