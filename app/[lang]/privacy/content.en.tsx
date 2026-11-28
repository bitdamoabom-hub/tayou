import Link from 'next/link';

export const title = 'Privacy Policy · tayou';

export default function Privacy({ plans, ga }: { plans: boolean; ga: boolean }) {
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ Me</Link>
      <h1>Privacy Policy</h1>
      <p className="muted">If this translation differs from the Korean version, the Korean version applies.</p>
      <p className="muted">Effective November {ga ? 23 : 16}, 2026</p>
      <p>Tayou (the &lsquo;Service&rsquo;) processes only the information strictly necessary to provide bus and subway arrival information and alerts.</p>

      <h2>1. Information we process</h2>
      <ul>
        <li><b>Google account information</b>: name and email address (when you sign in)</li>
        <li><b>Email sign-in</b>: your email address and a record of the sign-in codes sent. Codes and your IP address are stored only in a one-way scrambled form, and the records are deleted after 40 days.</li>
        <li><b>Alert settings</b>: alerts and favorites you create yourself, such as stops and stations, routes, days of the week, time ranges and walking time</li>
        <li><b>Information about devices that receive alerts</b>: web push subscription information or the Android app&rsquo;s push token</li>
        <li><b>Record of received alerts</b>: the title, content, stop or station and sending time of alerts we sent, kept briefly to show them in the Alerts tab</li>
        {plans && <li><b>Subscription information</b>: Google Play purchase token and subscription expiry time (if you subscribe). Payment information such as payment methods is processed by Google; the Service does not receive it.</li>}
        <li><b>Town (stories from the road)</b>: nickname; posts, comments and reports you write; records of Helpful, Me too, flags and blocks. Posts and comments are shown to other users under your nickname, and reports are shown without a name. Your Google name and email are not shown to other users.</li>
        <li><b>Photos and incident locations</b>: photos attached to posts (up to 2) and the incident location and address you choose yourself in map reports. They are shown to other users with the post. Photo capture information (Exif: location and device) is removed before storing.</li>
        <li><b>Location</b>: used on your device only to find nearby stops and stations; requests to the server use a location rounded to about 100 m. We do not store your location.</li>
        {ga && <li><b>Usage statistics</b>: Google Analytics collects usage records with cookies, such as which screens you opened, device and browser type, and approximate region (city level). Names, emails, alert content and precise locations are not sent.</li>}
        <li><b>Coupang Partners</b>: when a free user taps &lsquo;Visit Coupang&rsquo;, Coupang opens and may record the visit with cookies. The service stores only the date of the tap and sends no name or email to Coupang. The service earns a commission as a Coupang Partners affiliate.</li>
        {plans && <li><b>Advertising ID</b>: Google AdMob may use the advertising ID to show ads to free users of the Android app.</li>}
      </ul>

      <h2>2. Purpose of use</h2>
      <p>We use it only for sign-in, creating and sending alerts, saving favorites, showing Town posts and reports and handling flags{ga && ', usage statistics to improve the Service'}{plans && ', checking subscriptions and showing ads (to free users)'}.</p>

      <h2>3. Retention and deletion</h2>
      <p>We keep it until you delete your account. When you tap <b>Me → Delete account</b>, your account, alerts, favorites{plans ? ', device information and subscription records' : ' and device information'} are deleted immediately.
        Records of sent alerts are deleted after 7 days. Received alerts in the Alerts tab are deleted 30 minutes after you check them (24 hours if you don&rsquo;t). Town posts, comments and reports are also deleted when you delete your account, and reports disappear from the screen after 1–3 hours.
        When you delete a post or your account, that post&rsquo;s photos and incident location are deleted too.</p>
      {plans && <p>Deleting your account does not automatically cancel a Google Play subscription, so please cancel it in the Play Store.</p>}

      <h2>4. Companies we entrust with processing</h2>
      <ul>
        <li>Google (Firebase Authentication, Firebase Cloud Messaging{ga && ', Google Analytics'}{plans && ', Google Play payments, AdMob'})</li>
        <li>Supabase (database), Vercel (web server), Cloudflare (alert sending server, sign-in emails)</li>
        <li>Kakao (map display)</li>
      </ul>

      <h2>5. Provision to third parties</h2>
      <p>Except as required by law, we do not sell or provide personal information to anyone else.</p>

      <h2>6. Data sources</h2>
      <p>Bus and subway information uses public data from the Public Data Portal (data.go.kr), Seoul Open Data Plaza and Gyeonggi-do Bus Information.</p>

      <h2>7. Contact</h2>
      <p>Send questions and deletion requests about personal information through the <b>Me</b> screen in the app or to the developer contact in the Play Store app listing.</p>
    </div>
  );
}
