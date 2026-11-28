import Link from 'next/link';

export const title = '隐私政策 · tayou';

export default function Privacy({ plans, ga }: { plans: boolean; ga: boolean }) {
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ 我的</Link>
      <h1>隐私政策</h1>
      <p className="muted">本译文与韩文版本不一致时，以韩文版本为准。</p>
      <p className="muted">生效日期：2026年11月{ga ? 23 : 16}日</p>
      <p>Tayou（以下简称&ldquo;本服务&rdquo;）仅处理为提供公交·地铁到站信息和提醒所必需的信息。</p>

      <h2>1. 处理的信息</h2>
      <ul>
        <li><b>Google 账号信息</b>：姓名、电子邮件地址（登录时）</li>
        <li><b>邮箱登录</b>：邮箱地址和登录验证码的发送记录。验证码和访问 IP 以无法还原的方式转换后保存，发送记录在40天后删除。</li>
        <li><b>提醒设置</b>：你自己创建的提醒和收藏，如车站·地铁站、线路、星期、时间段、步行时间等</li>
        <li><b>接收提醒的设备信息</b>：网页推送订阅信息或安卓 App 的推送令牌</li>
        <li><b>已收到的提醒记录</b>：为在提醒标签页中显示而短暂保留的已发送提醒的标题、内容、车站·地铁站及发送时间</li>
        {plans && <li><b>订阅信息</b>：Google Play 购买令牌和订阅到期时间（订阅时）。支付方式等支付信息由 Google 处理，本服务不会接收。</li>}
        <li><b>附近（路上动态）</b>：昵称，你发布的帖子·评论·报料，以及&ldquo;有帮助&rdquo;&ldquo;我也是&rdquo;、举报、屏蔽记录。帖子和评论以昵称向其他用户显示，报料不显示名字。你的 Google 姓名和电子邮件不会向其他用户显示。</li>
        <li><b>照片和事件位置</b>：帖子附带的照片（最多2张），以及在地图报料中自行选择的事件位置·地址。会与帖子一起向其他用户显示。照片的拍摄信息（Exif：拍摄位置·设备）会删除后再保存。</li>
        <li><b>位置</b>：仅在查找附近车站时在设备上使用，向服务器请求时使用四舍五入到约100米的位置。不保存位置。</li>
        {ga && <li><b>使用统计</b>：Google Analytics 通过 Cookie 收集使用记录，如打开了哪些页面、设备·浏览器类型、大致地区（城市级别）等。不会发送姓名、电子邮件、提醒内容或精确位置。</li>}
        <li><b>Coupang Partners</b>：免费用户点击「逛 Coupang」时会打开 Coupang，Coupang 可能用 Cookie 记录访问。本服务只保存点击日期，不向 Coupang 发送姓名或邮箱。本服务通过 Coupang Partners 推广获得一定佣金。</li>
        {plans && <li><b>广告标识符</b>：为向安卓 App 的免费用户展示广告，Google AdMob 可能会使用广告 ID。</li>}
      </ul>

      <h2>2. 使用目的</h2>
      <p>仅用于登录、创建和发送提醒、保存收藏、显示附近帖子·报料及处理举报{ga && '、用于改进服务的使用统计'}{plans && '、确认订阅、（面向免费用户）展示广告'}。</p>

      <h2>3. 保存与删除</h2>
      <p>保存至你删除账号为止。点击<b>我的 → 删除账号</b>后，账号、提醒、收藏、设备信息{plans && '、订阅记录'}会立即删除。
        已发送的提醒记录在7天后删除。提醒标签页中已收到的提醒在确认30分钟后删除（未确认则在24小时后删除）。删除账号时，附近的帖子·评论·报料也会一并删除；报料在1～3小时后从页面上消失。
        删除帖子或账号时，该帖子的照片和事件位置也会一并删除。</p>
      {plans && <p>删除账号不会自动取消 Google Play 订阅，请在 Play 商店取消。</p>}

      <h2>4. 委托处理方</h2>
      <ul>
        <li>Google（Firebase 身份验证、Firebase Cloud Messaging{ga && '、Google Analytics'}{plans && '、Google Play 结算、AdMob'}）</li>
        <li>Supabase（数据库）、Vercel（网页服务器）、Cloudflare（提醒发送服务器、登录邮件发送）</li>
        <li>Kakao（地图显示）</li>
      </ul>

      <h2>5. 向第三方提供</h2>
      <p>除法律规定的情况外，不会将个人信息出售或提供给他人。</p>

      <h2>6. 数据来源</h2>
      <p>公交·地铁信息使用公共数据门户（data.go.kr）、首尔开放数据广场、京畿道公交信息的公共数据。</p>

      <h2>7. 咨询</h2>
      <p>有关个人信息的咨询和删除请求，请通过 App 的<b>我的</b>页面或 Play 商店 App 信息中的开发者联系方式发送。</p>
    </div>
  );
}
