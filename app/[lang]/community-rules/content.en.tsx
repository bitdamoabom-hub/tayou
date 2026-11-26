import Link from 'next/link';
import { DAILY_COMMENTS, DAILY_POSTS } from '@/lib/community.ts';

export const title = 'Town Rules · tayou';

export default function Rules() {
  return (
    <div className="page">
      <Link href="/town" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ Town</Link>
      <h1>Town Rules</h1>
      <p className="muted">If this translation differs from the Korean version, the Korean version applies.</p>
      <p>Town is where people who pass the same stops and stations share news from the road. Please follow the rules below so everyone can use it comfortably.</p>

      <h2>1. What you must not post</h2>
      <ul>
        <li>Profanity, hateful or discriminatory language, and posts that harass or threaten others</li>
        <li>Phone numbers, bank account numbers, links, ads or promotions, and the same post repeated</li>
        <li>Information that can identify others, such as faces, names or license plate numbers (the same goes for photos: please take them so faces and license plates aren&rsquo;t visible)</li>
        <li>Photos taken secretly, and illegally filmed material</li>
        <li>False reports (a full bus that never passed, construction that doesn&rsquo;t exist, etc.)</li>
        <li>Illegal acts, obscene material, and anything else prohibited by law</li>
      </ul>

      <h2>2. How much you can post</h2>
      <p>You can write up to {DAILY_POSTS} posts a day (1 on the day you first sign up) and up to {DAILY_COMMENTS} comments a day. You can attach up to 2 photos per post.</p>
      <p>The location you pick for a map report (illegal parking, dangerous obstacles, stray animals, found items, stop problems) is <b>made public for anyone to see</b> along with the post. We don&rsquo;t store your current location.
        If a photo is flagged and hidden, the photo is taken down right away too.</p>

      <h2>3. Flags and temporary hiding</h2>
      <ul>
        <li>You can tap <b>Flag</b> on any post, comment or report.</li>
        <li>When 3 different people flag it, it is <b>hidden right away</b>, even before an operator looks at it (temporary measure).</li>
        <li>An operator checks it and deletes it if it breaks the rules; otherwise it is shown again.</li>
        <li>If you break the rules repeatedly, you may be suspended from writing posts, comments and reports.</li>
        <li>If you <b>block</b> someone you don&rsquo;t want to see, their posts and comments are hidden from you. You can unblock in Me.</li>
      </ul>

      <h2>4. Managing your posts</h2>
      <p>You can delete your posts and comments at any time (<Link href="/town/mine">My posts &amp; comments</Link>). If you delete your account, they are all deleted with it.</p>

      <h2>5. Reporting rights violations and contact</h2>
      <p>If your rights have been violated, for example by defamation or invasion of privacy, tap <b>Flag</b> on the post, or tell us through the developer contact in the Play Store app listing, including the post&rsquo;s address. We keep the post hidden while we check.</p>
      <p className="muted">Effective November 19, 2026 · <Link href="/privacy">Privacy Policy</Link></p>
    </div>
  );
}
