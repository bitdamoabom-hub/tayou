import Link from 'next/link';
import BizInfo, { Contact } from '@/components/BizInfo.tsx';

export const title = '退款政策 · tayou';

export default function Refund() {
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ 我的</Link>
      <h1>退款政策</h1>
      <p className="muted">本译文与韩文版本不一致时，以韩文版本为准。</p>
      <p className="muted">生效日期：2026年11月28日</p>
      <p>本政策适用于 Tayou（以下简称&ldquo;本服务&rdquo;）的付费通行证和订阅的退款。其他条件以<Link href="/terms">服务条款</Link>为准。</p>

      <h2>1. 适用商品</h2>
      <p>本服务销售的限期付费通行证（例如1周通行证）和定期订阅。没有实物配送，付款后立即生效于您的账户。价格和期限显示在付款页面上。</p>

      <h2>2. 使用前退款</h2>
      <p>自付款之日起7天内，如果从未使用过任何付费功能，可全额退款。</p>

      <h2>3. 开始使用后</h2>
      <p>一旦开始使用付费功能（增加提醒或收藏、无广告使用等），即视为数字服务已开始提供，不予退款。
        付款前会在付款页面上告知此内容（韩国《电子商务消费者保护法》第17条）。</p>

      <h2>4. 因服务问题无法使用时</h2>
      <ul>
        <li>如因本服务的原因超过24小时无法使用付费功能，将按该时长延长使用期限。如您希望，也可按剩余天数比例退款。</li>
        <li>重复扣款或支付错误将全额退款。</li>
        <li>公交·地铁到站信息来自公共数据，可能与实际不符。仅因信息延迟或不符不构成退款理由。</li>
      </ul>

      <h2>5. 取消订阅</h2>
      <p>订阅可随时取消。取消后不会再次扣款，已付费的期限可以用到结束。
        在安卓应用中通过 Google Play 购买的订阅请在 Play 商店取消，退款按 Google Play 退款政策处理。</p>

      <h2>6. 如何申请退款</h2>
      <p>请通过<Contact lang="zh" />告知账户邮箱、付款日期和付款方式。我们将在3个工作日内回复。
        退款批准后将原路退回，视发卡机构不同，实际到账可能需要3~7个工作日。</p>

      <BizInfo lang="zh" />
    </div>
  );
}
